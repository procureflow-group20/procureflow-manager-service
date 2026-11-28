const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const bcrypt = require('bcryptjs');
const { Client } = require('pg');

async function main() {
  const db = new Client({
    connectionString: process.env.DATABASE_URL,
  });

  await db.connect();

  const newPassword = 'Manager12345';
  const hash = await bcrypt.hash(newPassword, 10);

  const result = await db.query(
    `UPDATE users
     SET password_hash = $1,
         failed_logins = 0,
         locked_until = NULL
     WHERE email = $2
     RETURNING email, role`,
    [hash, 'it.manager@procureflow.test']
  );

  if (result.rowCount === 0) {
    console.log('Manager account not found.');
  } else {
    console.log('Manager password reset successfully!');
    console.log(result.rows[0]);
  }

  await db.end();
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});