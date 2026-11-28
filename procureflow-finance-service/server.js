// Local development: same Express app on your PC (npm run dev). Monthly job: npm run job:rollover
const path = require('path');
// Load THIS service's .env by absolute path, so it works from any current directory (Windows included).
require('dotenv').config({ path: path.join(__dirname, '.env') });
if (!process.env.JWT_SECRET && !process.env.JWT_SECRET_ID) {
  console.warn('WARNING: JWT_SECRET is not set in .env - logins will fail. Run "npm run local:setup" in procureflow-shared.');
}
const app = require('./src/app');

const port = Number(process.env.PORT || 3003);
app.listen(port, () => console.log(`finance-service listening on http://localhost:${port}`));
