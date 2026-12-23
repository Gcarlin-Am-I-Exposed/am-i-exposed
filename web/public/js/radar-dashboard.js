// Radar dashboard (public). Served from /js/ so the site CSP (script-src 'self')
// allows it; an inline <script> would be blocked. Reads the active language from
// #rd-root[data-lang], fetches the trimmed radar dataset from /radar-data.json
// (same-origin, allowed by connect-src 'self'), and renders KPIs, a per-day
// chart, top-10 rankings and a filterable table. All numbers come from the data;
// nothing is invented.
(function () {
  'use strict';
  var root = document.getElementById('rd-root');
  if (!root) return;
  var lang = root.getAttribute('data-lang') === 'es' ? 'es' : 'en';

  // Trimmed row layout (see loadAllRadar in src/lib/dailyhack.ts).
  var V = 0, G = 1, SEC = 2, C = 3, ST = 4, TY = 5, DAY = 6, URL = 7;

  var CN_ES = { US: 'Estados Unidos', GB: 'Reino Unido', CA: 'Canadá', FR: 'Francia', DE: 'Alemania', ES: 'España', IT: 'Italia', BR: 'Brasil', AU: 'Australia', NL: 'Países Bajos', IN: 'India', JP: 'Japón', MX: 'México', AR: 'Argentina', CO: 'Colombia', CL: 'Chile', PE: 'Perú', RU: 'Rusia', CN: 'China', SE: 'Suecia', CH: 'Suiza', BE: 'Bélgica', AT: 'Austria', PL: 'Polonia', PT: 'Portugal', IE: 'Irlanda', NO: 'Noruega', DK: 'Dinamarca', FI: 'Finlandia', NZ: 'Nueva Zelanda', ZA: 'Sudáfrica', AE: 'Emiratos Árabes Unidos', SA: 'Arabia Saudita', SG: 'Singapur', TH: 'Tailandia', MY: 'Malasia', ID: 'Indonesia', TR: 'Turquía', IL: 'Israel', TW: 'Taiwán', KR: 'Corea del Sur', HK: 'Hong Kong', PH: 'Filipinas', VN: 'Vietnam', GR: 'Grecia', CZ: 'Chequia', RO: 'Rumania', HU: 'Hungría', EG: 'Egipto', NG: 'Nigeria', BD: 'Bangladés', BG: 'Bulgaria', BO: 'Bolivia', CR: 'Costa Rica', DO: 'República Dominicana', EC: 'Ecuador', GA: 'Gabón', JM: 'Jamaica', KE: 'Kenia', KW: 'Kuwait', MA: 'Marruecos', PA: 'Panamá', PK: 'Pakistán', PR: 'Puerto Rico', PY: 'Paraguay', QA: 'Catar', SK: 'Eslovaquia', SV: 'El Salvador', TT: 'Trinidad y Tobago', UA: 'Ucrania', UY: 'Uruguay', VE: 'Venezuela' };
  var CN_EN = { US: 'United States', GB: 'United Kingdom', CA: 'Canada', FR: 'France', DE: 'Germany', ES: 'Spain', IT: 'Italy', BR: 'Brazil', AU: 'Australia', NL: 'Netherlands', IN: 'India', JP: 'Japan', MX: 'Mexico', AR: 'Argentina', CO: 'Colombia', CL: 'Chile', PE: 'Peru', RU: 'Russia', CN: 'China', SE: 'Sweden', CH: 'Switzerland', BE: 'Belgium', AT: 'Austria', PL: 'Poland', PT: 'Portugal', IE: 'Ireland', NO: 'Norway', DK: 'Denmark', FI: 'Finland', NZ: 'New Zealand', ZA: 'South Africa', AE: 'United Arab Emirates', SA: 'Saudi Arabia', SG: 'Singapore', TH: 'Thailand', MY: 'Malaysia', ID: 'Indonesia', TR: 'Turkey', IL: 'Israel', TW: 'Taiwan', KR: 'South Korea', HK: 'Hong Kong', PH: 'Philippines', VN: 'Vietnam', GR: 'Greece', CZ: 'Czechia', RO: 'Romania', HU: 'Hungary', EG: 'Egypt', NG: 'Nigeria', BD: 'Bangladesh', BG: 'Bulgaria', BO: 'Bolivia', CR: 'Costa Rica', DO: 'Dominican Republic', EC: 'Ecuador', GA: 'Gabon', JM: 'Jamaica', KE: 'Kenya', KW: 'Kuwait', MA: 'Morocco', PA: 'Panama', PK: 'Pakistan', PR: 'Puerto Rico', PY: 'Paraguay', QA: 'Qatar', SK: 'Slovakia', SV: 'El Salvador', TT: 'Trinidad and Tobago', UA: 'Ukraine', UY: 'Uruguay', VE: 'Venezuela' };

  // Sector labels per language (raw feed value -> shown label). The option
  // value stays the raw string, so filtering is unaffected; only display changes.
  var SEC_ES = { salud: 'Salud', manufactura: 'Manufactura', servicios: 'Servicios', otros: 'Otros', retail: 'Retail', tecnologia: 'Tecnología', finanzas: 'Finanzas', construccion: 'Construcción', transporte: 'Transporte', educacion: 'Educación', gobierno: 'Gobierno', hoteleria: 'Hotelería', energia: 'Energía', medios: 'Medios', telecom: 'Telecomunicaciones', agro: 'Agro', mineria: 'Minería' };
  var SEC_EN = { salud: 'Healthcare', manufactura: 'Manufacturing', servicios: 'Services', otros: 'Other', retail: 'Retail', tecnologia: 'Technology', finanzas: 'Finance', construccion: 'Construction', transporte: 'Transportation', educacion: 'Education', gobierno: 'Government', hoteleria: 'Hospitality', energia: 'Energy', medios: 'Media', telecom: 'Telecom', agro: 'Agriculture', mineria: 'Mining' };

  var STR = {
    es: {
      count: function (n, m) { return fmt(n) + ' de ' + fmt(m) + ' casos'; },
      per: { 7: 'los últimos 7 días', 30: 'los últimos 30 días', 0: 'todo el periodo' },
      takeHead: function (n, per, us) { return '<b>' + fmt(n) + '</b> víctimas publicadas en ' + per + '; <b>' + fmt(us) + '</b> en Estados Unidos.'; },
      takeGroup: function (g, k) { return ' El grupo más activo fue <b>' + esc(g) + '</b> con <b>' + fmt(k) + '</b>.'; },
      noBars: 'Sin datos en este periodo.',
      more: function (n) { return 'Mostrar más (' + fmt(n) + ' restantes)'; },
      verified: 'Verificado', claimed: 'Reclamado',
      tipVictims: 'Víctimas', tipUS: 'En EE.UU.', tipUSd: 'EE.UU.', tipRest: 'Resto',
      source: 'RansomLook', dash: '—',
    },
    en: {
      count: function (n, m) { return fmt(n) + ' of ' + fmt(m) + ' cases'; },
      per: { 7: 'the last 7 days', 30: 'the last 30 days', 0: 'all time' },
      takeHead: function (n, per, us) { return '<b>' + fmt(n) + '</b> victims published in ' + per + '; <b>' + fmt(us) + '</b> in the United States.'; },
      takeGroup: function (g, k) { return ' The most active group was <b>' + esc(g) + '</b> with <b>' + fmt(k) + '</b>.'; },
      noBars: 'No data in this period.',
      more: function (n) { return 'Show more (' + fmt(n) + ' left)'; },
      verified: 'Verified', claimed: 'Claimed',
      tipVictims: 'Victims', tipUS: 'In the U.S.', tipUSd: 'U.S.', tipRest: 'Rest',
      source: 'RansomLook', dash: '—',
    },
  };
  var S = STR[lang];
  var CN = lang === 'es' ? CN_ES : CN_EN;
  var SL = lang === 'es' ? SEC_ES : SEC_EN;

  function cn(c) { return c ? (CN[c] || c) : ''; }
  function sl(s) { return s ? (SL[s] || tc(s)) : ''; }
  function tc(s) { return !s ? '' : s.replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function realGroup(g) { return g && !/^[-\u2013\u2014]+$/.test(g) ? g : ''; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function fmt(n) { return Number(n).toLocaleString(lang === 'es' ? 'es' : 'en'); }

  var ALL = [];
  var maxDay = '';
  var F = { search: '', country: '', sector: '', group: '', status: '', type: '', period: 30 };
  var shown = 120;

  var elTake = document.getElementById('rd-take');
  var segPer = document.getElementById('rd-seg-per');
  var elCount = document.getElementById('rd-count');
  var tip = document.getElementById('rd-tip');

  // Compact columnar payload { d: sorted dates, r: packed rows }. Unpack each
  // row back into the [victim, group, sector, country, status, type, day, url]
  // shape the rest of this file expects: status/type are 0/1, day is an index
  // into d, and url 0 means "the row's own RansomLook group page".
  var RL_BASE = 'https://www.ransomlook.io/group/';
  fetch('/radar-data.json', { credentials: 'omit' })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var days = (data && data.d) || [];
      var packed = (data && data.r) || [];
      ALL = packed.map(function (row) {
        var g = row[G], u = row[URL];
        return [
          row[V], g, row[SEC], row[C],
          row[ST] ? 'verificado' : 'reclamado',
          row[TY] ? 'filtracion' : 'ransomware',
          days[row[DAY]] || '',
          u === 0 ? RL_BASE + encodeURIComponent(g) : u,
        ];
      });
      maxDay = ALL.reduce(function (m, r) { return r[DAY] > m ? r[DAY] : m; }, '');
      buildOptions();
      wire();
      render();
    })
    .catch(function () {
      if (elCount) elCount.textContent = '';
    });

  function freq(idx) {
    var m = {};
    for (var i = 0; i < ALL.length; i++) {
      var v = ALL[i][idx];
      if (idx === G) v = realGroup(v);
      if (!v) continue;
      m[v] = (m[v] || 0) + 1;
    }
    return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; });
  }

  function buildOptions() {
    var sectorSel = document.getElementById('rd-f-sector');
    var sectors = freq(SEC).sort(function (a, b) { return sl(a).localeCompare(sl(b), lang); });
    for (var i = 0; i < sectors.length; i++) {
      var o = document.createElement('option');
      o.value = sectors[i]; o.textContent = sl(sectors[i]);
      sectorSel.appendChild(o);
    }
    var byName = function (a, b) { return a.localeCompare(b, lang); };
    var lc = document.getElementById('rd-l-country');
    var countries = freq(C).map(cn).sort(byName);
    for (var j = 0; j < countries.length; j++) {
      var oc = document.createElement('option'); oc.value = countries[j]; lc.appendChild(oc);
    }
    var lg = document.getElementById('rd-l-group');
    var groups = freq(G).map(tc).sort(byName);
    for (var k = 0; k < groups.length; k++) {
      var og = document.createElement('option'); og.value = groups[k]; lg.appendChild(og);
    }
  }

  function wire() {
    var ids = { search: 'rd-f-search', country: 'rd-f-country', sector: 'rd-f-sector', group: 'rd-f-group', status: 'rd-f-status', type: 'rd-f-type' };
    Object.keys(ids).forEach(function (key) {
      var el = document.getElementById(ids[key]);
      if (el) el.addEventListener('input', function (e) { F[key] = e.target.value.trim(); shown = 120; render(); });
    });
    var reset = document.getElementById('rd-f-reset');
    if (reset) reset.addEventListener('click', function () {
      F.search = F.country = F.sector = F.group = F.status = F.type = '';
      F.period = 30;
      Object.keys(ids).forEach(function (key) { var el = document.getElementById(ids[key]); if (el) el.value = ''; });
      shown = 120; render();
    });
    if (segPer) segPer.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      F.period = +b.getAttribute('data-p'); shown = 120; render();
    });
    var more = document.getElementById('rd-more');
    if (more) more.addEventListener('click', function () { shown += 120; render(); });
  }

  function cutoff() {
    if (!F.period) return '';
    var d = new Date(maxDay + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - F.period + 1);
    return d.toISOString().slice(0, 10);
  }

  function filtered() {
    var q = F.search.toLowerCase(), co = F.country.toLowerCase(), gr = F.group.toLowerCase(), cut = cutoff();
    var out = [];
    for (var i = 0; i < ALL.length; i++) {
      var r = ALL[i];
      if (cut && r[DAY] < cut) continue;
      if (q) {
        var hay = (r[V] + ' ' + cn(r[C]) + ' ' + r[C] + ' ' + realGroup(r[G]) + ' ' + r[SEC]).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      if (co && cn(r[C]).toLowerCase() !== co && r[C].toLowerCase() !== co) continue;
      if (F.sector && r[SEC] !== F.sector) continue;
      if (gr) { var g = realGroup(r[G]); if (tc(g).toLowerCase() !== gr && g.toLowerCase() !== gr) continue; }
      if (F.status && r[ST] !== F.status) continue;
      if (F.type && r[TY] !== F.type) continue;
      out.push(r);
    }
    return out;
  }

  function isVer(r) { return /^verif|^confirm/.test(r[ST]); }

  function topList(rows, idx) {
    var m = {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var v = idx === G ? realGroup(r[G]) : r[idx];
      if (!v) continue;
      if (!m[v]) m[v] = { key: v, n: 0, us: 0 };
      m[v].n++; if (r[C] === 'US') m[v].us++;
    }
    var arr = Object.keys(m).map(function (k) { return m[k]; });
    arr.sort(function (a, b) { return b.n - a.n || String(a.key).localeCompare(String(b.key)); });
    return arr;
  }

  function render() {
    if (segPer) {
      var bs = segPer.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', String(+bs[i].getAttribute('data-p') === F.period));
    }
    var rows = filtered();
    var us = 0, ver = 0, gov = 0, gset = {};
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      if (r[C] === 'US') us++;
      if (isVer(r)) ver++;
      if (/gobierno|defensa|gov/i.test(r[SEC])) gov++;
      var g = realGroup(r[G]); if (g) gset[g] = 1;
    }
    var groups = Object.keys(gset).length;
    setText('rd-count', S.count(rows.length, ALL.length));
    setText('rd-k-total', fmt(rows.length));
    setText('rd-k-us', fmt(us));
    setText('rd-k-verif', fmt(ver));
    setText('rd-k-gov', fmt(gov));
    setText('rd-k-groups', fmt(groups));

    var grp = topList(rows, G)[0];
    var per = S.per[F.period];
    var html = S.takeHead(rows.length, per, us);
    if (grp) html += S.takeGroup(tc(grp.key), grp.n);
    if (elTake) elTake.innerHTML = html;

    drawDaily(rows);
    drawBars('rd-r-sector', topList(rows, SEC), function (k) { return sl(k); }, false);
    drawBars('rd-r-country', topList(rows, C), function (k) { return cn(k) || k; }, true);
    drawGroupBars('rd-r-group', topList(rows, G));

    var sorted = rows.slice().sort(function (a, b) { return b[DAY] < a[DAY] ? -1 : b[DAY] > a[DAY] ? 1 : 0; });
    var tb = document.getElementById('rd-tbody');
    var out = [];
    for (var k = 0; k < Math.min(shown, sorted.length); k++) {
      var row = sorted[k];
      var vr = isVer(row), gp = realGroup(row[G]);
      var src = row[URL] ? '<a href="' + esc(row[URL]) + '" rel="nofollow noopener" target="_blank">' + S.source + '</a>' : '<span class="rd-muted">' + S.dash + '</span>';
      out.push('<tr><td class="rd-thide rd-muted rd-num">' + esc(row[DAY]) + '</td>' +
        '<td class="rd-vic">' + esc(row[V]) + '</td>' +
        '<td class="rd-thide">' + (esc(cn(row[C])) || S.dash) + '</td>' +
        '<td class="rd-thide">' + (esc(sl(row[SEC])) || S.dash) + '</td>' +
        '<td>' + (gp ? esc(tc(gp)) : '<span class="rd-muted">' + S.dash + '</span>') + '</td>' +
        '<td><span class="rd-chip ' + (vr ? 'ok' : 'chk') + '">' + (vr ? S.verified : S.claimed) + '</span></td>' +
        '<td>' + src + '</td></tr>');
    }
    if (tb) tb.innerHTML = out.join('');
    toggle('rd-empty', rows.length === 0);
    var more = document.getElementById('rd-more');
    if (more) { var hide = rows.length <= shown; more.hidden = hide; if (!hide) more.textContent = S.more(rows.length - shown); }
  }

  function setText(id, t) { var el = document.getElementById(id); if (el) el.textContent = t; }
  function toggle(id, on) { var el = document.getElementById(id); if (el) el.hidden = !on; }

  function showTip(ev, html) {
    if (!tip) return;
    tip.innerHTML = html; tip.style.display = 'block';
    var x = ev.clientX + 12, y = ev.clientY + 12, w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > window.innerWidth) x = ev.clientX - w - 12;
    if (y + h > window.innerHeight) y = ev.clientY - h - 12;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }

  function drawBars(id, list, label, countryUS) {
    var box = document.getElementById(id); if (!box) return;
    var top = list.slice(0, 10);
    if (!top.length) { box.innerHTML = '<span class="rd-muted rd-small">' + S.noBars + '</span>'; return; }
    var max = top[0].n;
    var html = '';
    for (var i = 0; i < top.length; i++) {
      var o = top[i], hi = countryUS && o.key === 'US';
      var w = Math.max(2, Math.round(o.n / max * 100));
      var lbl = label(o.key);
      html += '<div class="rd-hbar' + (hi ? ' rd-hi' : '') + '" data-n="' + o.n + '" data-l="' + esc(lbl) + '">' +
        '<span class="rd-lab" title="' + esc(lbl) + '">' + esc(lbl) + '</span>' +
        '<span class="rd-track"><span class="rd-fill" style="width:' + w + '%' + (hi ? ';background:var(--gold-deep)' : '') + '"></span></span>' +
        '<span class="rd-v">' + fmt(o.n) + '</span></div>';
    }
    box.innerHTML = html;
    var bars = box.querySelectorAll('.rd-hbar');
    for (var j = 0; j < bars.length; j++) attachBarTip(bars[j]);
  }

  function attachBarTip(el) {
    el.addEventListener('mousemove', function (ev) { showTip(ev, '<b>' + esc(el.getAttribute('data-l')) + '</b><br>' + S.tipVictims + ': ' + fmt(+el.getAttribute('data-n'))); });
    el.addEventListener('mouseleave', hideTip);
  }

  function drawGroupBars(id, list) {
    var box = document.getElementById(id); if (!box) return;
    var top = list.slice(0, 10);
    if (!top.length) { box.innerHTML = '<span class="rd-muted rd-small">' + S.noBars + '</span>'; return; }
    var max = top[0].n;
    var html = '';
    for (var i = 0; i < top.length; i++) {
      var o = top[i];
      var w = Math.max(2, Math.round(o.n / max * 100)), wo = Math.round(o.us / max * 100);
      html += '<div class="rd-hbar" data-k="' + i + '">' +
        '<span class="rd-lab" title="' + esc(tc(o.key)) + '">' + esc(tc(o.key)) + '</span>' +
        '<span class="rd-track"><span class="rd-fill rd-alt" style="width:' + w + '%"></span><span class="rd-fill rd-ov" style="width:' + wo + '%"></span></span>' +
        '<span class="rd-v">' + fmt(o.n) + '</span></div>';
    }
    box.innerHTML = html;
    var bars = box.querySelectorAll('.rd-hbar');
    for (var j = 0; j < bars.length; j++) (function (el, o) {
      el.addEventListener('mousemove', function (ev) {
        showTip(ev, '<b>' + esc(tc(o.key)) + '</b><br>' + S.tipVictims + ': ' + fmt(o.n) + '<br><span class="rd-sw" style="background:var(--gold-deep)"></span>' + S.tipUS + ': ' + fmt(o.us));
      });
      el.addEventListener('mouseleave', hideTip);
    })(bars[j], top[j]);
  }

  function niceTicks(max, n) {
    var step = Math.ceil(max / n / 10) * 10 || 1, out = [];
    for (var v = step; v <= max; v += step) out.push(v);
    return out;
  }

  function drawDaily(rows) {
    var svg = document.getElementById('rd-daily'); if (!svg) return;
    var m = {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]; if (!r[DAY]) continue;
      if (!m[r[DAY]]) m[r[DAY]] = { day: r[DAY], us: 0, rest: 0 };
      if (r[C] === 'US') m[r[DAY]].us++; else m[r[DAY]].rest++;
    }
    var data = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.day < b.day ? -1 : 1; });
    if (!data.length) { svg.innerHTML = ''; setText('rd-dx0', ''); setText('rd-dx1', ''); return; }
    var W = 900, H = 230, mt = 8, mb = 22, ml = 34, mr = 6;
    var ymax = 1;
    for (var a = 0; a < data.length; a++) ymax = Math.max(ymax, data[a].us + data[a].rest);
    var yh = H - mt - mb;
    function y(v) { return mt + yh - (v / ymax * yh); }
    var bw = (W - ml - mr) / data.length, bar = Math.min(26, bw * 0.7);
    var s = '';
    var ticks = niceTicks(ymax, 4);
    for (var t = 0; t < ticks.length; t++) {
      var ty = y(ticks[t]).toFixed(1);
      s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + ty + '" y2="' + ty + '" stroke="var(--rd-grid)"/>';
      s += '<text x="' + (ml - 6) + '" y="' + (y(ticks[t]) + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="var(--muted)" font-family="var(--font-num,monospace)">' + ticks[t] + '</text>';
    }
    for (var d = 0; d < data.length; d++) {
      var x = ml + d * bw + (bw - bar) / 2;
      var htot = (data[d].us + data[d].rest) / ymax * yh, hus = data[d].us / ymax * yh;
      s += '<rect x="' + x.toFixed(1) + '" y="' + (mt + yh - htot).toFixed(1) + '" width="' + bar.toFixed(1) + '" height="' + htot.toFixed(1) + '" rx="3" fill="var(--rd-bar-muted)"/>';
      if (data[d].us) s += '<rect x="' + x.toFixed(1) + '" y="' + (mt + yh - hus).toFixed(1) + '" width="' + bar.toFixed(1) + '" height="' + hus.toFixed(1) + '" rx="3" fill="var(--coin)"/>';
    }
    svg.innerHTML = s;
    svg.onmousemove = function (ev) {
      var rect = svg.getBoundingClientRect();
      var px = (ev.clientX - rect.left) / rect.width * W;
      var idx = Math.floor((px - ml) / bw);
      if (idx < 0 || idx >= data.length) { hideTip(); return; }
      var dd = data[idx];
      showTip(ev, '<b>' + dd.day + '</b><br><span class="rd-sw" style="background:var(--coin)"></span>' + S.tipUSd + ': ' + fmt(dd.us) + '<br><span class="rd-sw" style="background:var(--rd-bar-muted)"></span>' + S.tipRest + ': ' + fmt(dd.rest));
    };
    svg.onmouseleave = hideTip;
    setText('rd-dx0', data[0].day);
    setText('rd-dx1', data[data.length - 1].day);
  }
})();
