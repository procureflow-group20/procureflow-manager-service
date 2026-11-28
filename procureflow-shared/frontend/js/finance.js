// Finance: pending-approvals dashboard (Finance Approval & Budget Service — Ziyad Abdalla).
(function () {
  const { el, $, api, clear, egp, date, prio, showError, guard, budgetBar } = PF;
  guard('FINANCE');
  const stats = el('div', { class: 'grid four stats' });
  const budgets = el('div', { class: 'grid two' });
  const dept = el('select', {}, el('option', { value: '' }, 'All departments'));
  const priority = el('select', {}, el('option', { value: '' }, 'All priorities'), ...['URGENT', 'HIGH', 'MEDIUM', 'LOW'].map((p) => el('option', { value: p }, p)));
  const list = el('div');

  async function loadDashboard() {
    try {
      const d = await api('GET', '/api/finance/dashboard');
      const count = (s) => (d.byStatus.find((x) => x.status === s) || { count: 0, totalEgp: 0 });
      clear(stats).append(
        el('div', { class: 'stat' }, el('span', {}, 'Waiting for finance'), el('strong', {}, count('PENDING_FINANCE').count), el('small', {}, egp(count('PENDING_FINANCE').totalEgp))),
        el('div', { class: 'stat' }, el('span', {}, 'Waiting for answers'), el('strong', {}, count('NEEDS_INFO').count)),
        el('div', { class: 'stat' }, el('span', {}, `Approved in ${d.period}`), el('strong', {}, d.approvedThisMonth.count), el('small', {}, egp(d.approvedThisMonth.totalAmount))),
        el('div', { class: 'stat' }, el('span', {}, 'Oldest pending since'), el('strong', { class: 'smaller' }, d.oldestPending ? date(d.oldestPending) : '—')));
      clear(budgets).append(...d.budgets.map((b) => el('div', { class: 'card' },
        el('div', { class: 'row-between' }, el('h3', {}, b.departmentName), b.pendingAmount ? el('span', { class: 'tag' }, `${egp(b.pendingAmount)} pending`) : null),
        budgetBar({ ...b, period: d.period }, b.pendingAmount))));
      if (dept.options.length === 1) dept.append(...d.budgets.map((b) => el('option', { value: b.departmentId }, b.departmentName)));
    } catch (e) { showError(e, stats); }
  }

  async function loadQueue() {
    const p = new URLSearchParams();
    if (dept.value) p.set('department', dept.value);
    if (priority.value) p.set('priority', priority.value);
    try {
      const r = await api('GET', `/api/finance/pending?${p}`);
      if (!r.items.length) { clear(list).append(el('div', { class: 'empty' }, 'No requests are waiting for a finance decision.')); return; }
      clear(list).append(el('table', { class: 'table clickable' },
        el('thead', {}, el('tr', {}, ...['Priority', 'Title', 'Department', 'Employee', 'Amount', 'Budget fit', 'Forwarded'].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...r.items.map((i) => el('tr', { onclick: () => { location.href = `finance-request.html?id=${i.id}`; } },
          el('td', {}, prio(i.finalPriority)), el('td', {}, el('strong', {}, i.title), i.managerNote ? el('div', { class: 'muted small' }, i.managerNote) : null),
          el('td', {}, i.departmentName), el('td', {}, i.requesterName), el('td', {}, egp(i.totalAmountEgp)),
          el('td', {}, el('span', { class: `tag ${i.budgetFit === 'OVER' ? 'danger' : 'ok'}` }, i.budgetFit === 'OVER' ? 'over budget' : 'within budget'),
            el('div', { class: 'muted small' }, `${egp(i.departmentRemaining)} left`)),
          el('td', { class: 'muted' }, date(i.forwardedAt)))))));
    } catch (e) { showError(e, list); }
  }
  dept.addEventListener('change', loadQueue);
  priority.addEventListener('change', loadQueue);
  PF.mount($('#app'), el('div', { class: 'page-head' }, el('h1', {}, 'Pending approvals')), stats,
    el('h2', {}, 'Approval queue'), el('div', { class: 'filters' }, dept, priority), list,
    el('h2', {}, 'Department budgets this month'), budgets);
  loadDashboard(); loadQueue();
}());
