#!/usr/bin/env node
// LOCAL DEVELOPMENT ONLY. Stops whatever node process is listening on the ProcureFlow local ports.
//   npm run local:stop         or double-click stop-local.bat
const { spawnSync } = require('child_process');

const PORTS = [3000, 3001, 3002, 3003, Number(process.env.GATEWAY_PORT || 8080)];
const win = process.platform === 'win32';

function pidsOnPort(port) {
  if (win) {
    const out = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).stdout || '';
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 5 && cols[3] === 'LISTENING' && cols[1].endsWith(`:${port}`)) pids.add(cols[4]);
    }
    return [...pids];
  }
  const out = spawnSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout || '';
  return out.split(/\s+/).filter(Boolean);
}

function isNode(pid) {
  if (!win) return true;
  const out = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).stdout || '';
  return /node\.exe/i.test(out);
}

let stopped = 0;
for (const port of PORTS) {
  for (const pid of pidsOnPort(port)) {
    if (!isNode(pid)) { console.log(`Port ${port}: used by a non-node program (PID ${pid}), left alone.`); continue; }
    const r = win ? spawnSync('taskkill', ['/PID', pid, '/F']) : spawnSync('kill', [pid]);
    console.log(`Port ${port}: ${r.status === 0 ? 'stopped' : 'could not stop'} node process ${pid}`);
    if (r.status === 0) stopped += 1;
  }
}
console.log(stopped ? 'Done.' : 'Nothing was running on the ProcureFlow ports.');
