// Contact form -> mailto handler, served as a static module from /js/ so the
// site CSP (script-src 'self') allows it. Inline would be CSP-blocked and the
// button would do nothing (the mailto link above the form still works as a
// plain-link fallback). Language comes from <html lang>.
(function () {
  var f = document.getElementById('contactForm');
  if (!f) return;
  var TO = 'support@am-i-exposed.com';
  var es = (document.documentElement.lang || 'en').slice(0, 2) === 'es';
  var L = es
    ? { name: 'Nombre', email: 'Correo', subject: 'Contacto desde am-i-exposed.com' }
    : { name: 'Name', email: 'Email', subject: 'Contact from am-i-exposed.com' };
  // querySelector, not f.name/f.email: on a <form>, `.name` is the form's own
  // name attribute, not the input named "name".
  var nameEl = f.querySelector('[name="name"]');
  var emailEl = f.querySelector('[name="email"]');
  var msgEl = f.querySelector('[name="message"]');
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = (nameEl && nameEl.value || '').trim();
    var email = (emailEl && emailEl.value || '').trim();
    var msg = (msgEl && msgEl.value || '').trim();
    var body = (name ? L.name + ': ' + name + '\n' : '') + (email ? L.email + ': ' + email + '\n' : '') + '\n' + msg;
    window.location.href = 'mailto:' + TO + '?subject=' + encodeURIComponent(L.subject) + '&body=' + encodeURIComponent(body);
  });
})();
