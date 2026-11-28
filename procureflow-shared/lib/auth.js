// JWT helpers used by every service. Identity (user id, role, department) is read ONLY
// from a verified token, never from the request body.
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('./config');
const { AppError } = require('./errors');
const logger = require('./logger');

const ISSUER = 'procureflow';
const ROLES = ['EMPLOYEE', 'MANAGER', 'FINANCE'];

async function signToken(user) {
  const secret = await getJwtSecret();
  return jwt.sign(
    { role: user.role, dept: user.department_id, name: user.name },
    secret,
    { algorithm: 'HS256', subject: user.id, issuer: ISSUER, expiresIn: '30m' },
  );
}

// Rejects requests without a valid token (401).
function verifyJwt() {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer ([A-Za-z0-9_\-.]+)$/);
    if (!match) return next(new AppError(401, 'UNAUTHENTICATED', 'Login required'));
    try {
      const secret = await getJwtSecret();
      // algorithm pinned to HS256 and issuer checked: tokens signed with "none" or another key fail
      const p = jwt.verify(match[1], secret, { algorithms: ['HS256'], issuer: ISSUER });
      if (!ROLES.includes(p.role)) throw new Error('unknown role');
      req.user = { id: p.sub, role: p.role, departmentId: p.dept, name: p.name };
      return next();
    } catch (e) {
      logger.warn('AUTH_INVALID_TOKEN', { requestId: req.requestId, path: req.originalUrl, reason: e.name });
      return next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired token'));
    }
  };
}

// Default deny: a route must list the roles that may use it, everyone else gets 403.
function requireRole(...roles) {
  if (!roles.length) throw new Error('requireRole() needs at least one role');
  return (req, res, next) => {
    if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Login required'));
    if (!roles.includes(req.user.role)) {
      logger.warn('ACCESS_DENIED', { requestId: req.requestId, userId: req.user.id, role: req.user.role, path: req.originalUrl, needs: roles });
      return next(new AppError(403, 'FORBIDDEN', 'Your role is not allowed to do this'));
    }
    return next();
  };
}

module.exports = { signToken, verifyJwt, requireRole, ROLES, ISSUER };
