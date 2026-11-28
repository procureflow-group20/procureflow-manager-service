// One error format for every service: { "error": { "code", "message", "details"? } }
const logger = require('./logger');

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (msg, details) => new AppError(400, 'VALIDATION_ERROR', msg, details);
const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
const forbidden = (msg = 'You are not allowed to do this') => new AppError(403, 'FORBIDDEN', msg);
const conflict = (code, msg) => new AppError(409, code, msg);

function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'ROUTE_NOT_FOUND', message: 'Route not found' } });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    const body = { error: { code: err.code, message: err.message } };
    if (err.details) body.error.details = err.details;
    return res.status(err.status).json(body);
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Body is not valid JSON' } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'Body is larger than 100 KB' } });
  }
  // PostgreSQL errors that are the client's fault
  if (err.code === '23505') return res.status(409).json({ error: { code: 'DUPLICATE', message: 'This value already exists' } });
  if (err.code === '23514') return res.status(409).json({ error: { code: 'RULE_VIOLATION', message: 'The change breaks a business rule' } });
  if (err.code === '22P02' || err.code === '23503') return res.status(400).json({ error: { code: 'INVALID_REFERENCE', message: 'Invalid identifier or reference' } });
  if (err.code === 'P0001' && /ILLEGAL_TRANSITION/.test(err.message)) {
    logger.warn('ILLEGAL_TRANSITION_BLOCKED', { userId: req.user && req.user.id, route: req.originalUrl });
    return res.status(409).json({ error: { code: 'ILLEGAL_TRANSITION', message: 'This status change is not allowed' } });
  }
  if (err.code === '42501') {
    logger.error('DB_PERMISSION_DENIED', { route: req.originalUrl, detail: err.message });
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal error' } });
  }
  logger.error('UNHANDLED_ERROR', { route: req.originalUrl, message: err.message, stack: err.stack });
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal error' } });
}

module.exports = { AppError, badRequest, notFound, forbidden, conflict, notFoundHandler, errorHandler };
