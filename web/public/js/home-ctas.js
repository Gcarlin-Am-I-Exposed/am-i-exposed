// Home interactive handlers, served as a static module from /js/ so the site
// CSP (script-src 'self') allows it. An inline <script> would be blocked by the
// CSP and the buttons would fall back to native form submits.

// The result card in #how is an EXAMPLE. Its two CTAs send the visitor back to
// the hero email bar — the real first step — rather than nowhere.
const email = document.querySelector('#scanForm input[name="email"]');
for (const btn of document.querySelectorAll('[data-scan-jump]')) {
  btn.addEventListener('click', () => {
    if (!email) return;
    email.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Focus after the scroll settles so the keyboard/caret lands correctly.
    window.setTimeout(() => email.focus({ preventScroll: true }), 420);
  });
}

// $5 report: email -> Stripe checkout, straight from the pricing teaser.
const buyS = JSON.parse(document.getElementById('buyI18n')?.textContent || '{}');
for (const form of document.querySelectorAll('form[data-report-buy]')) {
  const lang = form.getAttribute('data-lang') || 'en';
  const input = form.querySelector('input[name="email"]');
  const btn = form.querySelector('button[type="submit"]');
  const err = form.querySelector('.buy-err');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const addr = (input.value || '').trim();
    if (!addr || !input.checkValidity()) { err.textContent = buyS.errEmail; err.hidden = false; return; }
    err.hidden = true;
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = buyS.loading;
    try {
      const r = await fetch('/api/checkout?plan=report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang, email: addr }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data || !data.url) throw new Error((data && data.error) || buyS.payFail);
      window.location.href = data.url;
    } catch (e2) {
      btn.disabled = false; btn.textContent = label;
      err.textContent = (e2 && e2.message) ? e2.message : buyS.payFail; err.hidden = false;
    }
  });
}
