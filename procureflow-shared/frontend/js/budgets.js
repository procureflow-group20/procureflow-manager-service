// Finance: monthly department budgets and departments (Finance service — Ziyad Abdalla).
(function () {
  const { el, $, api, clear, egp, showError, busy, guard, toast } = PF;
  guard('FINANCE');
  const now = new Date();
  const period = el('input', { type: 'month', value: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` });
  const list = el('div');
  const msg = el('div');

  async function load() {
    try {
      const r = await api('GET', `/api/finance/budgets?period=${period.value}`);
      clear(list).append(el('table', { class: 'table' },
        el('thead', {}, el('tr', {}, ...['Department', 'Monthly allocation', `Allocated ${r.period}`, 'Spent', 'Remaining', ''].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...r.budgets.map((b) => {
          const input = el('input', { type: 'number', min: 0, step: 0.01, value: b.monthlyAllocation, class: 'narrow' });
          const save = el('button', { class: 'small-btn' }, 'Save');
          save.addEventListener('click', () => busy(save, async () => {
            try { await api('PUT', `/api/finance/budgets/${b.departmentId}`, { monthlyAllocation: Number(input.value) }); toast(`${b.departmentName}: allocation updated.`); load(); } catch (e) { showError(e, msg); }
          }));
          return el('tr', {}, el('td', {}, el('strong', {}, b.departmentName)), el('td', {}, input),
            el('td', {}, b.allocated === null ? el('span', { class: 'muted' }, 'not opened') : egp(b.allocated)),
            el('td', {}, egp(b.spent)), el('td', {}, egp(b.remaining)), el('td', {}, save));
        }))));
    } catch (e) { showError(e, list); }
  }

  const name = el('input', { placeholder: 'Department name', maxlength: 80 });
  const cc = el('input', { placeholder: 'Cost center (e.g. HR-500)', maxlength: 20 });
  const alloc = el('input', { type: 'number', min: 0, step: 0.01, placeholder: 'Monthly allocation (EGP)' });
  const add = el('button', { class: 'primary' }, 'Add department');
  add.addEventListener('click', () => busy(add, async () => {
    try {
      await api('POST', '/api/finance/departments', { name: name.value, costCenter: cc.value.toUpperCase(), monthlyAllocation: Number(alloc.value) });
      name.value = ''; cc.value = ''; alloc.value = ''; toast('Department added and its budget for this month opened.'); load();
    } catch (e) { showError(e, msg); }
  }));
  period.addEventListener('change', load);
  PF.mount($('#app'), el('div', { class: 'page-head' }, el('h1', {}, 'Department budgets')),
    el('p', { class: 'muted' }, 'Each department gets its monthly allocation on the 1st of every month (automatic rollover). Unspent budget does not carry over. The allocation can never be set below what is already spent this month.'),
    msg, el('div', { class: 'filters' }, el('label', { class: 'inline' }, 'Month ', period)), list,
    el('div', { class: 'card' }, el('h3', {}, 'New department'), el('div', { class: 'grid three' }, name, cc, alloc), el('div', { class: 'actions' }, add)));
  load();
}());
