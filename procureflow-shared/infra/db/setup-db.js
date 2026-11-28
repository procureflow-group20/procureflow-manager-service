#!/usr/bin/env node
/*
 * Creates the whole database in one command:
 *   1. runs schema.sql with the Neon OWNER connection,
 *   2. creates the four service roles with long random passwords,
 *   3. runs grants.sql (least privilege per service),
 *   4. inserts demo departments, users, vendors and this month's budgets,
 *   5. stores each service's connection string in AWS Secrets Manager (Floci) — the passwords
 *      are never printed and never written to the repository.
 *
 * Usage (Git Bash, shared repo folder):
 *   export DATABASE_URL='postgresql://<owner>:<pw>@<host>/<db>?sslmode=require'   # Neon owner, do NOT commit
 *   export SEED_PASSWORD='...'          # password for the demo accounts (min 10 chars, letter + digit)
 *   node infra/db/setup-db.js           # add --local-env to also write infra/db/.service-urls.env for local runs
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');
const bcrypt = require('bcryptjs');
const {
  SecretsManagerClient, CreateSecretCommand, PutSecretValueCommand, DescribeSecretCommand,
} = require('@aws-sdk/client-secrets-manager');

const ROLES = ['auth_svc', 'requests_svc', 'manager_svc', 'finance_svc'];
const SECRET_IDS = {
  auth_svc: 'procureflow/auth/db',
  requests_svc: 'procureflow/requests/db',
  manager_svc: 'procureflow/manager/db',
  finance_svc: 'procureflow/finance/db',
};

const ownerUrl = process.env.DATABASE_URL;
const seedPassword = process.env.SEED_PASSWORD;
const writeLocalEnv = process.argv.includes('--local-env');
const skipSecrets = process.argv.includes('--no-secrets');

function fail(msg) { console.error(`ERROR: ${msg}`); process.exit(1); }
if (!ownerUrl) fail('set DATABASE_URL to the Neon owner connection string');
if (!seedPassword || seedPassword.length < 10 || !/[A-Za-z]/.test(seedPassword) || !/[0-9]/.test(seedPassword)) {
  fail('set SEED_PASSWORD (at least 10 characters with a letter and a digit)');
}

const randomPassword = () => crypto.randomBytes(30).toString('base64url');
function roleUrl(role, password) {
  const u = new URL(ownerUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

async function putSecret(sm, name, value) {
  try {
    await sm.send(new DescribeSecretCommand({ SecretId: name }));
    await sm.send(new PutSecretValueCommand({ SecretId: name, SecretString: value }));
  } catch (e) {
    if (e.name !== 'ResourceNotFoundException') throw e;
    await sm.send(new CreateSecretCommand({ Name: name, SecretString: value }));
  }
}

function currentPeriod() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${p.find((x) => x.type === 'year').value}-${p.find((x) => x.type === 'month').value}`;
}

async function main() {
  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  console.log('1/5 schema');
  await db.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

  console.log('2/5 service roles');
  const passwords = {};
  for (const role of ROLES) {
    passwords[role] = randomPassword();
    const exists = await db.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    // identifiers are fixed constants above; the password is passed as a literal through format()
    const verb = exists.rowCount ? 'ALTER' : 'CREATE';
    const sql = await db.query(`SELECT format('${verb} ROLE %I WITH LOGIN PASSWORD %L', $1::text, $2::text) AS s`, [role, passwords[role]]);
    await db.query(sql.rows[0].s);
    const dbName = new URL(ownerUrl).pathname.slice(1) || 'postgres';
    const grantConnect = await db.query("SELECT format('GRANT CONNECT ON DATABASE %I TO %I', $1::text, $2::text) AS s", [dbName, role]);
    await db.query(grantConnect.rows[0].s);
  }

  console.log('3/5 grants');
  await db.query(fs.readFileSync(path.join(__dirname, 'grants.sql'), 'utf8'));

  console.log('4/5 seed data');
  const hash = await bcrypt.hash(seedPassword, 10);
  const depts = [
    ['Information Technology', 'IT-100', 150000],
    ['Marketing', 'MK-200', 80000],
    ['Operations', 'OP-300', 120000],
    ['Finance', 'FN-400', 50000],
  ];
  const deptIds = {};
  for (const [name, cc, alloc] of depts) {
    const r = await db.query('INSERT INTO departments (name, cost_center, monthly_allocation) VALUES ($1,$2,$3) RETURNING id', [name, cc, alloc]);
    deptIds[cc] = r.rows[0].id;
  }
  const users = [
    ['Mona Hassan', 'finance@procureflow.test', 'FINANCE', 'FN-400'],
    ['Karim Adel', 'it.manager@procureflow.test', 'MANAGER', 'IT-100'],
    ['Nour Samir', 'marketing.manager@procureflow.test', 'MANAGER', 'MK-200'],
    ['Tarek Fawzy', 'ops.manager@procureflow.test', 'MANAGER', 'OP-300'],
    ['Ahmed Ali', 'ahmed@procureflow.test', 'EMPLOYEE', 'IT-100'],
    ['Sara Mostafa', 'sara@procureflow.test', 'EMPLOYEE', 'IT-100'],
    ['Omar Khaled', 'omar@procureflow.test', 'EMPLOYEE', 'MK-200'],
    ['Laila Youssef', 'laila@procureflow.test', 'EMPLOYEE', 'OP-300'],
  ];
  for (const [name, email, role, cc] of users) {
    const r = await db.query('INSERT INTO users (name, email, password_hash, role, department_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [name, email, hash, role, deptIds[cc]]);
    if (role === 'MANAGER') await db.query('UPDATE departments SET manager_id = $1 WHERE id = $2', [r.rows[0].id, deptIds[cc]]);
  }
  const vendors = [
    ['Dell Technologies Egypt', 'sales@dell-eg.example', '+20 2 1111 1111'],
    ['Raya Distribution', 'b2b@raya.example', '+20 2 2222 2222'],
    ['B.TECH Business', 'business@btech.example', '+20 2 3333 3333'],
    ['Microsoft Egypt', 'licensing@ms-eg.example', '+20 2 4444 4444'],
    ['Office Pro Supplies', 'orders@officepro.example', '+20 2 5555 5555'],
  ];
  for (const v of vendors) await db.query('INSERT INTO vendors (name, contact_email, phone) VALUES ($1,$2,$3)', v);
  await db.query(
    'INSERT INTO budgets (department_id, period, allocated) SELECT id, $1, monthly_allocation FROM departments',
    [currentPeriod()],
  );
  await db.end();

  console.log('5/5 secrets');
  if (!skipSecrets) {
   const sm = new SecretsManagerClient({
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.AWS_ENDPOINT_URL || 'http://localhost:4566',
});
    for (const role of ROLES) await putSecret(sm, SECRET_IDS[role], roleUrl(role, passwords[role]));
    try {
      await sm.send(new DescribeSecretCommand({ SecretId: 'procureflow/jwt' }));
      console.log('   procureflow/jwt already exists (kept)');
    } catch (e) {
      if (e.name !== 'ResourceNotFoundException') throw e;
      await sm.send(new CreateSecretCommand({ Name: 'procureflow/jwt', SecretString: crypto.randomBytes(48).toString('base64url') }));
    }
    console.log('   stored: procureflow/jwt, ' + Object.values(SECRET_IDS).join(', '));
  }
  if (writeLocalEnv) {
    const file = path.join(__dirname, '.service-urls.env'); // in .gitignore
    const lines = ROLES.map((r) => `${r.toUpperCase()}_DATABASE_URL=${roleUrl(r, passwords[r])}`);
    fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
    console.log(`   local connection strings written to ${file} (git-ignored)`);
  }
  console.log('Done. Demo accounts use SEED_PASSWORD: finance@, it.manager@, ahmed@procureflow.test ...');
}

main().catch((e) => { console.error('setup failed:', e.message); process.exit(1); });
