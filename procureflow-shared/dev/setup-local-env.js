#!/usr/bin/env node
// LOCAL DEVELOPMENT ONLY. Makes every service's .env ready for running on your own PC.
//   npm run local:setup        (from the procureflow-shared folder)
//
// What it does (safe to run many times):
//   * creates a missing .env from the service's .env.example
//   * makes sure ALL four services share ONE valid JWT_SECRET (32+ characters, generated randomly
//     if none exists). Different secrets per service would make every token fail with 401.
//   * makes sure each service has a DATABASE_URL (re-used from your existing .env files, or from
//     infra/db/.service-urls.env if setup-db.js wrote it)
//   * turns off the cloud-only DB_SECRET_ID / JWT_SECRET_ID lines when a local value is present
//     (they would make the service ask Floci/AWS Secrets Manager instead of using your .env)
//   * fixes missing/wrong PORT, ALLOWED_ORIGINS and local event forwarding
// It NEVER prints passwords, connection strings or secrets, and never touches the cloud deployment.
// The first time it changes an existing .env it keeps a copy as ".env.backup".
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVICES = [
  { name: 'auth', dir: 'procureflow-shared/auth', port: 3000, role: 'auth_svc', urlKey: 'AUTH_SVC_DATABASE_URL' },
  { name: 'requests', dir: 'procureflow-requests-service', port: 3001, role: 'requests_svc', urlKey: 'REQUESTS_SVC_DATABASE_URL' },
  { name: 'manager', dir: 'procureflow-manager-service', port: 3002, role: 'manager_svc', urlKey: 'MANAGER_SVC_DATABASE_URL' },
  { name: 'finance', dir: 'procureflow-finance-service', port: 3003, role: 'finance_svc', urlKey: 'FINANCE_SVC_DATABASE_URL' },
];

// Values that are NOT secrets: they only point the AWS SDK at the local Floci emulator.
const COMMON_DEFAULTS = {
  ALLOWED_ORIGINS: 'http://localhost:8080',
  AWS_REGION: 'us-east-1',
  AWS_ENDPOINT_URL: 'http://localhost:4566',
  AWS_ACCESS_KEY_ID: 'test',
  AWS_SECRET_ACCESS_KEY: 'test',
  EVENT_BUS: 'procureflow-events',
};
const EXTRA_DEFAULTS = {
  requests: { FX_TABLE: 'fx-rate-cache', QUOTES_BUCKET: 'procureflow-quotes', S3_PUBLIC_ENDPOINT: 'http://localhost:4566' },
  finance: { AUDIT_TABLE: 'finance-audit-log', LOCAL_EVENTS: '1' },
  // Locally nothing can invoke the finance service from EventBridge, so the manager service
  // forwards "RequestForwarded" events straight to it. Without this, forwarded requests never
  // show up in the finance queue.
  manager: { LOCAL_EVENT_FORWARD: 'http://localhost:3003/_local/events' },
};

const LINE_KEY = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

function unquote(v) {
  v = v.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1);
  return v;
}

function parse(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(LINE_KEY);
    if (m && !line.trim().startsWith('#')) out[m[1]] = unquote(m[2]);
  }
  return out;
}

function setKey(lines, key, value) {
  const i = lines.findIndex((l) => !l.trim().startsWith('#') && (l.match(LINE_KEY) || [])[1] === key);
  if (i >= 0) lines[i] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
}

function disableKey(lines, key, why) {
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].trim().startsWith('#') && (lines[i].match(LINE_KEY) || [])[1] === key) {
      lines[i] = `# ${why}: ${lines[i]}`;
    }
  }
}

function readEnvFile(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function roleOf(url) {
  try { return decodeURIComponent(new URL(url).username); } catch { return null; }
}

function run({ quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  const warnings = [];
  const state = SERVICES.map((s) => {
    const dir = path.join(ROOT, s.dir);
    const file = path.join(dir, '.env');
    const example = path.join(dir, '.env.example');
    const existing = readEnvFile(file);
    const fromExample = existing === null ? readEnvFile(example) : null;
    const text = existing !== null ? existing : (fromExample || '');
    return { ...s, dir, file, hadFile: existing !== null, text, vars: parse(text), changed: existing === null };
  });

  // service-urls.env is written by "npm run db:setup -- --local-env"
  const urlsFile = path.join(ROOT, 'procureflow-shared', 'infra', 'db', '.service-urls.env');
  const generated = parse(readEnvFile(urlsFile) || '');

  // ---- one JWT secret for everybody
  const candidates = state.map((s) => s.vars.JWT_SECRET).filter((v) => v && v.length >= 32);
  let jwt = candidates[0];
  let jwtGenerated = false;
  if (!jwt) { jwt = crypto.randomBytes(48).toString('base64url'); jwtGenerated = true; }

  // ---- a database URL for everybody
  const anyUrl = state.map((s) => s.vars.DATABASE_URL).find(Boolean);

  for (const s of state) {
    const lines = s.text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const before = lines.join('\n');
    const eol = /\r\n/.test(s.text) ? '\r\n' : '\n';

    // JWT
    if (s.vars.JWT_SECRET !== jwt) { setKey(lines, 'JWT_SECRET', jwt); }
    if (s.vars.JWT_SECRET_ID) disableKey(lines, 'JWT_SECRET_ID', 'disabled for local run (local JWT_SECRET is used)');

    // Database
    let url = s.vars.DATABASE_URL;
    let dbSource = 'own .env';
    if (!url && generated[s.urlKey]) { url = generated[s.urlKey]; dbSource = 'infra/db/.service-urls.env'; }
    if (!url && anyUrl) { url = anyUrl; dbSource = 'copied from another service .env'; }
    if (url) {
      if (s.vars.DATABASE_URL !== url) setKey(lines, 'DATABASE_URL', url);
      if (s.vars.DB_SECRET_ID) disableKey(lines, 'DB_SECRET_ID', 'disabled for local run (local DATABASE_URL is used)');
      const role = roleOf(url);
      if (dbSource.startsWith('copied') && role && role.endsWith('_svc') && role !== s.role) {
        warnings.push(`${s.name}: DATABASE_URL was copied from another service (database user "${role}"). `
          + `That user may lack permissions for this service. Run "npm run db:setup -- --local-env" (see LOCAL-SETUP.md) to get one URL per service.`);
      }
    } else if (!s.vars.DB_SECRET_ID) {
      warnings.push(`${s.name}: no DATABASE_URL found. Open ${path.relative(ROOT, s.file)} and add DATABASE_URL=postgresql://...`);
    }

    // Port + non-secret local defaults
    if (String(s.vars.PORT) !== String(s.port)) setKey(lines, 'PORT', String(s.port));
    if (!s.vars.SERVICE_NAME) setKey(lines, 'SERVICE_NAME', `${s.name}-service`);
    for (const [k, v] of Object.entries({ ...COMMON_DEFAULTS, ...(EXTRA_DEFAULTS[s.name] || {}) })) {
      if (!s.vars[k]) setKey(lines, k, v);
    }
    if (s.vars.ALLOWED_ORIGINS && !s.vars.ALLOWED_ORIGINS.split(',').map((x) => x.trim()).includes('http://localhost:8080')) {
      setKey(lines, 'ALLOWED_ORIGINS', `${s.vars.ALLOWED_ORIGINS},http://localhost:8080`);
    }

    const after = lines.join('\n');
    if (after !== before || !s.hadFile) {
      if (s.hadFile && !fs.existsSync(`${s.file}.backup`)) fs.copyFileSync(s.file, `${s.file}.backup`);
      fs.writeFileSync(s.file, after.split('\n').join(eol) + eol, { mode: 0o600 });
      s.changed = true;
    }
    s.final = parse(fs.readFileSync(s.file, 'utf8'));
    s.dbSource = dbSource;
  }

  log('Local configuration check (secret values are never shown):');
  for (const s of state) {
    const f = s.final;
    const dbOk = Boolean(f.DATABASE_URL) || Boolean(f.DB_SECRET_ID);
    const role = f.DATABASE_URL ? roleOf(f.DATABASE_URL) : null;
    log(`  ${s.name.padEnd(9)} .env ${s.changed ? 'updated' : 'ok     '} | port ${f.PORT} | JWT_SECRET ${f.JWT_SECRET && f.JWT_SECRET.length >= 32 ? 'ok' : 'MISSING'}`
      + ` | database ${dbOk ? 'set' : 'MISSING'}${role ? ` (user: ${role})` : ''}`);
  }
  if (jwtGenerated) log('  A new random JWT_SECRET was generated and shared by all four services.');
  for (const w of warnings) log(`  WARNING: ${w}`);
  return { ok: state.every((s) => s.final.JWT_SECRET && s.final.JWT_SECRET.length >= 32 && (s.final.DATABASE_URL || s.final.DB_SECRET_ID)), warnings, services: SERVICES };
}

module.exports = { run, SERVICES, ROOT };

if (require.main === module) {
  const r = run();
  process.exit(r.ok ? 0 : 1);
}
