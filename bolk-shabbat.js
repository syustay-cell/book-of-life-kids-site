/* Book of Life Kids — Shomer Shabbat gate (bolk-shabbat.js)
 *
 * Serg's ruling (2026-12-24): the doors close for Shabbat and Yom Tov.
 * WHY, in his words: "I don't want someone recording himself on Shabbat,
 * sending it to the rabbi, and the rabbi sees the time he did it was on
 * Shabbat. It's wrong — I caught a sin." No access, no recording,
 * no timestamp, no sin caught.
 *
 * Mechanism (plan: SHOMER-SHABBAT-READING-PRINT-FULL-PLAN-2026-12-24, Part 3.9):
 *  - A timer driven by Hebcal times (candle-lighting -> Havdalah, Yom Tov
 *    included), following EACH VISITOR'S OWN location.
 *  - Warning window: from 60 minutes before closing, an in-site notice
 *    every 10 minutes that the doors are about to close.
 *  - Closed: member login is shut, active sessions are signed out at the
 *    closing moment and on any page load during the window, kid-key
 *    sessions end too, and the sleeping screen covers the site.
 *  - Reopen: at Shabbat/Yom Tov out, the doors open and a notification
 *    goes out on-site that the doors are open again.
 * Enforcement lives in the site's own front door (login + session layer) —
 * a real lock for every normal visitor. The gate includes the owner
 * (standing law), like the email-verification gate.
 *
 * Proof hooks (append to any page URL): ?shabbat=open | ?shabbat=warn |
 * ?shabbat=closed forces a state for testing, with a synthetic window.
 */
(function () {
  'use strict';
  var SUPABASE_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';
  var WARN_MS = 60 * 60 * 1000;          /* warnings begin 60 min before close */
  var TICK_MS = 30 * 1000;               /* state re-check cadence */
  var CACHE_KEY = 'bolkShabbat.v1';      /* cached windows for THIS location */
  var REOPEN_KEY = 'bolkShabbat.reopenedFor';
  var DEFAULTS = { lat: 40.787, lon: -73.328 }; /* Dix Hills, NY fallback */
  var TZ_COORDS = {
    'America/New_York': [40.787, -73.328], 'America/Detroit': [42.33, -83.05],
    'America/Chicago': [41.88, -87.63], 'America/Denver': [39.74, -104.99],
    'America/Phoenix': [33.45, -112.07], 'America/Los_Angeles': [34.05, -118.24],
    'America/Anchorage': [61.22, -149.9], 'Pacific/Honolulu': [21.31, -157.86],
    'America/Toronto': [43.65, -79.38], 'Europe/London': [51.51, -0.13],
    'Europe/Paris': [48.85, 2.35], 'Asia/Jerusalem': [31.78, 35.21],
    'Asia/Tel_Aviv': [32.08, 34.78], 'Australia/Sydney': [-33.87, 151.21]
  };

  var forced = null, forcedWindow = null;
  try {
    var q = new URLSearchParams(location.search).get('shabbat');
    if (q === 'open' || q === 'warn' || q === 'closed') forced = q;
  } catch (e) {}

  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'; } catch (e) { return 'America/New_York'; } }
  function coords() {
    var z = TZ_COORDS[tz()];
    return z ? { lat: z[0], lon: z[1] } : DEFAULTS;
  }
  function fmtTime(d) {
    try { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return d.toLocaleTimeString(); }
  }
  function fmtDayTime(d) {
    try { return d.toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' }); } catch (e) { return fmtTime(d); }
  }

  /* ---------- windows (Hebcal candle-lighting -> havdalah pairs) ---------- */
  function loadCache() {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && c.tz === tz() && (Date.now() - c.at) < 12 * 3600 * 1000) return c.windows;
    } catch (e) {}
    return null;
  }
  function saveCache(windows) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ tz: tz(), at: Date.now(), windows: windows })); } catch (e) {}
  }
  function fetchWindows(lat, lon) {
    var now = new Date();
    var start = new Date(now.getTime() - 24 * 3600 * 1000);
    var end = new Date(now.getTime() + 45 * 24 * 3600 * 1000);
    function iso(d) { return d.toISOString().slice(0, 10); }
    var url = 'https://www.hebcal.com/hebcal?cfg=json&v=1&start=' + iso(start) + '&end=' + iso(end) +
      '&c=on&maj=on&tzid=' + encodeURIComponent(tz()) + '&latitude=' + lat + '&longitude=' + lon;
    return fetch(url).then(function (r) { return r.json(); }).then(function (data) {
      var items = (data && data.items) || [];
      var windows = [], open = null, parsha = '';
      items.forEach(function (it) { if (it.category === 'parashat') parsha = it.title || parsha; });
      items.forEach(function (it) {
        if (it.category === 'candles') open = { start: new Date(it.date).getTime(), title: it.title || '', parsha: parsha };
        if (it.category === 'havdalah' && open) { open.end = new Date(it.date).getTime(); windows.push(open); open = null; }
      });
      saveCache(windows);
      return windows;
    }).catch(function () { return loadCache() || []; });
  }

  /* ---------- session ending ---------- */
  var sb = null, sessionsEndedFor = null, signInGuardArmed = false;
  function endSessions(w) {
    var key = w ? String(w.end) : 'forced';
    if (sessionsEndedFor === key) return;      /* once per closing, never per tick */
    sessionsEndedFor = key;
    try { sessionStorage.removeItem('bolkKid'); } catch (e) {}
    try {
      if (window.supabase && window.supabase.createClient) {
        if (!sb) sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
        sb.auth.getSession().then(function (res) {
          if (res && res.data && res.data.session) sb.auth.signOut().catch(function () {});
        }).catch(function () {});
        if (!signInGuardArmed) {
          signInGuardArmed = true;
          sb.auth.onAuthStateChange(function (evt) { if (evt === 'SIGNED_IN' && veilUp) sb.auth.signOut().catch(function () {}); });
        }
      }
    } catch (e) {}
  }

  /* ---------- UI ---------- */
  var CSS = [
    '#bolk-shabbat-veil{position:fixed;inset:0;z-index:200000;background:#1d2b53;background:linear-gradient(180deg,#141f42,#1d2b53 55%,#2a3560);color:#f7ecd2;font-family:Nunito,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;justify-content:center;text-align:center;padding:1.5rem}',
    '#bolk-shabbat-veil .moon{font-size:3.2rem;line-height:1}',
    '#bolk-shabbat-veil h1{font-size:1.9rem;margin:.6rem 0 .2rem;color:#f7ecd2}',
    '#bolk-shabbat-veil .parsha{color:#d9b45b;font-weight:800;margin:.2rem 0 .8rem}',
    '#bolk-shabbat-veil p{max-width:34rem;margin:.45rem auto;line-height:1.55}',
    '#bolk-shabbat-veil .facts{opacity:.85;font-size:.92rem;margin-top:1rem}',
    '#bolk-shabbat-veil .back{font-weight:800;color:#d9b45b;margin-top:.4rem}',
    '#bolk-shabbat-warn{position:fixed;left:50%;transform:translateX(-50%);bottom:.6rem;z-index:199999;background:#f7ecd2;color:#6b4f26;border:2px solid #b8860b;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.25);padding:.55rem 2.3rem .55rem .9rem;font-family:Nunito,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:700;font-size:.92rem;line-height:1.35;max-width:min(94vw,34rem);text-align:left}',
    '#bolk-shabbat-warn .bolk-warn-x{position:absolute;top:.25rem;right:.4rem;background:none;border:none;font-size:1.1rem;line-height:1;color:#6b4f26;cursor:pointer;padding:.3rem;font-family:inherit}',
    '#bolk-shabbat-toast{position:fixed;left:50%;transform:translateX(-50%);top:1rem;z-index:199999;background:#2e9e5b;color:#fff;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.25);padding:.7rem 1.1rem;font-family:Nunito,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:800;max-width:min(92vw,34rem);text-align:center}',
    /* Serg's ruling (2026-12-24): the closing note lives in the ACCOUNT
       area as a message the member opens. It does not float on the
       classroom and never sits where the kippah message pops up. */
    '#bolk-shabbat-account{margin:.9rem 0 .3rem;border:1.5px solid rgba(184,134,11,.55);border-radius:16px;background:linear-gradient(160deg,#1d2b53,#2a3560);color:#f7ecd2;overflow:hidden;font-family:Nunito,-apple-system,"Segoe UI",Roboto,sans-serif}',
    '#bolk-shabbat-account-btn{display:flex;align-items:center;gap:.55rem;width:100%;background:transparent;border:0;color:#f7ecd2;font:800 .95rem Nunito,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left;padding:.75rem .9rem;cursor:pointer;min-height:48px}',
    '#bolk-shabbat-account-btn .sa-ham{flex:0 0 auto;margin-left:auto;font-style:normal;font-size:1.15rem;line-height:1;color:#f7ecd2;border:1.5px solid rgba(217,180,91,.6);border-radius:10px;padding:.12rem .4rem;background:rgba(247,236,210,.08);transition:background .2s ease,border-color .2s ease}',
    '#bolk-shabbat-account.open .sa-ham{background:#fdf0d0;color:#6b4f26;border-color:#b8860b}',
    '#bolk-shabbat-account-btn:focus-visible{outline:3px solid #d9b45b;outline-offset:-3px}',
    '#bolk-shabbat-account-msg{padding:0 .9rem .9rem;font-size:.9rem;line-height:1.5;color:#f7ecd2}',
    '#bolk-shabbat-account-msg[hidden]{display:none !important}',
    '#bolk-shabbat-account-msg:not([hidden]){animation:saRoll .2s ease}',
    '@keyframes saRoll{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}',
    '#bolk-shabbat-account-msg p{margin:.35rem 0 0}',
    '#bolk-shabbat-account-msg .sa-when{color:#d9b45b;font-weight:800;margin-top:.5rem}',
    '#bolk-shabbat-account-msg .sa-when:empty{display:none}'
  ].join('\n');
  function addCss() {
    if (document.getElementById('bolk-shabbat-css')) return;
    var s = document.createElement('style'); s.id = 'bolk-shabbat-css'; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  var veilUp = false, veilEndShown = null;
  function showVeil(w) {
    addCss();
    endSessions(w);
    if (veilUp && w && veilEndShown === w.end && document.getElementById('bolk-shabbat-veil')) return;
    veilUp = true; veilEndShown = w ? w.end : null;
    var veil = document.getElementById('bolk-shabbat-veil');
    if (!veil) {
      veil = document.createElement('div'); veil.id = 'bolk-shabbat-veil';
      document.body.appendChild(veil);
    }
    var when = w ? new Date(w.end) : null;
    veil.innerHTML =
      '<div><div class="moon" aria-hidden="true">🌙</div>' +
      '<h1>Shabbat Shalom</h1>' +
      (w && w.parsha ? '<div class="parsha">' + w.parsha + '</div>' : '') +
      '<p><b>I&rsquo;m sorry, this app can&rsquo;t be used at this time.</b></p>' +
      '<p>It is Shabbat, and Book of Life Kids is Shomer Shabbat — our app rests, just like we do. Reading, learning, and playing here pause until Shabbat ends. Families print their pages before Shabbat, and we&rsquo;ll see you right after.</p>' +
      (when ? '<p class="back">We&rsquo;ll be back at ' + fmtDayTime(when) + '.</p>' : '') +
      '</div>';
    document.title = 'Shabbat Shalom — Book of Life Kids is resting';
  }
  function hideVeil() {
    veilUp = false; veilEndShown = null;
    var v = document.getElementById('bolk-shabbat-veil');
    if (v) v.remove();
  }
  var lastWarnSlot = -1;
  function warnDismissed(w) {
    try { return sessionStorage.getItem('bolkShabbat.warnDismissed') === String(w.start); } catch (e) { return false; }
  }
  function showWarn(w, now) {
    if (warnDismissed(w)) { hideWarn(); return; }
    addCss();
    var minsLeft = Math.max(1, Math.round((w.start - now) / 60000));
    var slot = Math.floor((w.start - now) / (10 * 60 * 1000));
    var el = document.getElementById('bolk-shabbat-warn');
    if (!el) {
      el = document.createElement('div'); el.id = 'bolk-shabbat-warn';
      document.body.appendChild(el);
    }
    el.innerHTML = '🌙 Shabbat is coming — the doors close at ' + fmtTime(new Date(w.start)) +
      ' (in about ' + minsLeft + ' minutes). Finish up, and print anything your family needs for Shabbat.' +
      '<button type="button" class="bolk-warn-x" aria-label="Close this reminder">✕</button>';
    var xBtn = el.querySelector('.bolk-warn-x');
    if (xBtn) xBtn.onclick = function () {
      try { sessionStorage.setItem('bolkShabbat.warnDismissed', String(w.start)); } catch (e) {}
      hideWarn();
    };
    if (slot !== lastWarnSlot) {           /* the every-10-minutes notification beat */
      lastWarnSlot = slot;
      try { document.title = '🌙 Closing at ' + fmtTime(new Date(w.start)) + ' — Book of Life Kids'; } catch (e) {}
    }
  }
  function hideWarn() { var el = document.getElementById('bolk-shabbat-warn'); if (el) el.remove(); }
  function showReopened() {
    addCss();
    if (document.getElementById('bolk-shabbat-toast')) return;
    var t = document.createElement('div'); t.id = 'bolk-shabbat-toast';
    t.textContent = '✨ Shabbat is out — the doors are open again. Welcome back!';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 12000);
  }


  /* ---------- the closing note: lives in the ACCOUNT area (open hours) ---------- */
  var NOTE_TEXT = 'We rest on Shabbat. Book of Life Kids is Shomer Shabbat. When Shabbat or Yom Tov comes in, sign-in closes and the whole site goes to sleep. When it goes out, the doors open again. Print what your family needs before candle-lighting — Shabbat Shalom!';
  var lastNext = null;
  function setAccountWhen(next) {
    lastNext = next;
    var w = document.getElementById('bolk-shabbat-account-when');
    if (!w) return;
    w.textContent = next ? 'Next closing: ' + fmtDayTime(new Date(next.start)) : '';
  }
  function ensureAccountNote() {
    addCss();
    if (document.getElementById('bolk-shabbat-account')) return;
    /* Top of the account content, under the sticky name header: the
       member opens the account and the Shabbat message is right there
       to open and read. */
    var view = document.querySelector('[data-view="account"]');
    if (!view) return;
    var box = document.createElement('div');
    box.id = 'bolk-shabbat-account';
    box.innerHTML =
      '<button type="button" id="bolk-shabbat-account-btn" aria-expanded="false" aria-controls="bolk-shabbat-account-msg">' +
      '<span aria-hidden="true">🌙</span><span>Shabbat &amp; Yom Tov</span><i class="sa-ham" aria-hidden="true">☰</i></button>' +
      '<div id="bolk-shabbat-account-msg" hidden><p>' + NOTE_TEXT + '</p>' +
      '<p class="sa-when" id="bolk-shabbat-account-when"></p></div>';
    var after = view.querySelector('#bolk-family-top') || view.querySelector('#bolk-children-list');
    if (after && after.parentNode === view) view.insertBefore(box, after.nextSibling);
    else view.insertBefore(box, view.firstChild);
    var btn = document.getElementById('bolk-shabbat-account-btn');
    var msg = document.getElementById('bolk-shabbat-account-msg');
    btn.addEventListener('click', function () {
      var open = msg.hidden;
      msg.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      box.classList.toggle('open', open);
    });
    /* Same handle law as the family boxes: starts closed every time. */
    msg.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    box.classList.remove('open');
    setAccountWhen(lastNext);
  }

  /* ---------- state machine ---------- */
  function applyState(windows, now) {
    var cur = null, next = null;
    windows.forEach(function (w) {
      if (now >= w.start && now < w.end) cur = w;
      if (w.start > now && (!next || w.start < next.start)) next = w;
    });
    if (forced === 'closed') {
      ensureAccountNote(); setAccountWhen(null);
      if (!forcedWindow) forcedWindow = { end: now + 3600000, parsha: '' };
      showVeil(cur || forcedWindow); return;
    }
    if (forced === 'warn') { ensureAccountNote(); setAccountWhen(null); showWarn({ start: now + 30 * 60000 }, now); return; }
    if (forced === 'open') { hideVeil(); hideWarn(); ensureAccountNote(); setAccountWhen(next); return; }
    if (cur) { ensureAccountNote(); setAccountWhen(null); showVeil(cur); return; }
    hideVeil();
    ensureAccountNote();
    setAccountWhen(next);
    /* reopened since last visit? */
    try {
      var lastEnd = 0;
      windows.forEach(function (w) { if (w.end <= now && w.end > lastEnd) lastEnd = w.end; });
      if (lastEnd && (now - lastEnd) < 3 * 3600 * 1000 && localStorage.getItem(REOPEN_KEY) !== String(lastEnd)) {
        localStorage.setItem(REOPEN_KEY, String(lastEnd));
        showReopened();
      }
    } catch (e) {}
    if (next && (next.start - now) <= WARN_MS) { showWarn(next, now); } else { hideWarn(); }
  }

  function run() {
    ensureAccountNote();
    var cached = loadCache();
    if (cached) applyState(cached, Date.now());
    var c = coords();
    function refresh(lat, lon) {
      fetchWindows(lat, lon).then(function (w) { applyState(w, Date.now()); });
    }
    refresh(c.lat, c.lon);
    /* Serg's ruling (2027-01-02): detection is SILENT and automatic —
       the browser's own timezone signal, plus precise coords ONLY when
       the visitor has already granted location on an earlier visit.
       The site never prompts for location and never announces it. */
    if (navigator.geolocation && navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then(function (st) {
        if (st.state === 'granted') {
          navigator.geolocation.getCurrentPosition(function (pos) {
            refresh(pos.coords.latitude, pos.coords.longitude);
          }, function () {}, { timeout: 8000, maximumAge: 3600000 });
        }
      }).catch(function () {});
    }
    setInterval(function () {
      var clock = document.getElementById('bolk-shabbat-clock');
      if (clock) {
        try { clock.textContent = new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); } catch (e) {}
      }
      var w = loadCache();
      if (w) applyState(w, Date.now());
    }, TICK_MS);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
