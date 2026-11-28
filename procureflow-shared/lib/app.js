// Builds an Express app with the same security headers, CORS, body limit, logging and
// error format for every service.
const express = require('express');
const crypto = require('crypto');
const logger = require('./logger');
const { notFoundHandler, errorHandler } = require('./errors');
const { isLambda } = require('./config');

function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  });
  next();
}

function cors(req, res, next) {
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (origin && allowed.includes(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600',
    });
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
}

/**
 * @param {string} service   service name, e.g. "finance-service"
 * @param {Array<[string, import('express').Router]>} mounts   [pathPrefix, router] pairs
 * @param {(app: import('express').Express) => void} [extra]   optional hook (e.g. local-only routes)
 */
function createApp(service, mounts, extra) {
  process.env.SERVICE_NAME = process.env.SERVICE_NAME || service;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use((req, res, next) => {
    req.requestId = req.headers['x-amzn-trace-id'] || req.headers['x-request-id'] || crypto.randomUUID();
    next();
  });
  app.use(securityHeaders);
  app.use(cors);
  app.use(express.json({ limit: '100kb' }));
  app.use(logger.requestLogger);
  for (const [prefix] of mounts) {
    app.get(`${prefix}/health`, (req, res) => res.json({ status: 'ok', service, runtime: isLambda() ? 'lambda' : 'local' }));
  }
  if (extra) extra(app);
  for (const [prefix, router] of mounts) app.use(prefix, router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
