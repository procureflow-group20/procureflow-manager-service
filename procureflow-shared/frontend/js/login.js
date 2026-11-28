// Login page (shared auth-service).
(function () {
  const { el, $, api, session, showError, busy, HOME, param } = PF;
  if (session.token && session.user) { location.href = HOME[session.user.role]; return; }
  const msg = el('div', { id: 'msg' });
  const email = el('input', { type: 'email', id: 'email', required: true, autocomplete: 'username', placeholder: 'name@company.com' });
  const password = el('input', { type: 'password', id: 'password', required: true, autocomplete: 'current-password' });
  const btn = el('button', { type: 'submit', class: 'primary wide' }, 'Log in');
  const form = el('form', { novalidate: true },
    el('label', { for: 'email' }, 'E-mail'), email,
    el('label', { for: 'password' }, 'Password'), password, btn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(btn, async () => {
      try {
        const r = await api('POST', '/api/auth/login', { email: email.value, password: password.value });
        session.save(r.token, r.user);
        location.href = HOME[r.user.role];
      } catch (err) { password.value = ''; showError(err, msg); }
    });
  });
  PF.mount($('#app'), 
    el('div', { class: 'brand big' }, el('span', { class: 'logo' }, 'PF'), 'ProcureFlow'),
    el('p', { class: 'muted' }, 'Purchase requests, approvals and department budgets in one place.'),
    param('expired') ? el('div', { class: 'alert info' }, 'Your session ended. Please log in again.') : null,
    msg, form,
    el('p', { class: 'small center' }, 'New employee? ', el('a', { href: 'register.html' }, 'Create an account')));
}());
