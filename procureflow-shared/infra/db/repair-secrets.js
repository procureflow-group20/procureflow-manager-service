
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { Client } = require('pg');
const {
  SecretsManagerClient,
  CreateSecretCommand,
  PutSecretValueCommand,
  DescribeSecretCommand,
} = require('@aws-sdk/client-secrets-manager');

const ROLES = ['auth_svc', 'requests_svc', 'manager_svc', 'finance_svc'];

const SECRET_IDS = {
  auth_svc: 'procureflow/auth/db',
  requests_svc: 'procureflow/requests/db',
  manager_svc: 'procureflow/manager/db',
  finance_svc: 'procureflow/finance/db',
};

const ownerUrl = process.env.DATABASE_URL;

if (!ownerUrl) {
  console.error('DATABASE_URL missing from infra/db/.env');
  process.exit(1);
}

const randomPassword = () =>
  crypto.randomBytes(30).toString('base64url');

function roleUrl(role, password) {
  const u = new URL(ownerUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

async function putSecret(sm, name, value) {
  try {
    await sm.send(new DescribeSecretCommand({ SecretId: name }));
    await sm.send(
      new PutSecretValueCommand({
        SecretId: name,
        SecretString: value,
      })
    );
  } catch (e) {
    if (e.name !== 'ResourceNotFoundException') throw e;

    await sm.send(
      new CreateSecretCommand({
        Name: name,
        SecretString: value,
      })
    );
  }
}

async function main() {
  const db = new Client({ connectionString: ownerUrl });
  await db.connect();

  const passwords = {};

  console.log('Resetting service role passwords...');

  for (const role of ROLES) {
    passwords[role] = randomPassword();

   await db.query(
  `ALTER ROLE ${role} WITH PASSWORD '${passwords[role]}'`
);
  }

  await db.end();

  const sm = new SecretsManagerClient({
    region: process.env.AWS_REGION || 'us-east-1',
    endpoint: process.env.AWS_ENDPOINT_URL || 'http://localhost:4566',
  });

  console.log('Creating/updating database secrets...');

  for (const role of ROLES) {
    await putSecret(
      sm,
      SECRET_IDS[role],
      roleUrl(role, passwords[role])
    );
    console.log(`Updated: ${SECRET_IDS[role]}`);
  }

  const jwtSecret = crypto.randomBytes(48).toString('base64url');

  await putSecret(sm, 'procureflow/jwt', jwtSecret);

  console.log('Updated: procureflow/jwt');
  console.log('Secrets repair completed successfully.');
}

main().catch((e) => {
  console.error('Repair failed:', e.message);
  process.exit(1);
});
