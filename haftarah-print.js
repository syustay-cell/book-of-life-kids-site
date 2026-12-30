/* Book of Life Kids — the Bar Mitzvah weekend sheet (haftarah-print.js)
 *
 * Plan: SHOMER-SHABBAT-READING-PRINT-FULL-PLAN-2026-12-24, Part 2.
 * Serg's spec: a designed print copy — border, header, everything, the age
 * in the corner; press print and it comes out complete, nothing cut off,
 * nothing clipped. Print = the weekend sheet: this Shabbat's date, the
 * Parasha name, his portion — Friday he prints it, and everything he needs
 * is in his hands before the site goes to sleep.
 * Design A (the Classic Scroll), chosen by Serg 2026-12-24.
 *
 * The Haftarah text is fetched from Sefaria at print time (source-exact,
 * never typed from memory) — it is NOT shipped as a public file on this
 * site. The sheet sits behind the same member lock as the scroll: a
 * logged-in account (free is fine) prints; visitors get the login note.
 * Special-Shabbat Haftarah overrides (e.g. Shabbat Shuva, Chanukah) are a
 * named refinement; the weekly table below is the standard Ashkenazi one.
 * The text goes through the plan's proofread gate (Detective + Afrayim)
 * as the standing pre-print law.
 */
(function () {
  'use strict';

  var HAFTARAH = {
    'Bereshit': 'Isaiah 42:5-43:10', 'Noach': 'Isaiah 54:1-55:5',
    'Lech Lecha': 'Isaiah 40:27-41:16', 'Vayera': 'II Kings 4:1-37',
    'Chayei Sara': 'I Kings 1:1-31', 'Toldot': 'Malachi 1:1-2:7',
    'Vayetzei': 'Hosea 12:13-14:10', 'Vayishlach': 'Obadiah 1:1-21',
    'Vayeshev': 'Amos 2:6-3:8', 'Miketz': 'I Kings 3:15-4:1',
    'Vayigash': 'Ezekiel 37:15-28', 'Vayechi': 'I Kings 2:1-12',
    'Shemot': 'Isaiah 27:6-28:13, 29:22-23', 'Vaera': 'Ezekiel 28:25-29:21',
    'Bo': 'Jeremiah 46:13-28', 'Beshalach': 'Judges 4:4-5:31',
    'Yitro': 'Isaiah 6:1-7:6, 9:5-6', 'Mishpatim': 'Jeremiah 34:8-22, 33:25-26',
    'Terumah': 'I Kings 5:26-6:13', 'Tetzaveh': 'Ezekiel 43:10-27',
    'Ki Tisa': 'I Kings 18:1-39', 'Vayakhel': 'I Kings 7:40-50',
    'Pekudei': 'I Kings 7:51-8:21', 'Vayikra': 'Isaiah 43:21-44:23',
    'Tzav': 'Jeremiah 7:21-8:3, 9:22-23', 'Shmini': 'II Samuel 6:1-7:17',
    'Tazria': 'II Kings 4:42-5:19', 'Metzora': 'II Kings 7:3-20',
    'Achrei Mot': 'Ezekiel 22:1-19', 'Kedoshim': 'Amos 9:7-15',
    'Emor': 'Ezekiel 44:15-31', 'Behar': 'Jeremiah 32:6-27',
    'Bechukotai': 'Jeremiah 16:19-17:14', 'Bamidbar': 'Hosea 2:1-22',
    'Nasso': 'Judges 13:2-25', "Beha'alotcha": 'Zechariah 2:14-4:7',
    "Sh'lach": 'Joshua 2:1-24', 'Korach': 'I Samuel 11:14-12:22',
    'Chukat': 'Judges 11:1-33', 'Balak': 'Micah 5:6-6:8',
    'Pinchas': 'I Kings 18:46-19:21', 'Matot': 'Jeremiah 1:1-2:3',
    'Masei': 'Jeremiah 2:4-28, 3:4', 'Devarim': 'Isaiah 1:1-27',
    'Vaetchanan': 'Isaiah 40:1-26', 'Eikev': 'Isaiah 49:14-51:3',
    "Re'eh": 'Isaiah 54:11-55:5', 'Shoftim': 'Isaiah 51:12-52:12',
    'Ki Teitzei': 'Isaiah 54:1-10', 'Ki Tavo': 'Isaiah 60:1-22',
    'Nitzavim': 'Isaiah 61:10-63:9', 'Vayeilech': 'Isaiah 55:6-56:8',
    'Haazinu': 'II Samuel 22:1-51', 'Vezot Haberakhah': 'Joshua 1:1-18',
    'Vayakhel-Pekudei': 'I Kings 7:40-8:21', 'Tazria-Metzora': 'II Kings 7:3-20',
    'Achrei Mot-Kedoshim': 'Ezekiel 22:1-16', 'Behar-Bechukotai': 'Jeremiah 16:19-17:14',
    'Chukat-Balak': 'Micah 5:6-6:8', 'Matot-Masei': 'Jeremiah 2:4-28, 3:4, 4:1-2',
    'Nitzavim-Vayeilech': 'Isaiah 61:10-63:9'
  };
  var HE_NUM = ['א','ב','ג','ד','ה','ו','ז','ח','ט','י','י״א','י״ב','י״ג','י״ד','ט״ו','ט״ז','י״ז','י״ח','י״ט','כ','כ״א','כ״ב','כ״ג','כ״ד','כ״ה','כ״ו','כ״ז','כ״ח','כ״ט','ל','ל״א','ל״ב','ל״ג','ל״ד','ל״ה','ל״ו','ל״ז','ל״ח','ל״ט','מ','מ״א','מ״ב','מ״ג','מ״ד','מ״ה','מ״ו','מ״ז','מ״ח'];

  var CSS = [
    '#bm-print-wrap{text-align:center;margin:1rem auto 0;max-width:640px}',
    '#bm-print-btn{cursor:pointer;-webkit-appearance:none;appearance:none;background:#2e9e5b;color:#fff;border:none;border-radius:14px;padding:.85rem 1.4rem;font-family:inherit;font-size:1.05rem;font-weight:800;box-shadow:0 6px 20px rgba(46,158,91,.35);animation:haftprintpulse 3.4s ease-in-out infinite}',
    /* Same calm breathing family as "See your Parasha": the two primary buttons call out together (Serg, 2026-12-24). On-palette green, never a strobe. */
    '@keyframes haftprintpulse{0%,100%{transform:scale(1);box-shadow:0 6px 20px rgba(46,158,91,.35),0 0 0 0 rgba(46,158,91,0)}50%{transform:scale(1.035);box-shadow:0 10px 34px rgba(46,158,91,.5),0 0 0 6px rgba(46,158,91,.16)}}',
    '@media (prefers-reduced-motion: reduce){#bm-print-btn{animation:none}}',
    '#bm-print-btn[disabled]{opacity:.6;cursor:wait;animation:none}',
    '#bm-print-note{font-size:.9rem;color:#6b4f26;margin-top:.5rem}',
    '#haftarah-sheet{display:none}',
    /* Scoped print (2026-12-24): only this sheet prints, and only when the
       weekend-sheet button asks for it. The scroll's own print rules live
       in bar-mitzvah.html and also key off a body class, so the two print
       documents can never bleed into each other. */
    '@media print{',
    '  html,body{background:#fff !important}',
    '  body::before,body::after{display:none !important;background:none !important}',
    '  body.printing-haftarah>*{display:none !important}',
    '  body.printing-haftarah>#haftarah-sheet{display:block !important}',
    '  @page{size:Letter;margin:16mm 15mm}',
    '}',
    '#haftarah-sheet{font-family:"Noto Serif Hebrew",Georgia,serif;color:#3a2a18}',
    '#haftarah-sheet .frame{position:fixed;inset:0;border:3px double #b8860b;pointer-events:none}',
    '#haftarah-sheet .frame-foot{position:fixed;bottom:4mm;left:0;right:0;text-align:center;font-family:sans-serif;font-size:8.5pt;color:#6b4f26}',
    '#haftarah-sheet .head{text-align:center;position:relative;border-bottom:1.5px solid #b8860b;padding-bottom:10px}',
    '#haftarah-sheet .bh{position:absolute;top:0;right:2px;font-size:10pt;color:#6b4f26}',
    '#haftarah-sheet .age{position:absolute;top:6px;left:6px;background:#b8860b;color:#fff;border-radius:50%;width:62px;height:62px;text-align:center;font-family:sans-serif}',
    '#haftarah-sheet .age .n{font-size:21pt;font-weight:800;line-height:1;padding-top:8px}',
    '#haftarah-sheet .age .t{display:block;font-size:6pt;letter-spacing:.2px;line-height:1.15}',
    '#haftarah-sheet .kicker{font-family:sans-serif;font-size:9pt;letter-spacing:3px;color:#6b4f26}',
    '#haftarah-sheet h1{font-size:23pt;margin:4px 0 2px;font-weight:700}',
    '#haftarah-sheet .sub{font-size:12.5pt;color:#6b4f26}',
    '#haftarah-sheet .facts{display:flex;justify-content:space-between;gap:8px;font-family:sans-serif;font-size:9.5pt;color:#6b4f26;border-bottom:1px solid #b8860b;padding:7px 2px 9px}',
    '#haftarah-sheet .helper{font-size:10.5pt;font-style:italic;color:#555;margin:10px 0 4px}',
    '#haftarah-sheet .v{direction:rtl;text-align:right;font-size:15.5pt;line-height:2.05;margin:0 0 7px}',
    '#haftarah-sheet .vn{color:#b8860b;font-size:11pt;font-weight:bold}',
    '#haftarah-sheet .foot{text-align:center;font-style:italic;color:#6b4f26;font-size:10.5pt;margin-top:14px}'
  ].join('\n');

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function cleanHe(s) {
    if (window.BMScroll && window.BMScroll.cleanHe) { try { return window.BMScroll.cleanHe(s); } catch (e) {} }
    var d = document.createElement('div'); d.innerHTML = String(s || '');
    return d.textContent || '';
  }
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'; } catch (e) { return 'America/New_York'; } }
  var TZ_COORDS = { 'America/New_York': [40.787, -73.328], 'America/Chicago': [41.88, -87.63], 'America/Denver': [39.74, -104.99], 'America/Los_Angeles': [34.05, -118.24], 'America/Phoenix': [33.45, -112.07], 'Europe/London': [51.51, -0.13], 'Asia/Jerusalem': [31.78, 35.21] };

  function result() {
    if (window.BMScroll && window.BMScroll.readResult) { try { return window.BMScroll.readResult(); } catch (e) {} }
    return null;
  }
  function refFor(r) {
    var key = r.names.join('-');
    if (HAFTARAH[key]) return HAFTARAH[key];
    if (HAFTARAH[r.displayName]) return HAFTARAH[r.displayName];
    for (var i = 0; i < r.names.length; i++) if (HAFTARAH[r.names[i]]) return HAFTARAH[r.names[i]];
    return null;
  }
  function session() {
    try {
      if (window.BOLK && window.BOLK.client && window.BOLK.client.auth)
        return window.BOLK.client.auth.getSession().then(function (x) { return (x && x.data) ? x.data.session : null; }).catch(function () { return null; });
    } catch (e) {}
    return Promise.resolve(null);
  }
  /* Sefaria's texts endpoint answers a range request with the whole
     chapter array, so fetch per chapter and slice the exact verses —
     the sheet must carry his portion only, never the rest of the chapter. */
  function fetchChapter(book, chapter) {
    var url = 'https://www.sefaria.org/api/texts/' + encodeURIComponent(book) + '%20' + chapter + '?lang=he';
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('sefaria'); return r.json(); }).then(function (d) {
      var flat = [];
      (function walk(x) { if (Array.isArray(x)) x.forEach(walk); else if (typeof x === 'string') flat.push(x); })(d.he || []);
      return flat;
    });
  }
  function parseSegments(ref) {
    var m = ref.match(/^(.+?)\s+(\d+:\d+(?:-\d+(?::\d+)?)?(?:,\s*\d+:\d+(?:-\d+(?::\d+)?)?)*)$/);
    if (!m) return null;
    var book = m[1], segs = [];
    m[2].split(/,\s*/).forEach(function (part) {
      var a = part.match(/^(\d+):(\d+)(?:-(?:(\d+):)?(\d+))?$/);
      if (!a) return;
      var sc = +a[1], sv = +a[2], ec = a[3] ? +a[3] : sc, ev = a[4] ? +a[4] : sv;
      segs.push({ book: book, sc: sc, sv: sv, ec: ec, ev: ev });
    });
    return segs.length ? segs : null;
  }
  function fetchText(ref) {
    var segs = parseSegments(ref);
    if (!segs) return Promise.reject(new Error('ref'));
    var jobs = segs.map(function (s) {
      if (s.sc === s.ec) {
        return fetchChapter(s.book, s.sc).then(function (arr) {
          return arr.slice(s.sv - 1, s.ev).map(function (v, i) { return { n: s.sv + i, he: cleanHe(v) }; });
        });
      }
      return Promise.all([fetchChapter(s.book, s.sc), fetchChapter(s.book, s.ec)]).then(function (x) {
        var out = x[0].slice(s.sv - 1).map(function (v, i) { return { n: s.sv + i, he: cleanHe(v) }; });
        x[1].slice(0, s.ev).forEach(function (v, i) { out.push({ n: i + 1, he: cleanHe(v) }); });
        return out;
      });
    });
    return Promise.all(jobs).then(function (parts) {
      var all = []; parts.forEach(function (p) { all = all.concat(p); }); return all;
    });
  }
  function fetchFacts(date) {
    var iso = date.toISOString().slice(0, 10);
    var heb = fetch('https://www.hebcal.com/converter?cfg=json&date=' + iso + '&g2h=1').then(function (r) { return r.json(); })
      .then(function (d) { return d.hebrew || ''; }).catch(function () { return ''; });
    var z = TZ_COORDS[tz()] || [40.787, -73.328];
    var s = new Date(date.getTime() - 8 * 86400000).toISOString().slice(0, 10);
    var e = new Date(date.getTime() + 2 * 86400000).toISOString().slice(0, 10);
    var times = fetch('https://www.hebcal.com/hebcal?cfg=json&v=1&start=' + s + '&end=' + e + '&c=on&tzid=' + encodeURIComponent(tz()) + '&latitude=' + z[0] + '&longitude=' + z[1])
      .then(function (r) { return r.json(); }).then(function (d) {
        var out = { candles: '', havdalah: '' }, open = false;
        (d.items || []).forEach(function (it) {
          if (it.category === 'candles' && !open) { open = true; out.candles = new Date(it.date); }
          if (it.category === 'havdalah' && open) { out.havdalah = new Date(it.date); open = false; }
        });
        return out;
      }).catch(function () { return { candles: '', havdalah: '' }; });
    return Promise.all([heb, times]).then(function (x) { return { hebrew: x[0], times: x[1] }; });
  }
  function fmtT(d) { try { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } }

  function build(r, btn) {
    var ref = refFor(r);
    if (!ref) { note('The Haftarah for ' + r.displayName + ' is not in the sheet table yet — tell us and we will add it.'); return; }
    btn.disabled = true; note('Preparing your sheet…');
    var shabbat = new Date(r.shabbatDate);
    Promise.all([fetchText(ref), fetchFacts(shabbat)]).then(function (x) {
      var verses = x[0], facts = x[1];
      var birth = document.getElementById('birth-date');
      var age = '';
      if (birth && birth.value) {
        var b = new Date(birth.value + 'T00:00:00');
        age = shabbat.getFullYear() - b.getFullYear();
        var m = shabbat.getMonth() - b.getMonth();
        if (m < 0 || (m === 0 && shabbat.getDate() < b.getDate())) age--;
      }
      var f = [];
      if (facts.times.candles) f.push('Candle-lighting: Fri ' + fmtT(facts.times.candles));
      f.push('My portion: Haftarah ' + r.displayName + ' (' + ref + ')');
      if (facts.times.havdalah) f.push('Shabbat ends: Sat ' + fmtT(facts.times.havdalah));
      var html = '<div class="frame"></div><div class="frame-foot">Haftarah ' + esc(r.displayName) + ' · Book of Life Kids</div>' +
        '<div class="head"><div class="bh">בס״ד</div>' +
        (age !== '' ? '<div class="age"><div class="n">' + age + '</div><div class="t">YEARS OLD</div></div>' : '') +
        '<div class="kicker">BOOK OF LIFE KIDS</div><h1>My Haftarah — Parasha ' + esc(r.displayName) + '</h1>' +
        '<div class="sub">Shabbat, ' + esc(facts.hebrew ? facts.hebrew + ' · ' : '') + esc(r.shabbatDate) + '</div></div>' +
        '<div class="facts">' + f.map(function (s) { return '<span>' + esc(s) + '</span>'; }).join('') + '</div>' +
        verses.map(function (v) { return '<p class="v"><span class="vn">' + (HE_NUM[v.n - 1] || v.n) + '</span> ' + esc(v.he) + '</p>'; }).join('') +
        '<p class="foot">Printed before Shabbat — the site is sleeping, this page is yours. Shabbat Shalom!</p>';
      var sheet = document.getElementById('haftarah-sheet');
      sheet.innerHTML = html;
      btn.disabled = false; note('');
      document.body.classList.add('printing-haftarah');
      window.print();
    }).catch(function () {
      btn.disabled = false;
      note('The sheet could not be prepared just now — the text source did not answer. Try again in a moment.');
    });
  }
      function note(t) { var n = document.getElementById('bm-print-note'); if (n) n.textContent = t || ''; }

  function mount() {
    window.addEventListener('afterprint', function () { document.body.classList.remove('printing-haftarah'); });
    var wrap0 = document.getElementById('see-parsha-wrap');
    if (!wrap0 || document.getElementById('bm-print-wrap')) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var wrap = document.createElement('div'); wrap.id = 'bm-print-wrap'; wrap.hidden = true;
    wrap.innerHTML = '<button id="bm-print-btn" type="button">🖨️ Print my Haftarah — the weekend sheet</button><p id="bm-print-note"></p>';
    wrap0.parentNode.insertBefore(wrap, wrap0.nextSibling);
    var sheet = document.createElement('div'); sheet.id = 'haftarah-sheet';
    document.body.appendChild(sheet);
    document.getElementById('bm-print-btn').addEventListener('click', function () {
      var btn = this;
      var r = result();
      // Never a dead click: if the session check stalls, treat it as
      // logged out after a short wait and say so, visibly.
      var settled = false;
      var timer = setTimeout(function () { if (!settled) { settled = true; loggedOut(); } }, 2500);
      session().then(function (sess) {
        if (settled) return; settled = true; clearTimeout(timer);
        if (!sess) { loggedOut(); return; }
        if (!r) { note('Find his Parasha first, then the sheet can be prepared.'); return; }
        build(r, btn);
      });
      function loggedOut() {
        note('The weekend sheet is free with a free account — log in once, and it is yours to print and keep.');
        var n = document.getElementById('bmLoginNote');
        if (n) { n.style.display = 'block'; }
        var b = document.querySelector('#bolk-auth-root .bolk-corner-btn'); if (b) b.click();
      }
    });
    /* Only write when the value changes: the node sits inside #reveal
       now, and a subtree observer that re-hides itself on every write
       loops the page (caught 2026-12-24). */
    function sync() { var r = result(); var hide = !r; if (wrap.hidden !== hide) wrap.hidden = hide; }
    var rev = document.getElementById('reveal');
    if (window.MutationObserver && rev) new MutationObserver(sync).observe(rev, { attributes: true, childList: true, subtree: true, characterData: true });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
