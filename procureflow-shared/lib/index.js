const config = require('./config');
const db = require('./db');
const errors = require('./errors');
const logger = require('./logger');
const auth = require('./auth');
const validation = require('./validate');
const events = require('./events');
const express = require('express');
const { createApp } = require('./app');
const workflow = require('./workflow');

// snake_case database rows -> camelCase JSON; numeric strings from pg (NUMERIC) -> numbers.
const NUMERIC_KEYS = /amount|allocated|spent|remaining|rate|total|quantity|count/i;
function camel(row) {
  if (!row) return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    const key = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    out[key] = typeof v === 'string' && NUMERIC_KEYS.test(k) && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  }
  return out;
}
const camelAll = (rows) => rows.map(camel);

// Wraps async route handlers so thrown errors reach the error handler.
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { ...config, db, ...errors, logger, ...auth, ...validation, ...events, createApp, ah, workflow, camel, camelAll, express };
