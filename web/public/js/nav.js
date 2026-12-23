// Mobile header nav: progressive enhancement. Served from /js so the site CSP
// (script-src 'self') allows it. Adds a hamburger button to each header and
// collapses the nav behind it on small screens. If this script never runs, the
// CSS leaves the nav inline (it just wraps), so the links are never lost.
(function () {
  'use strict';
  var BURGER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>';
  var es = document.documentElement.lang === 'es';

  var heads = document.querySelectorAll('.head');
  for (var i = 0; i < heads.length; i++) {
    (function (head, idx) {
      var wrap = head.querySelector('.wrap');
      var nav = head.querySelector('nav');
      if (!wrap || !nav) return;

      head.classList.add('has-burger');
      if (!nav.id) nav.id = 'sitenav-' + idx;

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-burger';
      btn.setAttribute('aria-label', es ? 'Menú' : 'Menu');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', nav.id);
      btn.innerHTML = BURGER;
      wrap.insertBefore(btn, nav);

      function close() {
        nav.removeAttribute('data-open');
        btn.setAttribute('aria-expanded', 'false');
      }
      function open() {
        nav.setAttribute('data-open', '');
        btn.setAttribute('aria-expanded', 'true');
      }

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (nav.hasAttribute('data-open')) close(); else open();
      });
      // Close after tapping a link, clicking outside, or pressing Escape.
      nav.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
      document.addEventListener('click', function (e) { if (!head.contains(e.target)) close(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    })(heads[i], i);
  }
})();
