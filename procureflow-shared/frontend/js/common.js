/* Shared by every page: config, session, API calls, safe DOM building, navigation, formatting.
   User text is always inserted with textContent (never innerHTML) to prevent stored XSS. */
(function () {
  const CFG = window.PROCUREFLOW_CONFIG || {};
  const API = (CFG.API_URL || '').replace(/\/$/, '');

  // ---------- session (sessionStorage: cleared when the tab closes, never put in URLs)
  const session = {
    get token() { return sessionStorage.getItem('pf_token'); },
    get user() { try { return JSON.parse(sessionStorage.getItem('pf_user')); } catch { return null; } },
    save(token, user) { sessionStorage.setItem('pf_token', token); sessionStorage.setItem('pf_user', JSON.stringify(user)); },
    clear() { sessionStorage.removeItem('pf_token'); sessionStorage.removeItem('pf_user'); },
  };

  class ApiError extends Error {
    constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
  }

  async function api(method, path, body) {
    const headers = {};
    if (session.token) headers.Authorization = `Bearer ${session.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection.');
    }
    if (res.status === 204) return null;
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (res.status === 401 && path !== '/api/auth/login') {
      session.clear();
      location.href = 'index.html?expired=1';
      throw new ApiError(401, 'UNAUTHENTICATED', 'Session expired');
    }
    if (!res.ok) {
      const e = (data && data.error) || {};
      throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`, e.details);
    }
    return data;
  }

  // ---------- DOM helpers
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v); // CSSOM: allowed by our CSP
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'value') node.value = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === undefined || c === null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }
  const $ = (sel) => document.querySelector(sel);
  // append children, skipping null/false (native append would print "null")
  const mount = (node, ...children) => { node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false)); return node; };
  const clear = (node) => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
  const param = (name) => new URLSearchParams(location.search).get(name);

  // ---------- formatting
  const egp = (n) => (n === null || n === undefined || n === '' ? '—'
    : `${Number(n).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`);
  const money = (n, cur) => `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
  const date = (d) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : '—');
  const STATUS_LABEL = {
    PENDING_MANAGER: 'Waiting for manager', PENDING_FINANCE: 'Waiting for finance', NEEDS_INFO: 'Needs information',
    APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled',
  };
  const badge = (status) => el('span', { class: `badge s-${String(status).toLowerCase()}` }, STATUS_LABEL[status] || status);
  const prio = (p) => (p ? el('span', { class: `prio p-${p.toLowerCase()}` }, p) : el('span', { class: 'muted' }, '—'));

  // ---------- feedback
  function toast(message, type = 'ok') {
    let box = $('#toasts');
    if (!box) { box = el('div', { id: 'toasts' }); document.body.append(box); }
    const t = el('div', { class: `toast ${type}` }, message);
    box.append(t);
    setTimeout(() => t.remove(), 4500);
  }
  function showError(err, target) {
    const lines = [err.message].concat(err.details || []);
    if (target) { clear(target).append(el('div', { class: 'alert' }, ...lines.map((l) => el('div', {}, l)))); }
    else toast(err.message, 'err');
  }
  // Disable a button while an action runs.
  async function busy(button, fn) {
    if (button) button.disabled = true;
    try { return await fn(); } finally { if (button) button.disabled = false; }
  }

  // ---------- navigation + page guard (the backend enforces roles; this only picks the right screen)
  const HOME = { EMPLOYEE: 'employee.html', MANAGER: 'manager.html', FINANCE: 'finance.html' };
  const MENU = {
    EMPLOYEE: [['employee.html', 'My requests'], ['new-request.html', 'New request']],
    MANAGER: [['manager.html', 'Department queue']],
    FINANCE: [['finance.html', 'Approvals dashboard'], ['budgets.html', 'Budgets'], ['vendors.html', 'Vendors']],
  };
  function guard(...roles) {
    const user = session.user;
    if (!session.token || !user) { location.href = 'index.html'; throw new Error('not logged in'); }
    if (roles.length && !roles.includes(user.role)) { location.href = HOME[user.role]; throw new Error('wrong role'); }
    renderNav(user);
    return user;
  }
  function renderNav(user) {
    const here = location.pathname.split('/').pop();
    const nav = el('header', { class: 'topbar' },
      el('a', { class: 'brand', href: HOME[user.role] }, el('span', { class: 'logo' }, 'PF'), 'ProcureFlow'),
      el('nav', {}, ...MENU[user.role].map(([href, label]) => el('a', { href, class: here === href ? 'active' : '' }, label))),
      el('div', { class: 'who' },
        el('div', {}, el('strong', {}, user.name), el('div', { class: 'muted small' }, `${user.role.toLowerCase()} · ${user.departmentName || ''}`)),
        el('button', { class: 'ghost', onclick: () => { session.clear(); location.href = 'index.html'; } }, 'Log out')));
    document.body.prepend(nav);
  }

  // ---------- shared widgets
  function timeline(history, messages) {
    const items = [
      ...history.map((h) => ({ at: h.createdAt, kind: 'h', h })),
      ...messages.map((m) => ({ at: m.createdAt, kind: 'm', m })),
    ].sort((a, b) => new Date(a.at) - new Date(b.at));
    if (!items.length) return el('p', { class: 'muted' }, 'No activity yet.');
    return el('ol', { class: 'timeline' }, ...items.map((it) => (it.kind === 'h'
      ? el('li', { class: 'tl-status' },
        el('div', { class: 'tl-head' }, el('strong', {}, it.h.actorName), ` (${it.h.actorRole.toLowerCase()}) `,
          it.h.fromStatus ? STATUS_LABEL[it.h.fromStatus] : 'Created', ' → ', STATUS_LABEL[it.h.toStatus] || it.h.toStatus),
        it.h.note ? el('div', { class: 'tl-note' }, it.h.note) : null,
        el('div', { class: 'muted small' }, date(it.h.createdAt)))
      : el('li', { class: 'tl-msg' },
        el('div', { class: 'tl-head' }, el('strong', {}, it.m.authorName), ` (${it.m.authorRole.toLowerCase()}) → ${it.m.recipientRole.toLowerCase()}`),
        el('div', { class: 'bubble' }, it.m.body),
        el('div', { class: 'muted small' }, date(it.m.createdAt))))));
  }

  function quotesTable(requestId, quotes) {
    return el('table', { class: 'table' },
      el('thead', {}, el('tr', {}, ...['', 'Vendor', 'Quote #', 'Amount', 'Rate', 'In EGP', 'Valid until', 'File'].map((h) => el('th', {}, h)))),
      el('tbody', {}, ...quotes.map((q) => el('tr', { class: q.isSelected ? 'selected' : '' },
        el('td', {}, q.isSelected ? el('span', { class: 'tag' }, 'Selected') : ''),
        el('td', {}, q.vendorName), el('td', {}, q.quoteNumber), el('td', {}, money(q.amount, q.currency)),
        el('td', { class: 'muted' }, q.currency === 'EGP' ? '—' : Number(q.fxRate).toFixed(4)),
        el('td', {}, egp(q.amountEgp)), el('td', {}, day(q.validUntil)),
        el('td', {}, q.hasFile ? el('button', { class: 'link', onclick: (e) => openQuote(requestId, q.id, e.target) }, 'Download') : el('span', { class: 'muted' }, 'none'))))));
  }
  async function openQuote(requestId, quoteId, btn) {
    await busy(btn, async () => {
      try {
        const r = await api('GET', `/api/requests/${requestId}/quotes/${quoteId}/file`);
        window.location.assign(r.url); // short-lived signed link, the file downloads as an attachment
      } catch (e) { showError(e); }
    });
  }

  function budgetBar(b, extra) {
    const pct = b.allocated > 0 ? Math.min(100, Math.round((b.spent / b.allocated) * 100)) : 100;
    const after = extra ? Math.min(100, Math.round(((b.spent + extra) / b.allocated) * 100)) : null;
    return el('div', { class: 'budget' },
      el('div', { class: 'bar' }, el('div', { class: 'fill', style: { width: `${pct}%` } }),
        after && after > pct ? el('div', { class: `fill next ${b.spent + extra > b.allocated ? 'over' : ''}`, style: { left: `${pct}%`, width: `${Math.max(0, after - pct)}%` } }) : null),
      el('div', { class: 'small' }, `Spent ${egp(b.spent)} of ${egp(b.allocated)} · `, el('strong', {}, `${egp(b.remaining)} left`), ` (${b.period})`));
  }

  window.PF = { api, session, ApiError, el, $, clear, mount, param, egp, money, date, day, badge, prio, toast, showError, busy, guard, HOME, STATUS_LABEL, timeline, quotesTable, budgetBar };
}());
