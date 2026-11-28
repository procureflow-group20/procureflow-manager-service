#!/usr/bin/env node
// ProcureFlow integrated + security test suite (Group 20).
// Runs the full Employee -> Manager -> Finance workflow across the three services, then the
// controlled security tests required by the brief, against ANY deployment:
//   BASE_URL=http://<api-id>.execute-api.localhost.floci.io:4566 SEED_PASSWORD=... node tests/e2e.mjs
// Results are written to tests/results/ (JSON + Markdown tables for the report).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const PW = process.env.SEED_PASSWORD;
if (!PW) { console.error('Set SEED_PASSWORD (the demo accounts password used by setup-db.js)'); process.exit(1); }

const results = [];
const T = {};          // tokens
const S = {};          // state shared between steps

async function api(method, p, { token, body, raw, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) { payload = raw; h['content-type'] = h['content-type'] || 'application/json'; }
  else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
  const res = await fetch(BASE + p, { method, headers: h, body: payload });
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: res.status, json, text, headers: res.headers };
}

async function step(id, area, scenario, expected, fn) {
  let actual = ''; let pass = false; let evidence = '';
  try {
    const r = await fn();
    ({ actual, pass, evidence = '' } = r);
  } catch (e) {
    actual = `ERROR ${e.message}`; pass = false;
  }
  results.push({ id, area, scenario, expected, actual, result: pass ? 'PASS' : 'FAIL', evidence });
  console.log(`${pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m'}  ${id.padEnd(7)} ${scenario}  ->  ${actual}`);
}
const expectStatus = (r, code, extra = true) => ({ actual: `${r.status}${r.json && r.json.error ? ` ${r.json.error.code}` : ''}`, pass: r.status === code && extra, evidence: r.text.slice(0, 160) });

const login = async (email) => {
  const r = await api('POST', '/api/auth/login', { body: { email, password: PW } });
  if (r.status !== 200) throw new Error(`login ${email} -> ${r.status}`);
  return r.json.token;
};
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

function newRequest(over = {}) {
  return {
    title: 'Laptops for the support team', description: 'Two laptops for new hires starting next month.',
    quantity: 2, suggestedPriority: 'HIGH',
    quotes: [
      { vendorId: S.vendors[0].id, quoteNumber: 'DELL-Q-1001', amount: 1000, currency: 'USD', validUntil: inDays(30), selected: true },
      { vendorId: S.vendors[1].id, quoteNumber: 'RAYA-7781', amount: 52000, currency: 'EGP', validUntil: inDays(20), selected: false },
    ],
    ...over,
  };
}

async function main() {
  console.log(`ProcureFlow tests against ${BASE}\n`);
  // ------------------------------------------------------------------ logins
  await step('INT-01', 'Auth', 'Seeded users log in and receive a JWT', '200 for every role', async () => {
    T.emp = await login('ahmed@procureflow.test');
    T.emp2 = await login('sara@procureflow.test');
    T.mkEmp = await login('omar@procureflow.test');
    T.opsEmp = await login('laila@procureflow.test');
    T.mgr = await login('it.manager@procureflow.test');
    T.mkMgr = await login('marketing.manager@procureflow.test');
    T.opsMgr = await login('ops.manager@procureflow.test');
    T.fin = await login('finance@procureflow.test');
    return { actual: '200 x8', pass: true };
  });
  await step('INT-02', 'Auth', 'GET /api/auth/me returns the profile from the token', '200', async () => {
    const r = await api('GET', '/api/auth/me', { token: T.mgr });
    S.itDept = r.json && r.json.user.departmentId;
    return expectStatus(r, 200, r.json.user.role === 'MANAGER');
  });

  // ------------------------------------------------------------------ employee
  await step('INT-03', 'Request', 'Employee reads the active vendor list (from Finance service)', '200, active vendors only', async () => {
    const r = await api('GET', '/api/vendors', { token: T.emp });
    S.vendors = r.json.vendors;
    return expectStatus(r, 200, S.vendors.length >= 2 && !('contactEmail' in S.vendors[0]));
  });
  await step('INT-04', 'Request', 'Live exchange rate USD->EGP (external API, cached)', '200 with rateToEgp', async () => {
    const r = await api('GET', '/api/requests/fx-rate?currency=USD', { token: T.emp });
    S.usdRate = r.json && r.json.rateToEgp;
    return expectStatus(r, 200, S.usdRate > 0);
  });
  await step('INT-05', 'Request', 'Employee submits a request with 2 quotes (USD selected)', '201, PENDING_MANAGER, total converted to EGP', async () => {
    const r = await api('POST', '/api/requests', { token: T.emp, body: newRequest() });
    S.req1 = r.json && r.json.request;
    S.req1Quote = r.json && r.json.quotes.find((q) => q.isSelected);
    const okTotal = S.req1 && Math.abs(S.req1.totalAmountEgp - 1000 * S.usdRate) < 0.01;
    return { ...expectStatus(r, 201, S.req1.status === 'PENDING_MANAGER' && okTotal), actual: `${r.status} ${S.req1 && S.req1.status} total=${S.req1 && S.req1.totalAmountEgp}` };
  });
  await step('INT-06', 'Request', 'Quote PDF uploaded to the private S3 bucket with a presigned POST', '200 form, S3 accepts file', async () => {
    const r = await api('POST', `/api/requests/${S.req1.id}/quotes/${S.req1Quote.id}/upload`, { token: T.emp, body: { contentType: 'application/pdf' } });
    const form = new FormData();
    for (const [k, v] of Object.entries(r.json.fields)) form.append(k, v);
    form.append('file', new Blob([Buffer.from('%PDF-1.4\n% ProcureFlow test quote\n')], { type: 'application/pdf' }), 'quote.pdf');
    const up = await fetch(r.json.url, { method: 'POST', body: form });
    return { actual: `${r.status} / S3 ${up.status}`, pass: r.status === 200 && up.status < 300 };
  });
  await step('INT-07', 'Request', 'Owner gets a 5-minute download link for the quote', '200 with signed URL', async () => {
    const r = await api('GET', `/api/requests/${S.req1.id}/quotes/${S.req1Quote.id}/file`, { token: T.emp });
    const file = r.json && r.json.url ? await fetch(r.json.url) : null;
    const body = file ? Buffer.from(await file.arrayBuffer()).toString('latin1') : '';
    return { actual: `${r.status} / download ${file && file.status}`, pass: r.status === 200 && body.startsWith('%PDF') };
  });
  await step('INT-08', 'Request', 'Employee lists and searches own requests', '200 containing the new request', async () => {
    const r = await api('GET', '/api/requests?q=Laptops', { token: T.emp });
    return expectStatus(r, 200, r.json.items.some((i) => i.id === S.req1.id));
  });

  // ------------------------------------------------------------------ manager
  await step('INT-09', 'Manager', 'Manager sees the request in the department queue', '200 containing the request', async () => {
    const r = await api('GET', '/api/manager/requests', { token: T.mgr });
    return expectStatus(r, 200, r.json.items.some((i) => i.id === S.req1.id));
  });
  await step('INT-10', 'Manager', 'Manager reads own department budget from the Finance service', '200 with remaining', async () => {
    const r = await api('GET', `/api/finance/budgets/${S.itDept}/current`, { token: T.mgr });
    return expectStatus(r, 200, r.json.budget.remaining > 0);
  });
  await step('INT-11', 'Manager', 'Manager asks the employee a question', '200, NEEDS_INFO', async () => {
    const r = await api('POST', `/api/manager/requests/${S.req1.id}/ask`, { token: T.mgr, body: { question: 'Which team members will use these laptops?' } });
    return expectStatus(r, 200, r.json.status === 'NEEDS_INFO');
  });
  await step('INT-12', 'Request', 'Resubmit without answering is refused', '400 ANSWER_REQUIRED', async () => {
    const r = await api('POST', `/api/requests/${S.req1.id}/resubmit`, { token: T.emp });
    return expectStatus(r, 400);
  });
  await step('INT-13', 'Request', 'Employee answers and resubmits -> back to the manager', '201 then 200 PENDING_MANAGER', async () => {
    const m = await api('POST', `/api/requests/${S.req1.id}/messages`, { token: T.emp, body: { body: 'The two new support engineers, Mai and Hany.' } });
    const r = await api('POST', `/api/requests/${S.req1.id}/resubmit`, { token: T.emp });
    return { actual: `${m.status} / ${r.status} ${r.json && r.json.status}`, pass: m.status === 201 && r.status === 200 && r.json.status === 'PENDING_MANAGER' };
  });
  await step('INT-14', 'Manager', 'Manager forwards with final priority -> RequestForwarded event -> finance queue', '200 PENDING_FINANCE, request in finance queue', async () => {
    const r = await api('POST', `/api/manager/requests/${S.req1.id}/forward`, { token: T.mgr, body: { finalPriority: 'URGENT', note: 'Needed before onboarding on the 1st.' } });
    await new Promise((res) => setTimeout(res, 700));
    const q = await api('GET', '/api/finance/pending', { token: T.fin });
    const item = q.json.items.find((i) => i.id === S.req1.id);
    return { actual: `${r.status} ${r.json && r.json.status} / queue ${item ? item.finalPriority : 'missing'}`, pass: r.status === 200 && item && item.finalPriority === 'URGENT' };
  });
  await step('INT-15', 'Request', 'Employee cannot edit after forwarding', '409 NOT_EDITABLE', async () => {
    const r = await api('PUT', `/api/requests/${S.req1.id}`, { token: T.emp, body: newRequest({ title: 'Changed after forwarding' }) });
    return expectStatus(r, 409);
  });

  // ------------------------------------------------------------------ finance
  await step('INT-16', 'Finance', 'Finance asks BOTH employee and manager for information', '200 NEEDS_INFO target BOTH', async () => {
    const r = await api('POST', `/api/finance/requests/${S.req1.id}/request-info`, { token: T.fin, body: { target: 'BOTH', question: 'Please confirm the laptop model and why the cheaper quote was not selected.' } });
    return expectStatus(r, 200, r.json.status === 'NEEDS_INFO');
  });
  await step('INT-17', 'Integration', 'Employee answers first: request waits for the manager too', '200, still NEEDS_INFO', async () => {
    await api('POST', `/api/requests/${S.req1.id}/messages`, { token: T.emp, body: { body: 'Dell Latitude 5450; Raya quote has a 12-week delivery time.' } });
    const r = await api('POST', `/api/requests/${S.req1.id}/resubmit`, { token: T.emp });
    return expectStatus(r, 200, r.json.status === 'NEEDS_INFO');
  });
  await step('INT-18', 'Integration', 'Manager answers: request returns to finance', '201, PENDING_FINANCE', async () => {
    const r = await api('POST', `/api/manager/requests/${S.req1.id}/answer`, { token: T.mgr, body: { body: 'Confirmed, delivery time is the reason.' } });
    return expectStatus(r, 201, r.json.status === 'PENDING_FINANCE');
  });
  await step('INT-19', 'Finance', 'Approve a reduced amount: budget checked and deducted in one transaction', '200 APPROVED, remaining budget reduced', async () => {
    const before = await api('GET', `/api/finance/budgets/${S.itDept}/current`, { token: T.fin });
    const amount = Math.round((S.req1.totalAmountEgp - 1000) * 100) / 100;
    const r = await api('POST', `/api/finance/requests/${S.req1.id}/approve`, { token: T.fin, body: { amountEgp: amount, note: 'Approved without the extended warranty.' } });
    const after = await api('GET', `/api/finance/budgets/${S.itDept}/current`, { token: T.fin });
    const diff = Math.round((before.json.budget.remaining - after.json.budget.remaining) * 100) / 100;
    return { actual: `${r.status} ${r.json && r.json.status}, budget -${diff}`, pass: r.status === 200 && diff === amount };
  });
  await step('INT-20', 'Request', 'Employee sees APPROVED, approved amount, decision and history', '200', async () => {
    const r = await api('GET', `/api/requests/${S.req1.id}`, { token: T.emp });
    const ok = r.json.request.status === 'APPROVED' && r.json.decision && r.json.decision.decision === 'APPROVED' && r.json.history.length >= 6;
    return { actual: `${r.status} ${r.json.request.status}, ${r.json.history.length} history rows`, pass: r.status === 200 && ok };
  });
  await step('INT-21', 'Finance', 'Decision is in the append-only DynamoDB audit log', '200 with APPROVED entry', async () => {
    const r = await api('GET', `/api/finance/audit?requestId=${S.req1.id}`, { token: T.fin });
    return expectStatus(r, 200, r.json.trail.some((t) => t.action === 'APPROVED'));
  });
  await step('INT-22', 'Finance', 'Dashboard counters and department budgets', '200', async () => {
    const r = await api('GET', '/api/finance/dashboard', { token: T.fin });
    return expectStatus(r, 200, r.json.budgets.length >= 4);
  });
  await step('INT-23', 'Finance', 'Finance adds a vendor (201) and a duplicate is refused (409)', '201 then 409', async () => {
    const name = `Test Vendor ${Date.now()}`;
    const a = await api('POST', '/api/vendors', { token: T.fin, body: { name, contactEmail: 'sales@test-vendor.example' } });
    const b = await api('POST', '/api/vendors', { token: T.fin, body: { name } });
    S.newVendor = a.json && a.json.vendor;
    return { actual: `${a.status} / ${b.status}`, pass: a.status === 201 && b.status === 409 };
  });
  await step('INT-24', 'Finance', 'Deactivated vendor cannot be used in a new request', '200 then 422 VENDOR_INACTIVE', async () => {
    const p = await api('PATCH', `/api/vendors/${S.newVendor.id}`, { token: T.fin, body: { status: 'INACTIVE' } });
    const body = newRequest(); body.quotes[0].vendorId = S.newVendor.id;
    const r = await api('POST', '/api/requests', { token: T.emp, body });
    return { actual: `${p.status} / ${r.status} ${r.json && r.json.error && r.json.error.code}`, pass: p.status === 200 && r.status === 422 };
  });
  await step('INT-25', 'Request', 'Employee cancels a pending request', '204, CANCELLED', async () => {
    const c = await api('POST', '/api/requests', { token: T.emp, body: newRequest({ title: 'Monitor arms' }) });
    const d = await api('DELETE', `/api/requests/${c.json.request.id}`, { token: T.emp });
    const g = await api('GET', `/api/requests/${c.json.request.id}`, { token: T.emp });
    return { actual: `${d.status} ${g.json.request.status}`, pass: d.status === 204 && g.json.request.status === 'CANCELLED' };
  });
  await step('INT-26', 'Manager', 'Manager rejects with a reason; missing reason is refused', '400 then 200 REJECTED', async () => {
    const c = await api('POST', '/api/requests', { token: T.emp2, body: newRequest({ title: 'Gaming chairs' }) });
    const bad = await api('POST', `/api/manager/requests/${c.json.request.id}/reject`, { token: T.mgr, body: {} });
    const r = await api('POST', `/api/manager/requests/${c.json.request.id}/reject`, { token: T.mgr, body: { reason: 'Not a business need this quarter.' } });
    return { actual: `${bad.status} / ${r.status} ${r.json && r.json.status}`, pass: bad.status === 400 && r.status === 200 };
  });

  // ------------------------------------------------------------------ security
  await step('SEC-01', 'Unauthenticated', 'No token on a protected route', '401', async () => expectStatus(await api('GET', '/api/requests'), 401));
  await step('SEC-02', 'Unauthenticated', 'Tampered JWT (role changed to FINANCE, old signature)', '401', async () => {
    const [h, p, s] = T.emp.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    payload.role = 'FINANCE';
    const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${s}`;
    return expectStatus(await api('GET', '/api/finance/pending', { token: forged }), 401);
  });
  await step('SEC-03', 'Unauthenticated', 'Unsigned JWT with alg "none"', '401', async () => {
    const h = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    const p = Buffer.from(JSON.stringify({ sub: 'x', role: 'FINANCE', iss: 'procureflow' })).toString('base64url');
    return expectStatus(await api('GET', '/api/finance/pending', { token: `${h}.${p}.` }), 401);
  });
  await step('SEC-04', 'Unauthorized role', 'Employee calls the finance approve endpoint', '403', async () => expectStatus(await api('POST', `/api/finance/requests/${S.req1.id}/approve`, { token: T.emp, body: { amountEgp: 1 } }), 403));
  await step('SEC-05', 'Unauthorized role', 'Employee calls the manager queue', '403', async () => expectStatus(await api('GET', '/api/manager/requests', { token: T.emp }), 403));
  await step('SEC-06', 'Unauthorized role', 'Manager calls the finance pending queue', '403', async () => expectStatus(await api('GET', '/api/finance/pending', { token: T.mgr }), 403));
  await step('SEC-07', 'Unauthorized role', 'Employee tries to add a vendor', '403', async () => expectStatus(await api('POST', '/api/vendors', { token: T.emp, body: { name: 'Hacker Ltd' } }), 403));
  await step('SEC-08', 'Ownership', 'Employee opens another employee\'s request by changing the id (IDOR)', '403', async () => expectStatus(await api('GET', `/api/requests/${S.req1.id}`, { token: T.emp2 }), 403));
  await step('SEC-09', 'Ownership', 'Manager of Marketing opens an IT request', '403', async () => expectStatus(await api('GET', `/api/manager/requests/${S.req1.id}`, { token: T.mkMgr }), 403));
  await step('SEC-10', 'Ownership', 'Manager of Marketing reads the IT department budget', '403', async () => expectStatus(await api('GET', `/api/finance/budgets/${S.itDept}/current`, { token: T.mkMgr }), 403));
  await step('SEC-11', 'Ownership', 'Employee of another department downloads someone else\'s quote file', '403', async () => expectStatus(await api('GET', `/api/requests/${S.req1.id}/quotes/${S.req1Quote.id}/file`, { token: T.mkEmp }), 403));
  await step('SEC-12', 'Invalid input', 'Negative amount, missing title, two selected quotes', '400 with details', async () => {
    const body = newRequest({ title: '' }); body.quotes[0].amount = -5; body.quotes[1].selected = true;
    const r = await api('POST', '/api/requests', { token: T.emp, body });
    return expectStatus(r, 400, Array.isArray(r.json.error.details) && r.json.error.details.length >= 2);
  });
  await step('SEC-13', 'Invalid input', 'Malformed JSON, invalid id and a 200 KB body', '400 / 400 / 413', async () => {
    const a = await api('POST', '/api/requests', { token: T.emp, raw: '{"title": "x",' });
    const b = await api('GET', '/api/requests/not-a-uuid', { token: T.emp });
    const c = await api('POST', '/api/requests', { token: T.emp, raw: JSON.stringify({ title: 'x'.repeat(200000) }) });
    return { actual: `${a.status} / ${b.status} / ${c.status}`, pass: a.status === 400 && b.status === 400 && c.status === 413 };
  });
  await step('SEC-14', 'Invalid input', 'SQL injection text in the search box', '200, no rows, no error', async () => {
    const r = await api('GET', `/api/requests?q=${encodeURIComponent("' OR 1=1; DROP TABLE users;--")}`, { token: T.emp });
    return expectStatus(r, 200, r.json.items.length === 0);
  });
  await step('SEC-15', 'Invalid input', 'Expired quote and unsupported currency', '422 / 400', async () => {
    const a = newRequest(); a.quotes[0].validUntil = '2020-01-01';
    const b = newRequest(); b.quotes[0].currency = 'BTC';
    const ra = await api('POST', '/api/requests', { token: T.emp, body: a });
    const rb = await api('POST', '/api/requests', { token: T.emp, body: b });
    return { actual: `${ra.status} / ${rb.status}`, pass: ra.status === 422 && rb.status === 400 };
  });
  await step('SEC-16', 'Business rule', 'Approve more than requested', '400 AMOUNT_ABOVE_REQUESTED', async () => {
    const c = await api('POST', '/api/requests', { token: T.opsEmp, body: newRequest({ title: 'Forklift battery', quotes: [{ vendorId: S.vendors[2].id, quoteNumber: 'BT-1', amount: 70000, currency: 'EGP', validUntil: inDays(10), selected: true }] }) });
    const c2 = await api('POST', '/api/requests', { token: T.opsEmp, body: newRequest({ title: 'Pallet racks', quotes: [{ vendorId: S.vendors[2].id, quoteNumber: 'BT-2', amount: 70000, currency: 'EGP', validUntil: inDays(10), selected: true }] }) });
    S.opsA = c.json.request.id; S.opsB = c2.json.request.id;
    for (const id of [S.opsA, S.opsB]) await api('POST', `/api/manager/requests/${id}/forward`, { token: T.opsMgr, body: { finalPriority: 'HIGH', note: 'Warehouse needs it.' } });
    return expectStatus(await api('POST', `/api/finance/requests/${S.opsA}/approve`, { token: T.fin, body: { amountEgp: 70001 } }), 400);
  });
  await step('SEC-17', 'Business rule', 'Two approvals at the same moment exceed the budget (120,000 EGP, 2 x 70,000)', 'one 200, one 409 BUDGET_EXCEEDED', async () => {
    const [a, b] = await Promise.all([S.opsA, S.opsB].map((id) => api('POST', `/api/finance/requests/${id}/approve`, { token: T.fin, body: { amountEgp: 70000 } })));
    const codes = [a.status, b.status].sort();
    const loser = [a, b].find((x) => x.status === 409);
    return { actual: codes.join(' + ') + (loser ? ` ${loser.json.error.code}` : ''), pass: codes[0] === 200 && codes[1] === 409 && loser.json.error.code === 'BUDGET_EXCEEDED' };
  });
  await step('SEC-18', 'Business rule', 'Deciding an already decided request', '409 WRONG_STATUS', async () => expectStatus(await api('POST', `/api/finance/requests/${S.req1.id}/reject`, { token: T.fin, body: { reason: 'Second decision attempt' } }), 409));
  await step('SEC-19', 'Invalid input', 'Fake PDF (text file renamed) is blocked before download', '422 FILE_REJECTED', async () => {
    const c = await api('POST', '/api/requests', { token: T.emp, body: newRequest({ title: 'Docking stations' }) });
    const q = c.json.quotes[0];
    const f = await api('POST', `/api/requests/${c.json.request.id}/quotes/${q.id}/upload`, { token: T.emp, body: { contentType: 'application/pdf' } });
    const form = new FormData();
    for (const [k, v] of Object.entries(f.json.fields)) form.append(k, v);
    form.append('file', new Blob(['MZ this is not a pdf'], { type: 'application/pdf' }), 'evil.pdf');
    await fetch(f.json.url, { method: 'POST', body: form });
    return expectStatus(await api('GET', `/api/requests/${c.json.request.id}/quotes/${q.id}/file`, { token: T.emp }), 422);
  });
  await step('SEC-20', 'Auth', 'Registration ignores an injected role (privilege escalation attempt)', '201, role EMPLOYEE', async () => {
    const deps = await api('GET', '/api/auth/departments');
    const r = await api('POST', '/api/auth/register', { body: { name: 'Eve Tester', email: `eve${Date.now()}@procureflow.test`, password: 'StrongPass123', departmentId: deps.json.departments[0].id, role: 'FINANCE' } });
    return expectStatus(r, 201, r.json.user.role === 'EMPLOYEE');
  });
  await step('SEC-21', 'Auth', 'Wrong e-mail and wrong password give the same answer (no user enumeration)', 'identical 401', async () => {
    const a = await api('POST', '/api/auth/login', { body: { email: 'nobody@procureflow.test', password: 'Whatever123' } });
    const b = await api('POST', '/api/auth/login', { body: { email: 'sara@procureflow.test', password: 'Whatever123' } });
    return { actual: `${a.status} "${a.json.error.message}" / ${b.status}`, pass: a.status === 401 && b.status === 401 && a.json.error.message === b.json.error.message };
  });
  await step('SEC-22', 'Auth', 'Brute force: 5 wrong passwords lock the account, even the right password is refused', '401 x5 then 423', async () => {
    const codes = [];
    for (let i = 0; i < 5; i += 1) codes.push((await api('POST', '/api/auth/login', { body: { email: 'laila@procureflow.test', password: `Wrong${i}pass` } })).status);
    const r = await api('POST', '/api/auth/login', { body: { email: 'laila@procureflow.test', password: PW } });
    return { actual: `${codes.join(',')} then ${r.status}`, pass: codes.every((c) => c === 401) && r.status === 423 };
  });
  await step('SEC-23', 'Hardening', 'Security headers on API responses; unknown route gives 404 without stack trace', 'nosniff, DENY, 404 JSON', async () => {
    const r = await api('GET', '/api/requests/health');
    const n = await api('GET', '/api/finance/does-not-exist', { token: T.fin });
    const ok = r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY' && !r.headers.get('x-powered-by');
    return { actual: `headers ${ok ? 'ok' : 'missing'} / ${n.status}`, pass: ok && n.status === 404 && !/at .*\.js/.test(n.text) };
  });
  await step('SEC-24', 'Secret exposure', 'Repository scan: no passwords, keys, tokens or connection strings committed', '0 findings', async () => {
    const findings = scanForSecrets(path.resolve(HERE, '..', '..'));
    return { actual: `${findings.length} findings`, pass: findings.length === 0, evidence: findings.slice(0, 5).join('; ') };
  });
  if (process.env.SERVICE_URLS_FILE) {
    await step('SEC-25', 'Least privilege', 'Database roles: requests_svc cannot set amounts or cancel an approved request, finance_svc cannot delete decisions, manager_svc cannot read password hashes', 'permission denied / trigger blocks', async () => dbPrivilegeChecks());
  }

  // ------------------------------------------------------------------ report
  const passed = results.filter((r) => r.result === 'PASS').length;
  console.log(`\n${passed}/${results.length} passed`);
  const out = path.join(HERE, 'results');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), results }, null, 2));
  const md = (rows) => ['| ID | Area | Scenario | Expected | Actual | Result |', '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.area} | ${r.scenario} | ${r.expected} | ${String(r.actual).replace(/\|/g, '/')} | ${r.result} |`)].join('\n');
  fs.writeFileSync(path.join(out, 'integration-tests.md'), `# Integrated tests (${new Date().toISOString()})\n\n${md(results.filter((r) => r.id.startsWith('INT')))}\n`);
  fs.writeFileSync(path.join(out, 'security-tests.md'), `# Security tests (${new Date().toISOString()})\n\n${md(results.filter((r) => r.id.startsWith('SEC')))}\n`);
  process.exit(passed === results.length ? 0 : 1);
}

// Looks for things that must never be committed. node_modules, .env files and results are skipped.
function scanForSecrets(root) {
  const patterns = [
    [/postgres(ql)?:\/\/[^:\s'"]+:[^@\s'"<>]{6,}@/i, 'database URL with password'],
    [/AKIA[0-9A-Z]{16}/, 'AWS access key'],
    [/-----BEGIN (RSA |EC )?PRIVATE KEY-----/, 'private key'],
    [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'JWT token'],
    [/(JWT_SECRET|SEED_PASSWORD|DB_PASSWORD)\s*=\s*['"]?[A-Za-z0-9+/_-]{8,}/, 'secret assignment'],
  ];
  const skip = new Set(['node_modules', '.git', 'results']);
  const findings = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      if (/^\.env($|\.)|\.service-urls\.env$|\.zip$|\.png$|\.jpg$/.test(e.name) && !e.name.endsWith('.example')) continue;
      const text = fs.readFileSync(full, 'utf8');
      for (const [re, label] of patterns) if (re.test(text)) findings.push(`${path.relative(root, full)}: ${label}`);
    }
  };
  walk(root);
  return findings;
}

async function dbPrivilegeChecks() {
  const { default: pg } = await import('pg');
  const env = Object.fromEntries(fs.readFileSync(process.env.SERVICE_URLS_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
  const attempt = async (url, sql, params = []) => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try { await c.query(sql, params); return 'ALLOWED'; } catch (e) { return e.code === '42501' ? 'permission denied' : e.message.includes('ILLEGAL_TRANSITION') ? 'trigger blocked' : e.message; } finally { await c.end(); }
  };
  const a = await attempt(env.REQUESTS_SVC_DATABASE_URL, 'UPDATE purchase_requests SET approved_amount_egp = 1 WHERE id = $1', [S.opsB]);
  const b = await attempt(env.REQUESTS_SVC_DATABASE_URL, "UPDATE purchase_requests SET status = 'CANCELLED' WHERE id = $1", [S.req1.id]);
  const c = await attempt(env.FINANCE_SVC_DATABASE_URL, 'DELETE FROM decisions');
  const d = await attempt(env.MANAGER_SVC_DATABASE_URL, 'SELECT password_hash FROM users LIMIT 1');
  const pass = [a, c, d].every((x) => x === 'permission denied') && b === 'trigger blocked';
  return { actual: `${a} / ${b} / ${c} / ${d}`, pass };
}

main().catch((e) => { console.error(e); process.exit(1); });
