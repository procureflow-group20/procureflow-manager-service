// Employee self-registration (shared auth-service). Managers and finance officers are created by the admin seed.
(function () {
  const { el, $, api, showError, busy, toast } = PF;
  const msg = el('div');
  const name = el('input', { id: 'name', required: true, maxlength: 100 });
  const email = el('input', { id: 'email', type: 'email', required: true });
  const password = el('input', { id: 'password', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' });
  const dept = el('select', { id: 'dept', required: true }, el('option', { value: '' }, 'Loading departments…'));
  const btn = el('button', { type: 'submit', class: 'primary wide' }, 'Create account');
  const form = el('form', {},
    el('label', { for: 'name' }, 'Full name'), name,
    el('label', { for: 'email' }, 'Work e-mail'), email,
    el('label', { for: 'password' }, 'Password'), password,
    el('div', { class: 'hint' }, 'At least 10 characters with a letter and a digit.'),
    el('label', { for: 'dept' }, 'Department'), dept, btn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(btn, async () => {
      try {
        await api('POST', '/api/auth/register', { name: name.value, email: email.value, password: password.value, departmentId: dept.value });
        toast('Account created. You can log in now.');
        setTimeout(() => { location.href = 'index.html'; }, 900);
      } catch (err) { showError(err, msg); }
    });
  });
  PF.mount($('#app'), el('div', { class: 'brand big' }, el('span', { class: 'logo' }, 'PF'), 'ProcureFlow'),
    el('h1', {}, 'Create an employee account'), msg, form,
    el('p', { class: 'small center' }, el('a', { href: 'index.html' }, 'Back to log in')));
  api('GET', '/api/auth/departments').then((r) => {
    dept.replaceChildren(el('option', { value: '' }, 'Choose your department'), ...r.departments.map((d) => el('option', { value: d.id }, d.name)));
  }).catch((e) => showError(e, msg));
}());
