// auth-service (shared, whole team): registration, login with lockout, current user.
// Registration: Youssef Ghazy | Login + lockout: Ziad Harfoush | JWT middleware (lib/auth.js): Ziyad Abdalla

const bcrypt = require('bcryptjs');
const {
  express, createApp, ah, db, validate, signToken, verifyJwt, logger, AppError,
} = require('procureflow-lib');

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// used when the e-mail does not exist, so a wrong e-mail takes as long as a wrong password
const DUMMY_HASH = bcrypt.hashSync('dummy-password-never-used', 10);

const PASSWORD_RULE = {
  type: 'string', required: true, min: 10, max: 72,
  pattern: /^(?=.*[A-Za-z])(?=.*[0-9]).+$/, patternMessage: 'password needs at least one letter and one digit',
};

const router = express.Router();

// Public list for the registration form.
router.get('/departments', ah(async (req, res) => {
  const r = await db.query('SELECT id, name FROM departments ORDER BY name');
  res.json({ departments: r.rows });
}));

// Employees register themselves; manager and finance accounts are created by the seed script.
router.post('/register', ah(async (req, res) => {
  const body = validate({
    name: { type: 'string', required: true, min: 2, max: 100 },
    email: { type: 'email', required: true },
    password: PASSWORD_RULE,
    departmentId: { type: 'uuid', required: true },
  }, req.body);
  const dept = await db.query('SELECT id FROM departments WHERE id = $1', [body.departmentId]);
  if (!dept.rowCount) throw new AppError(400, 'VALIDATION_ERROR', 'Unknown department');
  const hash = await bcrypt.hash(body.password, 10);
  try {
    const r = await db.query(
      `INSERT INTO users (name, email, password_hash, role, department_id)
       VALUES ($1, $2, $3, 'EMPLOYEE', $4) RETURNING id, name, email, role, department_id`,
      [body.name, body.email, hash, body.departmentId],
    );
    logger.info('USER_REGISTERED', { userId: r.rows[0].id });
    res.status(201).json({ user: r.rows[0] });
  } catch (e) {
    if (e.code === '23505') throw new AppError(409, 'EMAIL_TAKEN', 'An account with this e-mail already exists');
    throw e;
  }
}));

router.post('/login', ah(async (req, res) => {
  const body = validate({
    email: { type: 'email', required: true },
    password: { type: 'string', required: true, max: 72 },
  }, req.body);
  const r = await db.query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.department_id, u.failed_logins, u.locked_until,
            d.name AS department_name
       FROM users u JOIN departments d ON d.id = u.department_id WHERE u.email = $1`,
    [body.email],
  );
  const user = r.rows[0];
  if (user && user.locked_until && new Date(user.locked_until) > new Date()) {
    logger.warn('LOGIN_LOCKED', { userId: user.id, ip: req.ip });
    throw new AppError(423, 'ACCOUNT_LOCKED', `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes.`);
  }
  const ok = await bcrypt.compare(body.password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    if (user) {
      // the lock is stored in the database, so it survives Lambda cold starts and works across instances
      await db.query(
        `UPDATE users SET
           failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
           locked_until  = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
         WHERE id = $1`,
        [user.id, MAX_FAILED, LOCK_MINUTES],
      );
    }
    logger.warn('LOGIN_FAILED', { userId: user ? user.id : undefined, knownUser: Boolean(user), ip: req.ip });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid e-mail or password');
  }
  if (user.failed_logins || user.locked_until) {
    await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
  }
  const token = await signToken(user);
  logger.info('LOGIN_SUCCESS', { userId: user.id, role: user.role });
  res.json({
    token,
    expiresIn: 1800,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, departmentId: user.department_id, departmentName: user.department_name },
  });
}));

router.get('/me', verifyJwt(), ah(async (req, res) => {
  const r = await db.query(
    `SELECT u.id, u.name, u.email, u.role, u.department_id AS "departmentId", d.name AS "departmentName"
       FROM users u JOIN departments d ON d.id = u.department_id WHERE u.id = $1`,
    [req.user.id],
  );
  if (!r.rowCount) throw new AppError(401, 'INVALID_TOKEN', 'User no longer exists');
  res.json({ user: r.rows[0] });
}));

module.exports = createApp('auth-service', [['/api/auth', router]]);
