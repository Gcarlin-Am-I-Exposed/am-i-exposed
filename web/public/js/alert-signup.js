// Breach-alert signup handler, served as a static module from /js/ so the site
// CSP (script-src 'self') allows it. Inline would be CSP-blocked and the form
// would fall back to a native GET submit (leaking the email into the URL and
// never reaching /api/monitor).
(function () {
  var el = document.getElementById('alertI18n');
  if (!el) return;
  var I = JSON.parse(el.textContent);
  var RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  document.querySelectorAll('[data-alert-signup]').forEach(function (form) {
    var emailEl = form.querySelector('.alert-email');
    var checkEl = form.querySelector('.alert-check');
    var statusEl = form.querySelector('.alert-status');
    var btn = form.querySelector('.alert-btn');
    var lang = form.getAttribute('data-lang') === 'es' ? 'es' : 'en';
    var slug = form.getAttribute('data-slug') || '';
    var t = I[lang];
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      statusEl.classList.remove('err', 'ok');
      var email = (emailEl.value || '').trim();
      if (!RE.test(email)) { statusEl.textContent = t.invalid; statusEl.classList.add('err'); emailEl.focus(); return; }
      if (!checkEl.checked) { statusEl.textContent = t.consent; statusEl.classList.add('err'); return; }
      btn.disabled = true;
      statusEl.textContent = t.loading;
      fetch('/api/monitor?op=signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, lang: lang, consent: true, slug: slug }),
      }).then(function (r) {
        if (r.ok) { form.reset(); statusEl.textContent = t.ok; statusEl.classList.add('ok'); return; }
        btn.disabled = false;
        statusEl.textContent = r.status === 429 ? t.rate : t.fail;
        statusEl.classList.add('err');
      }).catch(function () {
        btn.disabled = false;
        statusEl.textContent = t.fail;
        statusEl.classList.add('err');
      });
    });
  });
})();
