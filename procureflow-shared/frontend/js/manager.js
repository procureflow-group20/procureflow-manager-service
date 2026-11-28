// Manager: department queue and counters (Manager Review Service — Ziad Harfoush).
(function () {
  const { el, $, api, clear, egp, date, badge, prio, showError, guard, STATUS_LABEL } = PF;
  const user = guard('MANAGER');
  const stats = el('div', { class: 'grid four stats' });
  const budget = el('div', { class: 'card' });
  const status = el('select', {},
    el('option', { value: 'PENDING_MANAGER' }, 'Needs my action'), el('option', { value: 'ALL' }, 'All requests'),
    ...Object.entries(STATUS_LABEL).map(([v, l]) => el('option', { value: v }, l)));
  const onlyOverdue = el('input', { type: 'checkbox' });
  const list = el('div');

  async function loadSummary() {
    try {
      const [s, b] = await Promise.all([api('GET', '/api/manager/summary'), api('GET', `/api/finance/budgets/${user.departmentId}/current`)]);
      const count = (st) => Number(st === 'PENDING_MANAGER' ? s.pending : st === 'PENDING_FINANCE' ? s.withFinance : s[st.toLowerCase()] || 0);
      clear(stats).append(
        el('div', { class: 'stat' }, el('span', {}, 'Waiting for me'), el('strong', {}, count('PENDING_MANAGER'))),
        el('div', { class: `stat ${s.overdue ? 'warn' : ''}` }, el('span', {}, `Overdue (> ${(s.slaWorkingDays || 3)} working days)`), el('strong', {}, s.overdue)),
        el('div', { class: `stat ${(s.financeQuestions || 0) ? 'warn' : ''}` }, el('span', {}, 'Questions from finance'), el('strong', {}, (s.financeQuestions || 0))),
        el('div', { class: 'stat' }, el('span', {}, 'With finance'), el('strong', {}, count('PENDING_FINANCE'))));
      clear(budget).append(el('h3', {}, `${b.budget.departmentName} budget this month`), PF.budgetBar(b.budget));
    } catch (e) { showError(e, stats); }
  }

  async function loadList() {
    try {
      const params = new URLSearchParams({ status: status.value });
      if (onlyOverdue.checked) params.set('overdue', 'true');
      const r = await api('GET', `/api/manager/requests?${params}`);
      if (!r.items.length) { clear(list).append(el('div', { class: 'empty' }, 'Nothing is waiting for you.')); return; }
      clear(list).append(el('table', { class: 'table clickable' },
        el('thead', {}, el('tr', {}, ...['Title', 'Employee', 'Vendor', 'Total', 'Suggested', 'Status', 'Waiting'].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...r.items.map((i) => el('tr', { class: i.overdue ? 'overdue' : '', onclick: () => { location.href = `manager-request.html?id=${i.id}`; } },
          el('td', {}, el('strong', {}, i.title), i.infoPendingManager ? el('div', { class: 'tag warn' }, 'finance asked you') : null),
          el('td', {}, i.requesterName), el('td', {}, i.vendorName || '—'), el('td', {}, egp(i.totalAmountEgp)),
          el('td', {}, prio(i.suggestedPriority)), el('td', {}, badge(i.status)),
          el('td', {}, `${i.waitingWorkingDays} working day(s)`, i.overdue ? el('div', { class: 'tag danger' }, 'overdue') : null, el('div', { class: 'muted small' }, date(i.createdAt))))))));
    } catch (e) { showError(e, list); }
  }
  status.addEventListener('change', loadList);
  onlyOverdue.addEventListener('change', loadList);
  PF.mount($('#app'), el('div', { class: 'page-head' }, el('h1', {}, 'Department review queue')), stats, budget,
    el('div', { class: 'filters' }, status, el('label', { class: 'inline' }, onlyOverdue, ' Overdue only')), list);
  loadSummary(); loadList();
}());
