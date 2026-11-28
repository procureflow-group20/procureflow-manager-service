// Employee: list and search own requests (Purchase Request Service — Youssef Ghazy).
(function () {
  const { el, $, api, clear, egp, date, badge, prio, showError, guard, STATUS_LABEL } = PF;
  guard('EMPLOYEE');
  const status = el('select', {}, el('option', { value: '' }, 'All statuses'), ...Object.entries(STATUS_LABEL).map(([v, l]) => el('option', { value: v }, l)));
  const q = el('input', { type: 'search', placeholder: 'Search by title…', maxlength: 60 });
  const body = el('div');
  const attention = el('div');
  async function load() {
    const params = new URLSearchParams();
    if (status.value) params.set('status', status.value);
    if (q.value.trim()) params.set('q', q.value.trim());
    try {
      const r = await api('GET', `/api/requests?${params}`);
      const waiting = r.items.filter((i) => i.status === 'NEEDS_INFO' && i.infoPendingEmployee);
      PF.mount(clear(attention), waiting.length ? el('div', { class: 'alert info' }, `${waiting.length} request(s) need your answer.`) : '');
      if (!r.items.length) { clear(body).append(el('div', { class: 'empty' }, 'No requests yet. ', el('a', { href: 'new-request.html' }, 'Create your first request'))); return; }
      clear(body).append(el('table', { class: 'table clickable' },
        el('thead', {}, el('tr', {}, ...['Title', 'Vendor', 'Total', 'Priority', 'Status', 'Created'].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...r.items.map((i) => el('tr', { onclick: () => { location.href = `request.html?id=${i.id}`; } },
          el('td', {}, el('strong', {}, i.title)), el('td', {}, i.vendorName || '—'),
          el('td', {}, egp(i.totalAmountEgp), i.approvedAmountEgp && i.approvedAmountEgp !== i.totalAmountEgp ? el('div', { class: 'small muted' }, `approved ${egp(i.approvedAmountEgp)}`) : null),
          el('td', {}, prio(i.finalPriority || i.suggestedPriority)), el('td', {}, badge(i.status)), el('td', { class: 'muted' }, date(i.createdAt)))))));
    } catch (e) { showError(e, body); }
  }
  status.addEventListener('change', load);
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
  PF.mount($('#app'), 
    el('div', { class: 'page-head' }, el('h1', {}, 'My purchase requests'), el('a', { class: 'button primary', href: 'new-request.html' }, '+ New request')),
    attention, el('div', { class: 'filters' }, q, status), body);
  load();
}());
