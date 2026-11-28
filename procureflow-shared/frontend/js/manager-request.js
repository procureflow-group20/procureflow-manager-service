// Manager: review one request — forward with final priority, reject, ask, answer finance (Manager Review Service — Ziad Harfoush).
(function () {
  const { el, $, api, clear, egp, badge, prio, showError, busy, guard, param, toast, timeline, quotesTable, budgetBar } = PF;
  const user = guard('MANAGER');
  const id = param('id');
  const app = $('#app');

  function panel(titleText, fields, buttonText, cls, run) {
    const out = el('div');
    const btn = el('button', { class: cls }, buttonText);
    btn.addEventListener('click', () => busy(btn, async () => {
      try { await run(); } catch (e) { showError(e, out); }
    }));
    return el('div', { class: 'card action' }, el('h3', {}, titleText), out, ...fields, el('div', { class: 'actions' }, btn));
  }

  async function load() {
    let d; let b;
    try {
      [d, b] = await Promise.all([api('GET', `/api/manager/requests/${id}`), api('GET', `/api/finance/budgets/${user.departmentId}/current`)]);
    } catch (e) { clear(app); showError(e, app); return; }
    const r = d.request;
    const over = r.totalAmountEgp > b.budget.remaining;
    const actions = [];
    if (r.status === 'PENDING_MANAGER') {
      const pr = el('select', {}, ...['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => el('option', { value: p, selected: p === r.suggestedPriority }, p)));
      const note = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Note for finance (required)' });
      actions.push(panel('Forward to finance', [el('label', {}, 'Final priority', pr), el('label', {}, 'Note', note)], 'Forward', 'primary', async () => {
        await api('POST', `/api/manager/requests/${id}/forward`, { finalPriority: pr.value, note: note.value });
        toast('Forwarded to finance.'); location.href = 'manager.html';
      }));
      const q = el('textarea', { rows: 2, maxlength: 1000, placeholder: 'Question for the employee' });
      actions.push(panel('Ask the employee', [q], 'Send question', '', async () => {
        await api('POST', `/api/manager/requests/${id}/ask`, { question: q.value }); toast('Question sent.'); load();
      }));
      const reason = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Reason (required, shown to the employee)' });
      actions.push(panel('Reject', [reason], 'Reject request', 'danger', async () => {
        if (!window.confirm('Reject this request?')) return;
        await api('POST', `/api/manager/requests/${id}/reject`, { reason: reason.value }); toast('Request rejected.'); location.href = 'manager.html';
      }));
    }
    if (r.status === 'NEEDS_INFO' && r.infoAskedBy === 'FINANCE' && r.infoPendingManager) {
      const a = el('textarea', { rows: 3, maxlength: 1000, placeholder: 'Your answer to finance' });
      actions.push(panel('Finance asked you a question', [el('p', { class: 'muted small' }, 'See the question in the activity below.'), a], 'Send answer', 'primary', async () => {
        const out = await api('POST', `/api/manager/requests/${id}/answer`, { body: a.value });
        toast(out.status === 'PENDING_FINANCE' ? 'Answered — the request is back with finance.' : 'Answered — still waiting for the employee.'); load();
      }));
    }
    PF.mount(clear(app), 
      el('div', { class: 'page-head' }, el('div', {}, el('a', { href: 'manager.html', class: 'small' }, '← Queue'), el('h1', {}, r.title)), badge(r.status)),
      el('div', { class: 'grid four stats' },
        el('div', { class: 'stat' }, el('span', {}, 'Employee'), el('strong', {}, r.requesterName)),
        el('div', { class: 'stat' }, el('span', {}, 'Total'), el('strong', {}, egp(r.totalAmountEgp))),
        el('div', { class: 'stat' }, el('span', {}, 'Suggested → final'), el('div', {}, prio(r.suggestedPriority), ' → ', prio(r.finalPriority))),
        el('div', { class: `stat ${r.overdue ? 'warn' : ''}` }, el('span', {}, 'Waiting'), el('strong', {}, `${r.waitingWorkingDays} working day(s)`))),
      el('div', { class: `card ${over ? 'attention' : ''}` }, el('h3', {}, 'Department budget if approved'), budgetBar(b.budget, r.totalAmountEgp),
        over ? el('p', { class: 'warn-text' }, 'This request is larger than the remaining budget. Finance can approve a reduced amount or reject it.') : null),
      ...actions,
      el('div', { class: 'card' }, el('h3', {}, 'Description'), el('p', { class: 'pre' }, r.description)),
      el('div', { class: 'card' }, el('h3', {}, 'Quotes'), quotesTable(id, d.quotes)),
      el('div', { class: 'card' }, el('h3', {}, 'Activity'), timeline(d.history, d.messages)));
  }
  load();
}());
