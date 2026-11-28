#!/usr/bin/env node
// Generates tests/postman/ProcureFlow.postman_collection.json: one folder per service with
// normal, invalid and security requests. Import it in Postman, set baseUrl and password, run it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = (code, extra = '') => [`pm.test('status ${code}', () => pm.response.to.have.status(${code}));`, extra].filter(Boolean);
const req = (name, method, url, { token, body, tests = [], pre = [] } = {}) => ({
  name,
  event: [
    ...(pre.length ? [{ listen: 'prerequest', script: { type: 'text/javascript', exec: pre } }] : []),
    { listen: 'test', script: { type: 'text/javascript', exec: tests } },
  ],
  request: {
    method,
    header: [
      ...(token ? [{ key: 'Authorization', value: `Bearer {{${token}}}` }] : []),
      ...(body ? [{ key: 'Content-Type', value: 'application/json' }] : []),
    ],
    ...(body && { body: { mode: 'raw', raw: JSON.stringify(body, null, 2) } }),
    url: `{{baseUrl}}${url}`,
  },
});
const login = (who, email) => req(`Login ${who}`, 'POST', '/api/auth/login', {
  body: { email, password: '{{password}}' },
  tests: [...T(200), `pm.collectionVariables.set('tok_${who}', pm.response.json().token);`],
});
const quote = { vendorId: '{{vendorId}}', quoteNumber: 'PM-001', amount: 500, currency: 'USD', validUntil: '{{validUntil}}', selected: true };

const collection = {
  info: { name: 'ProcureFlow (Group 20)', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    description: 'Run in order. Variables: baseUrl (API Gateway URL), password (demo SEED_PASSWORD).' },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:8080' }, { key: 'password', value: '' },
    { key: 'validUntil', value: new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10) },
  ],
  item: [
    { name: '0 Auth (shared)', item: [
      login('emp', 'ahmed@procureflow.test'), login('emp2', 'sara@procureflow.test'), login('mgr', 'it.manager@procureflow.test'),
      login('mkmgr', 'marketing.manager@procureflow.test'), login('fin', 'finance@procureflow.test'),
      req('Login wrong password -> 401', 'POST', '/api/auth/login', { body: { email: 'ahmed@procureflow.test', password: 'Wrong12345' }, tests: T(401) }),
      req('Me', 'GET', '/api/auth/me', { token: 'tok_mgr', tests: [...T(200), "pm.collectionVariables.set('itDept', pm.response.json().user.departmentId);"] }),
    ] },
    { name: '1 Purchase Request Service (Youssef Ghazy)', item: [
      req('Vendors (active)', 'GET', '/api/vendors', { token: 'tok_emp', tests: [...T(200), "pm.collectionVariables.set('vendorId', pm.response.json().vendors[0].id);"] }),
      req('FX rate USD', 'GET', '/api/requests/fx-rate?currency=USD', { token: 'tok_emp', tests: T(200) }),
      req('Create request -> 201', 'POST', '/api/requests', { token: 'tok_emp', body: { title: 'Postman test laptops', description: 'Created by Postman', quantity: 1, suggestedPriority: 'HIGH', quotes: [quote] },
        tests: [...T(201), "pm.collectionVariables.set('reqId', pm.response.json().request.id); pm.collectionVariables.set('quoteId', pm.response.json().quotes[0].id);"] }),
      req('Create invalid (negative, missing title) -> 400', 'POST', '/api/requests', { token: 'tok_emp', body: { description: 'x', quantity: 1, suggestedPriority: 'HIGH', quotes: [{ ...quote, amount: -1 }] }, tests: T(400) }),
      req('List own requests', 'GET', '/api/requests', { token: 'tok_emp', tests: T(200) }),
      req('Get own request', 'GET', '/api/requests/{{reqId}}', { token: 'tok_emp', tests: T(200) }),
      req('Other employee opens it (IDOR) -> 403', 'GET', '/api/requests/{{reqId}}', { token: 'tok_emp2', tests: T(403) }),
      req('Upload form for quote file', 'POST', '/api/requests/{{reqId}}/quotes/{{quoteId}}/upload', { token: 'tok_emp', body: { contentType: 'application/pdf' }, tests: T(200) }),
      req('No token -> 401', 'GET', '/api/requests', { tests: T(401) }),
    ] },
    { name: '2 Manager Review Service (Ziad Harfoush)', item: [
      req('Department queue', 'GET', '/api/manager/requests', { token: 'tok_mgr', tests: T(200) }),
      req('Other department manager -> 403', 'GET', '/api/manager/requests/{{reqId}}', { token: 'tok_mkmgr', tests: T(403) }),
      req('Employee on manager route -> 403', 'GET', '/api/manager/requests', { token: 'tok_emp', tests: T(403) }),
      req('Forward without note -> 400', 'POST', '/api/manager/requests/{{reqId}}/forward', { token: 'tok_mgr', body: { finalPriority: 'HIGH' }, tests: T(400) }),
      req('Forward -> 200', 'POST', '/api/manager/requests/{{reqId}}/forward', { token: 'tok_mgr', body: { finalPriority: 'URGENT', note: 'Needed now' }, tests: T(200) }),
      req('Forward twice -> 409', 'POST', '/api/manager/requests/{{reqId}}/forward', { token: 'tok_mgr', body: { finalPriority: 'URGENT', note: 'Again' }, tests: T(409) }),
      req('Summary', 'GET', '/api/manager/summary', { token: 'tok_mgr', tests: T(200) }),
    ] },
    { name: '3 Finance Approval & Budget Service (Ziyad Abdalla)', item: [
      req('Pending queue', 'GET', '/api/finance/pending', { token: 'tok_fin', tests: T(200) }),
      req('Dashboard', 'GET', '/api/finance/dashboard', { token: 'tok_fin', tests: T(200) }),
      req('Manager on finance route -> 403', 'GET', '/api/finance/pending', { token: 'tok_mgr', tests: T(403) }),
      req('Approve more than requested -> 400', 'POST', '/api/finance/requests/{{reqId}}/approve', { token: 'tok_fin', body: { amountEgp: 999999999 }, tests: T(400) }),
      req('Approve 1000 EGP -> 200', 'POST', '/api/finance/requests/{{reqId}}/approve', { token: 'tok_fin', body: { amountEgp: 1000, note: 'Partial approval' }, tests: T(200) }),
      req('Decide again -> 409', 'POST', '/api/finance/requests/{{reqId}}/reject', { token: 'tok_fin', body: { reason: 'second decision' }, tests: T(409) }),
      req('Audit trail', 'GET', '/api/finance/audit?requestId={{reqId}}', { token: 'tok_fin', tests: T(200) }),
      req('Budgets', 'GET', '/api/finance/budgets', { token: 'tok_fin', tests: T(200) }),
      req('Manager reads own budget', 'GET', '/api/finance/budgets/{{itDept}}/current', { token: 'tok_mgr', tests: T(200) }),
      req('Other manager reads IT budget -> 403', 'GET', '/api/finance/budgets/{{itDept}}/current', { token: 'tok_mkmgr', tests: T(403) }),
      req('Employee adds vendor -> 403', 'POST', '/api/vendors', { token: 'tok_emp', body: { name: 'Hacker Ltd' }, tests: T(403) }),
    ] },
  ],
};
const out = path.join(HERE, 'postman');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'ProcureFlow.postman_collection.json'), `${JSON.stringify(collection, null, 2)}\n`);
console.log('written tests/postman/ProcureFlow.postman_collection.json');
