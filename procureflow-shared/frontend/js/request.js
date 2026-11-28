// Employee: request details, answer questions, resubmit, edit, cancel (Purchase Request Service — Youssef Ghazy).
(function () {
  const { el, $, api, clear, egp, date, badge, prio, showError, busy, guard, param, toast, timeline, quotesTable } = PF;
  guard('EMPLOYEE');
  const id = param('id');
  const app = $('#app');
  if (param('saved')) toast('Request saved.');

  async function load() {
    let d;
    try { d = await api('GET', `/api/requests/${id}`); } catch (e) { clear(app); showError(e, app); return; }
    const r = d.request;
    const waitingForMe = r.status === 'NEEDS_INFO' && r.infoPendingEmployee;
    const actions = el('div', { class: 'actions' },
      r.editable ? el('a', { class: 'button', href: `new-request.html?id=${id}` }, 'Edit') : null,
      ['PENDING_MANAGER', 'NEEDS_INFO'].includes(r.status) ? el('button', { class: 'danger', onclick: (e) => cancel(e.target) }, 'Cancel request') : null);

    let answerBox = null;
    if (waitingForMe) {
      const text = el('textarea', { rows: 3, maxlength: 1000, placeholder: 'Your answer…' });
      const send = el('button', { class: 'primary' }, 'Send answer');
      const resubmit = el('button', {}, 'Resubmit request');
      const box = el('div');
      send.addEventListener('click', () => busy(send, async () => {
        try { await api('POST', `/api/requests/${id}/messages`, { body: text.value }); text.value = ''; toast('Answer sent. Now resubmit the request.'); load(); } catch (e) { showError(e, box); }
      }));
      resubmit.addEventListener('click', () => busy(resubmit, async () => {
        try { const out = await api('POST', `/api/requests/${id}/resubmit`); toast(`Request sent back (${out.status.replace('_', ' ').toLowerCase()}).`); load(); } catch (e) { showError(e, box); }
      }));
      answerBox = el('div', { class: 'card attention' },
        el('h3', {}, `${r.infoAskedBy === 'FINANCE' ? 'Finance' : 'Your manager'} needs more information`),
        el('p', { class: 'muted small' }, 'Read the question in the activity below, answer it, then resubmit. You can also edit the request or replace a quote before resubmitting.'),
        box, text, el('div', { class: 'actions' }, send, resubmit));
    }

    const decision = d.decision ? el('div', { class: `card decision ${d.decision.decision.toLowerCase()}` },
      el('h3', {}, `Finance decision: ${d.decision.decision}`),
      d.decision.amountEgp ? el('p', {}, 'Approved amount: ', el('strong', {}, egp(d.decision.amountEgp))) : null,
      d.decision.reason ? el('p', {}, d.decision.reason) : null, el('p', { class: 'muted small' }, date(d.decision.decidedAt))) : null;

    PF.mount(clear(app), 
      el('div', { class: 'page-head' }, el('div', {}, el('a', { href: 'employee.html', class: 'small' }, '← My requests'), el('h1', {}, r.title)), badge(r.status)),
      answerBox, decision,
      el('div', { class: 'grid three stats' },
        el('div', { class: 'stat' }, el('span', {}, 'Requested total'), el('strong', {}, egp(r.totalAmountEgp))),
        el('div', { class: 'stat' }, el('span', {}, 'Priority (yours → final)'), el('div', {}, prio(r.suggestedPriority), ' → ', prio(r.finalPriority))),
        el('div', { class: 'stat' }, el('span', {}, 'Quantity'), el('strong', {}, r.quantity))),
      el('div', { class: 'card' }, el('h3', {}, 'Description'), el('p', { class: 'pre' }, r.description),
        r.managerNote ? el('p', { class: 'muted' }, 'Manager note: ', r.managerNote) : null),
      el('div', { class: 'card' }, el('h3', {}, 'Quotes'), quotesTable(id, d.quotes)),
      el('div', { class: 'card' }, el('h3', {}, 'Activity'), timeline(d.history, d.messages)),
      actions);
  }

  async function cancel(btn) {
    if (!window.confirm('Cancel this request? It stays in your history as cancelled.')) return;
    await busy(btn, async () => {
      try { await api('DELETE', `/api/requests/${id}`); toast('Request cancelled.'); load(); } catch (e) { showError(e); }
    });
  }
  load();
}());
