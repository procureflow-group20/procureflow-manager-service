// Small server-side validator: checks required fields, types, ranges, lengths and enums,
// and returns a clean object with only the allowed fields (unknown fields are dropped).
const { badRequest } = require('./errors');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,24}$/;

function checkField(name, rule, value, errors) {
  const missing = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
  if (missing) {
    if (rule.required) errors.push(`${name} is required`);
    return undefined;
  }
  switch (rule.type) {
    case 'string': {
      if (typeof value !== 'string') { errors.push(`${name} must be text`); return undefined; }
      const v = value.trim();
      if (rule.min && v.length < rule.min) errors.push(`${name} must be at least ${rule.min} characters`);
      if (rule.max && v.length > rule.max) errors.push(`${name} must be at most ${rule.max} characters`);
      if (rule.pattern && !rule.pattern.test(v)) errors.push(rule.patternMessage || `${name} has an invalid format`);
      return v;
    }
    case 'email': {
      if (typeof value !== 'string' || !EMAIL.test(value.trim())) { errors.push(`${name} must be a valid e-mail`); return undefined; }
      return value.trim().toLowerCase();
    }
    case 'number':
    case 'int': {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isFinite(n)) { errors.push(`${name} must be a number`); return undefined; }
      if (rule.type === 'int' && !Number.isInteger(n)) { errors.push(`${name} must be a whole number`); return undefined; }
      if (rule.min !== undefined && n < rule.min) errors.push(`${name} must be at least ${rule.min}`);
      if (rule.gt !== undefined && !(n > rule.gt)) errors.push(`${name} must be greater than ${rule.gt}`);
      if (rule.max !== undefined && n > rule.max) errors.push(`${name} must be at most ${rule.max}`);
      if (rule.decimals !== undefined && Math.round(n * 10 ** rule.decimals) !== n * 10 ** rule.decimals) {
        errors.push(`${name} can have at most ${rule.decimals} decimals`);
      }
      return n;
    }
    case 'enum':
      if (!rule.values.includes(value)) { errors.push(`${name} must be one of: ${rule.values.join(', ')}`); return undefined; }
      return value;
    case 'uuid':
      if (typeof value !== 'string' || !UUID.test(value)) { errors.push(`${name} must be a valid id`); return undefined; }
      return value.toLowerCase();
    case 'date':
      if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) { errors.push(`${name} must be a date (YYYY-MM-DD)`); return undefined; }
      return value;
    case 'bool':
      if (typeof value !== 'boolean') { errors.push(`${name} must be true or false`); return undefined; }
      return value;
    case 'array': {
      if (!Array.isArray(value)) { errors.push(`${name} must be a list`); return undefined; }
      if (rule.min !== undefined && value.length < rule.min) errors.push(`${name} needs at least ${rule.min} item(s)`);
      if (rule.max !== undefined && value.length > rule.max) errors.push(`${name} can have at most ${rule.max} item(s)`);
      return value.slice(0, rule.max || value.length).map((item, i) => {
        if (!rule.items) return item;
        if (item === null || typeof item !== 'object') { errors.push(`${name}[${i}] must be an object`); return {}; }
        const sub = {};
        for (const [k, r] of Object.entries(rule.items)) {
          const v = checkField(`${name}[${i}].${k}`, r, item[k], errors);
          if (v !== undefined) sub[k] = v;
        }
        return sub;
      });
    }
    default:
      throw new Error(`unknown rule type ${rule.type}`);
  }
}

function validate(schema, input) {
  const src = input && typeof input === 'object' ? input : {};
  const errors = [];
  const out = {};
  for (const [name, rule] of Object.entries(schema)) {
    const v = checkField(name, rule, src[name], errors);
    if (v !== undefined) out[name] = v;
  }
  if (errors.length) throw badRequest('Invalid input', errors);
  return out;
}

function validateId(value, what = 'id') {
  if (typeof value !== 'string' || !UUID.test(value)) throw badRequest(`Invalid ${what}`);
  return value.toLowerCase();
}

function pageParams(q) {
  const page = Math.max(1, Math.min(1000, parseInt(q.page, 10) || 1));
  const size = Math.max(1, Math.min(50, parseInt(q.size, 10) || 20));
  return { limit: size, offset: (page - 1) * size, page, size };
}

module.exports = { validate, validateId, pageParams, UUID };
