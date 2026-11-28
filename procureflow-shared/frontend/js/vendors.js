// Finance: vendor list used by the request form (Finance service — Ziyad Abdalla).
(function () {
  const { el, $, api, clear, showError, busy, guard, toast, day } = PF;
  guard('FINANCE');
  const q = el('input', { type: 'search', placeholder: 'Search vendors…', maxlength: 60 });
  const active = el('select', {}, el('option', { value: '' }, 'All'), el('option', { value: 'true' }, 'Active'), el('option', { value: 'false' }, 'Inactive'));
  const list = el('div');
  const msg = el('div');

  async function load() {
    const p = new URLSearchParams();
    if (q.value.trim()) p.set('q', q.value.trim());
    if (active.value) p.set('active', active.value);
    try {
      const r = await api('GET', `/api/vendors?${p}`);
      clear(list).append(el('table', { class: 'table' },
        el('thead', {}, el('tr', {}, ...['Name', 'E-mail', 'Phone', 'Status', 'Since', ''].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...r.vendors.map((v) => {
          const toggle = el('button', { class: v.status === 'ACTIVE' ? 'small-btn danger' : 'small-btn' }, v.status === 'ACTIVE' ? 'Deactivate' : 'Activate');
          toggle.addEventListener('click', () => busy(toggle, async () => {
            try { await api('PATCH', `/api/vendors/${v.id}`, { status: v.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }); toast(`${v.name} updated.`); load(); } catch (e) { showError(e, msg); }
          }));
          return el('tr', {}, el('td', {}, el('strong', {}, v.name)), el('td', {}, v.contactEmail || '—'), el('td', {}, v.phone || '—'),
            el('td', {}, el('span', { class: `tag ${v.status === 'ACTIVE' ? 'ok' : ''}` }, v.status.toLowerCase())), el('td', { class: 'muted' }, day(v.createdAt)), el('td', {}, toggle));
        }))));
    } catch (e) { showError(e, list); }
  }
  const name = el('input', { placeholder: 'Vendor name', maxlength: 120 });
  const email = el('input', { type: 'email', placeholder: 'Contact e-mail' });
  const phone = el('input', { placeholder: 'Phone' });
  const add = el('button', { class: 'primary' }, 'Add vendor');
  add.addEventListener('click', () => busy(add, async () => {
    try {
      await api('POST', '/api/vendors', { name: name.value, ...(email.value && { contactEmail: email.value }), ...(phone.value && { phone: phone.value }) });
      name.value = ''; email.value = ''; phone.value = ''; toast('Vendor added.'); load();
    } catch (e) { showError(e, msg); }
  }));
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
  active.addEventListener('change', load);
  PF.mount($('#app'), el('div', { class: 'page-head' }, el('h1', {}, 'Vendors')),
    el('p', { class: 'muted' }, 'Vendors are never deleted, so old quotes keep their vendor. Deactivated vendors cannot be chosen in new requests.'),
    msg, el('div', { class: 'card' }, el('h3', {}, 'Add vendor'), el('div', { class: 'grid three' }, name, email, phone), el('div', { class: 'actions' }, add)),
    el('div', { class: 'filters' }, q, active), list);
  load();
}());
