#!/usr/bin/env node
// LOCAL DEVELOPMENT ONLY. Starts auth, requests, manager, finance and the gateway/website together.
//   npm run local:start        (from the procureflow-shared folder)   or double-click start-local.bat
// Stop everything with Ctrl+C in this window (or stop-local.bat from another window).
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const http = require('http');
const setup = require('./setup-local-env');

const { ROOT, SERVICES } = setup;
const SHARED = path.join(ROOT, 'procureflow-shared');
const GATEWAY_PORT = Number(process.env.GATEWAY_PORT || 8080);
const children = [];
let stopping = false;

function fail(msg) { console.error(`\nERROR: ${msg}\n`); process.exit(1); }

function portInUse(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });
}

function ensureDeps(dir, probe, label) {
  if (fs.existsSync(path.join(dir, 'node_modules', probe))) return;
  console.log(`Installing dependencies for ${label} (first run only, needs internet)...`);
  const r = spawnSync('npm', ['install'], { cwd: dir, stdio: 'inherit', shell: true });
  if (r.status !== 0) fail(`"npm install" failed in ${dir}`);
}

function launch(label, cwd, script) {
  const child = spawn(process.execPath, [script], { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d.toString();
      const parts = buf.split(/\r?\n/);
      buf = parts.pop();
      for (const line of parts) if (line.trim()) out.write(`[${label}] ${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (!stopping) console.error(`[${label}] stopped unexpectedly (exit code ${code}). Scroll up for the reason.`);
  });
  children.push(child);
  return child;
}

function get(port, urlPath) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath, timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}

async function waitFor(port, urlPath, seconds = 40) {
  for (let i = 0; i < seconds; i += 1) {
    if ((await get(port, urlPath)) === 200) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function stopAll() {
  if (stopping) return;
  stopping = true;
  console.log('\nStopping all ProcureFlow processes...');
  for (const c of children) { try { c.kill(); } catch { /* already gone */ } }
  setTimeout(() => process.exit(0), 500);
}

(async () => {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) fail(`Node.js 18 or newer is required (you have ${process.versions.node}). Install the LTS version from https://nodejs.org`);

  const cfg = setup.run();
  if (!cfg.ok) fail('Configuration is incomplete (see above). Fix the MISSING items, then run this again.');

  ensureDeps(SHARED, 'express', 'procureflow-shared (shared library packages)');
  for (const s of SERVICES) ensureDeps(path.join(ROOT, s.dir), 'procureflow-lib', `${s.name}-service`);

  const ports = [...SERVICES.map((s) => s.port), GATEWAY_PORT];
  for (const p of ports) {
    if (await portInUse(p)) fail(`Port ${p} is already in use (an older ProcureFlow window is probably still running). Run stop-local.bat, then try again.`);
  }

  console.log('\nStarting services...');
  for (const s of SERVICES) launch(s.name, path.join(ROOT, s.dir), 'server.js');
  launch('gateway', SHARED, path.join('dev', 'gateway.js'));

  const results = [];
  for (const s of SERVICES) results.push([s.name, await waitFor(s.port, `/api/${s.name}/health`)]);
  results.push(['gateway', await waitFor(GATEWAY_PORT, '/')]);

  console.log('\nHealth check:');
  for (const [name, ok] of results) console.log(`  ${name.padEnd(9)} ${ok ? 'OK' : 'NOT RESPONDING'}`);
  if (results.every(([, ok]) => ok)) {
    console.log(`\nAll services are running. Open http://localhost:${GATEWAY_PORT} in your browser.`);
  } else {
    console.log('\nSome services did not start. Read the [service] error lines above.');
  }
  console.log('Press Ctrl+C in this window to stop everything.');
})();

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
