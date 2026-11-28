// Employee: create or edit a purchase request with 1-3 quotes (Purchase Request Service — Youssef Ghazy).
(function () {
  const { el, $, api, clear, egp, showError, busy, guard, param, toast } = PF;
  guard('EMPLOYEE');
  const editId = param('id');
  const CURRENCIES = ['EGP', 'USD', 'EUR', 'GBP', 'SAR', 'AED', 'CNY'];
  const MAX_FILE = 5 * 1024 * 1024;
  const rates = { EGP: 1 };
  let vendors = [];

  const msg = el('div');
  const title = el('input', { id: 'title', required: true, minlength: 3, maxlength: 120, placeholder: 'e.g. Laptops for the support team' });
  const description = el('textarea', { id: 'description', required: true, maxlength: 2000, rows: 4, placeholder: 'What is needed and why' });
  const quantity = el('input', { id: 'quantity', type: 'number', min: 1, max: 10000, value: 1, required: true });
  const priority = el('select', { id: 'priority' }, ...['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => el('option', { value: p, selected: p === 'MEDIUM' }, p)));
  const quotesBox = el('div', { class: 'quotes' });
  const total = el('div', { class: 'total' });
  const addBtn = el('button', { type: 'button', class: 'ghost', onclick: () => addRow() }, '+ Add another quote');
  const saveBtn = el('button', { type: 'submit', class: 'primary' }, editId ? 'Save changes' : 'Submit request');
  const rows = [];

  async function rateOf(cur) {
    if (rates[cur] === undefined) {
      try { rates[cur] = (await api('GET', `/api/requests/fx-rate?currency=${cur}`)).rateToEgp; } catch (e) { rates[cur] = null; showError(e); }
    }
    return rates[cur];
  }

  function addRow(q = {}) {
    if (rows.length >= 3) return;
    const row = { id: q.id };
    row.vendor = el('select', { required: true }, el('option', { value: '' }, 'Choose vendor'), ...vendors.map((v) => el('option', { value: v.id, selected: v.id === q.vendorId }, v.name)));
    row.number = el('input', { required: true, maxlength: 60, placeholder: 'Quote number', value: q.quoteNumber || '' });
    row.amount = el('input', { type: 'number', min: 0.01, step: 0.01, required: true, placeholder: 'Amount', value: q.amount || '' });
    row.currency = el('select', {}, ...CURRENCIES.map((c) => el('option', { value: c, selected: c === (q.currency || 'EGP') }, c)));
    row.valid = el('input', { type: 'date', required: true, value: q.validUntil ? String(q.validUntil).slice(0, 10) : '' });
    row.selected = el('input', { type: 'radio', name: 'selected', checked: q.isSelected || rows.length === 0 });
    row.file = el('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg' });
    row.egp = el('span', { class: 'muted small' });
    const remove = el('button', { type: 'button', class: 'link danger', onclick: () => {
      if (rows.length === 1) return;
      rows.splice(rows.indexOf(row), 1); row.node.remove(); refresh();
    } }, 'Remove');
    row.node = el('div', { class: 'quote-row' },
      el('div', { class: 'grid q' },
        el('label', {}, 'Vendor', row.vendor), el('label', {}, 'Quote #', row.number),
        el('label', {}, 'Amount', row.amount), el('label', {}, 'Currency', row.currency),
        el('label', {}, 'Valid until', row.valid)),
      el('div', { class: 'quote-foot' },
        el('label', { class: 'inline' }, row.selected, ' Selected quote (sets the request total)'),
        el('label', { class: 'inline' }, 'Quote file (PDF/PNG/JPG, max 5 MB): ', row.file, q.hasFile ? el('span', { class: 'tag' }, 'file uploaded') : null),
        row.egp, remove));
    [row.amount, row.currency, row.selected].forEach((i) => i.addEventListener('change', refresh));
    row.amount.addEventListener('input', refresh);
    rows.push(row);
    quotesBox.append(row.node);
    refresh();
  }

  async function refresh() {
    addBtn.disabled = rows.length >= 3;
    let selectedEgp = null;
    for (const r of rows) {
      const rate = await rateOf(r.currency.value);
      const amt = Number(r.amount.value);
      const v = rate && amt > 0 ? Math.round(amt * rate * 100) / 100 : null;
      r.egp.textContent = v === null ? '' : (r.currency.value === 'EGP' ? '' : `≈ ${egp(v)} (rate ${rate})`);
      if (r.selected.checked) selectedEgp = v;
    }
    total.textContent = selectedEgp ? `Request total: ${egp(selectedEgp)}` : 'Select a quote to see the total';
  }

  async function uploadFiles(requestId, quoteIds) {
    for (let i = 0; i < rows.length; i += 1) {
      const f = rows[i].file.files[0];
      if (!f || !quoteIds[i]) continue;
      const form = await api('POST', `/api/requests/${requestId}/quotes/${quoteIds[i]}/upload`, { contentType: f.type });
      const data = new FormData();
      Object.entries(form.fields).forEach(([k, v]) => data.append(k, v));
      data.append('file', f);
      const res = await fetch(form.url, { method: 'POST', body: data });
      if (!res.ok) throw new Error(`Upload of ${f.name} was refused by storage (${res.status})`);
    }
  }

  const form = el('form', { class: 'card' },
    el('div', { class: 'grid two' },
      el('label', {}, 'Title', title),
      el('div', { class: 'grid two' }, el('label', {}, 'Quantity', quantity), el('label', {}, 'Suggested priority', priority))),
    el('label', {}, 'Description and justification', description),
    el('h3', {}, 'Vendor quotes'),
    el('p', { class: 'muted small' }, 'Add 1 to 3 quotes. Foreign currencies are converted to EGP with today\'s exchange rate. The manager sets the final priority.'),
    quotesBox, addBtn, total,
    el('div', { class: 'actions' }, el('a', { class: 'button ghost', href: editId ? `request.html?id=${editId}` : 'employee.html' }, 'Cancel'), saveBtn));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    for (const r of rows) {
      const f = r.file.files[0];
      if (f && (f.size > MAX_FILE || !['application/pdf', 'image/png', 'image/jpeg'].includes(f.type))) {
        showError(new Error(`${f.name}: only PDF/PNG/JPG up to 5 MB`), msg); return;
      }
    }
    busy(saveBtn, async () => {
      const body = {
        title: title.value, description: description.value, quantity: Number(quantity.value), suggestedPriority: priority.value,
        quotes: rows.map((r) => ({
          ...(r.id && { id: r.id }), vendorId: r.vendor.value, quoteNumber: r.number.value, amount: Number(r.amount.value),
          currency: r.currency.value, validUntil: r.valid.value, selected: r.selected.checked,
        })),
      };
      try {
        let id = editId; let ids;
        if (editId) {
          await api('PUT', `/api/requests/${editId}`, body);
          const d = await api('GET', `/api/requests/${editId}`);
          ids = rows.map((r) => (d.quotes.find((q) => q.quoteNumber === r.number.value.trim()) || {}).id);
        } else {
          const r = await api('POST', '/api/requests', body);
          id = r.request.id; ids = r.quotes.map((q) => q.id);
        }
        try { await uploadFiles(id, ids); } catch (upErr) { toast(upErr.message, 'err'); }
        location.href = `request.html?id=${id}&saved=1`;
      } catch (err) { showError(err, msg); window.scrollTo(0, 0); }
    });
  });

  PF.mount($('#app'), el('div', { class: 'page-head' }, el('h1', {}, editId ? 'Edit purchase request' : 'New purchase request')), msg, form);

  (async () => {
    try {
      vendors = (await api('GET', '/api/vendors')).vendors;
      if (editId) {
        const d = await api('GET', `/api/requests/${editId}`);
        if (!d.request.editable) { showError(new Error('This request can no longer be edited.'), msg); saveBtn.disabled = true; }
        title.value = d.request.title; description.value = d.request.description;
        quantity.value = d.request.quantity; priority.value = d.request.suggestedPriority;
        clear(quotesBox); d.quotes.forEach((q) => addRow(q));
      } else addRow();
    } catch (e) { showError(e, msg); }
  })();
}());
