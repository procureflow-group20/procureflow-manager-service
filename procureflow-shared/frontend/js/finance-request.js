// Finance: decide on one request — approve full/reduced amount, reject, request info (Finance service — Ziyad Abdalla).
(function () {
  const { el, $, api, clear, egp, date, badge, prio, showError, busy, guard, param, toast, timeline, quotesTable, budgetBar } = PF;
  guard('FINANCE');
  const id = param('id');
  const app = $('#app');

  function panel(titleText, fields, buttonText, cls, run) {
    const out = el('div');
    const btn = el('button', { class: cls }, buttonText);
    btn.addEventListener('click', () => busy(btn, async () => { try { await run(); } catch (e) { showError(e, out); } }));
    return el('div', { class: 'card action' }, el('h3', {}, titleText), out, ...fields, el('div', { class: 'actions' }, btn));
  }

  async function load() {
    let d; let trail = [];
    try {
      d = await api('GET', `/api/finance/requests/${id}`);
      trail = (await api('GET', `/api/finance/audit?requestId=${id}`)).trail;
    } catch (e) { clear(app); showError(e, app); return; }
    const r = d.request;
    const actions = [];
    if (r.status === 'PENDING_FINANCE') {
      const amount = el('input', { type: 'number', min: 0.01, step: 0.01, max: r.totalAmountEgp, value: Math.min(r.totalAmountEgp, Math.max(0, d.budget.remaining)) || r.totalAmountEgp });
      const note = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Optional note to the employee (e.g. why the amount was reduced)' });
      actions.push(panel('Approve', [
        el('label', {}, `Amount to approve (EGP, max ${egp(r.totalAmountEgp)})`, amount), el('label', {}, 'Note', note),
        el('p', { class: 'muted small' }, 'The budget is checked and deducted in the same database transaction. If another officer used the budget first, you will see an error and nothing is changed.'),
      ], 'Approve', 'primary', async () => {
        const out = await api('POST', `/api/finance/requests/${id}/approve`, { amountEgp: Number(amount.value), ...(note.value.trim() && { note: note.value }) });
        toast(`Approved ${egp(out.approvedAmountEgp)}. ${egp(out.remainingBudget)} left in the budget.`); load();
      }));
      const target = el('select', {}, el('option', { value: 'EMPLOYEE' }, 'Employee'), el('option', { value: 'MANAGER' }, 'Manager'), el('option', { value: 'BOTH' }, 'Both'));
      const q = el('textarea', { rows: 2, maxlength: 1000, placeholder: 'Your question' });
      actions.push(panel('Request more information', [el('label', {}, 'Ask', target), q], 'Send question', '', async () => {
        await api('POST', `/api/finance/requests/${id}/request-info`, { target: target.value, question: q.value }); toast('Question sent. The request comes back when everyone answered.'); load();
      }));
      const reason = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Reason (required)' });
      actions.push(panel('Reject', [reason], 'Reject request', 'danger', async () => {
        if (!window.confirm('Reject this request? This decision is final.')) return;
        await api('POST', `/api/finance/requests/${id}/reject`, { reason: reason.value }); toast('Request rejected.'); load();
      }));
    }
    const decision = d.decision ? el('div', { class: `card decision ${d.decision.decision.toLowerCase()}` },
      el('h3', {}, `Decision: ${d.decision.decision}`), d.decision.amountEgp ? el('p', {}, 'Amount: ', el('strong', {}, egp(d.decision.amountEgp)), ` (budget ${d.decision.budgetPeriod})`) : null,
      d.decision.reason ? el('p', {}, d.decision.reason) : null, el('p', { class: 'muted small' }, date(d.decision.decidedAt))) : null;
    PF.mount(clear(app), 
      el('div', { class: 'page-head' }, el('div', {}, el('a', { href: 'finance.html', class: 'small' }, '← Pending approvals'), el('h1', {}, r.title)), badge(r.status)),
      decision,
      el('div', { class: 'grid four stats' },
        el('div', { class: 'stat' }, el('span', {}, 'Department'), el('strong', {}, r.departmentName)),
        el('div', { class: 'stat' }, el('span', {}, 'Employee'), el('strong', {}, r.requesterName)),
        el('div', { class: 'stat' }, el('span', {}, 'Requested'), el('strong', {}, egp(r.totalAmountEgp))),
        el('div', { class: 'stat' }, el('span', {}, 'Final priority'), prio(r.finalPriority))),
      el('div', { class: `card ${d.budgetFit === 'OVER' && r.status === 'PENDING_FINANCE' ? 'attention' : ''}` },
        el('h3', {}, `${r.departmentName} budget`), budgetBar(d.budget, r.status === 'PENDING_FINANCE' ? r.totalAmountEgp : 0),
        d.budgetFit === 'OVER' && r.status === 'PENDING_FINANCE' ? el('p', { class: 'warn-text' }, 'Over the remaining budget: approve a reduced amount (at most the remaining budget) or reject.') : null),
      r.managerNote ? el('div', { class: 'card' }, el('h3', {}, 'Manager note'), el('p', {}, r.managerNote)) : null,
      ...actions,
      el('div', { class: 'card' }, el('h3', {}, 'Description'), el('p', { class: 'pre' }, r.description)),
      el('div', { class: 'card' }, el('h3', {}, 'Quotes'), quotesTable(id, d.quotes)),
      el('div', { class: 'card' }, el('h3', {}, 'Activity'), timeline(d.history, d.messages)),
      el('div', { class: 'card' }, el('h3', {}, 'Audit log (append-only)'), trail.length
        ? el('table', { class: 'table' }, el('thead', {}, el('tr', {}, ...['Time', 'Action', 'Amount', 'Budget before → after'].map((h) => el('th', {}, h)))),
          el('tbody', {}, ...trail.map((t) => el('tr', {}, el('td', {}, date(t.ts.split('#')[0])), el('td', {}, t.action), el('td', {}, t.amount ? egp(t.amount) : '—'),
            el('td', {}, t.budgetBefore !== undefined ? `${egp(t.budgetBefore)} → ${egp(t.budgetAfter)}` : '—')))))
        : el('p', { class: 'muted' }, 'No finance actions yet.')));
  }
  load();
}());
