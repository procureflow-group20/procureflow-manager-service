// Structured JSON logs (one line per event). On Lambda, stdout goes to the function's
// CloudWatch log group, where metric filters match fields such as $.action.
// Secrets are never logged: redact() removes sensitive keys before printing.
const SENSITIVE = /pass(word)?|token|secret|authorization|cookie|connection|database_?url|dsn/i;

function redact(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 4) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  }
  return out;
}

function write(level, action, fields = {}) {
  const line = {
    time: new Date().toISOString(),
    level,
    service: process.env.SERVICE_NAME || 'unknown',
    action,
    ...redact(fields),
  };
  line.action = action; // a field named "action" must never replace the event name matched by the CloudWatch metric filters
  const text = JSON.stringify(line);
  if (level === 'ERROR') console.error(text); else console.log(text);
}

const logger = {
  info: (action, fields) => write('INFO', action, fields),
  warn: (action, fields) => write('WARN', action, fields),
  error: (action, fields) => write('ERROR', action, fields),
};

// Logs every HTTP request once it has finished (method, route, status, time, who).
function requestLogger(req, res, next) {
  const started = Date.now();
  res.on('finish', () => {
    const fields = {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      ms: Date.now() - started,
      userId: req.user ? req.user.id : undefined,
      role: req.user ? req.user.role : undefined,
    };
    if (res.statusCode === 401) logger.warn('HTTP_401', fields);
    else if (res.statusCode === 403) logger.warn('HTTP_403', fields);
    else if (res.statusCode >= 500) logger.error('HTTP_5XX', fields);
    else logger.info('HTTP_REQUEST', fields);
  });
  next();
}

module.exports = Object.assign(logger, { requestLogger, redact });
