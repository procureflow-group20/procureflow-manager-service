// Reads configuration. Secrets come from AWS Secrets Manager when a secret id is set
// (on Floci / AWS), otherwise from a local .env value (development only).
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const cache = new Map();
let client;

async function readSecret(secretId) {
  if (cache.has(secretId)) return cache.get(secretId);
  client = client || new SecretsManagerClient({});
  const out = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  const value = out.SecretString;
  cache.set(secretId, value); // kept in memory for the life of the Lambda container, never logged
  return value;
}

async function getDatabaseUrl() {
  if (process.env.DB_SECRET_ID) return readSecret(process.env.DB_SECRET_ID);
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  throw new Error('Database is not configured: set DB_SECRET_ID (cloud) or DATABASE_URL (local .env)');
}

async function getJwtSecret() {
  let value;
  if (process.env.JWT_SECRET_ID) {
    value = await readSecret(process.env.JWT_SECRET_ID);
  } else {
    value = process.env.JWT_SECRET;
    if (!value) {
      // Message names the missing variable only; it never prints any secret value.
      throw new Error('JWT secret missing: neither JWT_SECRET_ID (cloud) nor JWT_SECRET (local .env) is set. '
        + 'Local fix: run "npm run local:setup" in procureflow-shared, or add JWT_SECRET to the service .env.');
    }
  }
  if (!value || value.length < 32) throw new Error('JWT secret missing or shorter than 32 characters');
  return value;
}

const isLambda = () => Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

module.exports = { readSecret, getDatabaseUrl, getJwtSecret, isLambda };
