/* ============================================================================
   Book of Life Kids — bolk-auth.js  (DRAFT — built 2026-12-19, NOT live)
   The one login for everyone, wired to Supabase Auth with the PUBLISHABLE
   key only. All data rules live in the database (RLS + RPC functions in
   rls-policies.sql) — this file only drives the panel. If this file is
   bypassed, the database still refuses everything it should.

   Requires, before this script:
     <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
   and the markup from login-panel.html (once per page, before </body>).

   Flow (owner spec, 2026-12-19):
     Log in → dropdown panel → "Don't have one? Click here, create it now"
     → create account → VERIFY GATE (no member state before the email is
     verified — owner included) → welcome survey → card invite with
     "I'll do it later" → one-time limited-account notice → member state
     (Home button + name in the corner; the member roams the whole site).
   Roles are recognized AFTER sign-in from profiles.role. The owner is
   invisible: same panel, same door, no label.
   ========================================================================== */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';
  var SITE = 'https://bookoflifekids.com';

  if (!window.supabase || !window.supabase.createClient) {
    // supabase-js failed to load (a CDN hiccup): don't leave a dead button.
    // The corner button opens the panel with a plain try-again note, and
    // the rest of the page keeps working exactly as it was.
    var fRoot = document.getElementById('bolk-auth-root');
    var fBtn = document.getElementById('bolk-corner-btn');
    var fPanel = document.getElementById('bolk-panel');
    if (fRoot && fBtn && fPanel) {
      var fView = document.createElement('div');
      fView.className = 'bolk-view';
      fView.setAttribute('data-view', 'unavailable');
      fView.innerHTML = '<div class="sun" aria-hidden="true">📖</div>' +
        '<h3>Just a moment</h3>' +
        '<p class="bolk-note">Log in can\'t open right now — please try again in a moment. Everything else on this page works as usual.</p>';
      fPanel.appendChild(fView);
      var fToggle = function (open) {
        var views = fPanel.querySelectorAll('.bolk-view');
        for (var i = 0; i < views.length; i++) views[i].hidden = views[i] !== fView;
        fPanel.hidden = !open;
        fBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      fBtn.addEventListener('click', function () { fToggle(fPanel.hidden); });
      /* Any further corner-contract buttons on the page (a footer
         copy, say) toggle the same panel — none is left dead. */
      var fExtras = document.querySelectorAll('.bolk-corner-btn');
      for (var fi = 0; fi < fExtras.length; fi++) {
        if (fExtras[fi] !== fBtn) fExtras[fi].addEventListener('click', function () { fToggle(fPanel.hidden); });
      }
      document.addEventListener('click', function (e) {
        if (!fPanel.hidden && !fRoot.contains(e.target)) fToggle(false);
      });
    }
    return;
  }
  var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  var root = document.getElementById('bolk-auth-root');
  if (!root) return;
  var cornerBtn = document.getElementById('bolk-corner-btn');
  var panel = document.getElementById('bolk-panel');
  if (panel) panel.hidden = true; /* never trust a restored DOM: start put away */
  var state = { user: null, profile: null, membership: null, digitalAccess: null };

  function $(id) { return document.getElementById(id); }
  function show(view) {
    var views = panel.querySelectorAll('.bolk-view');
    for (var i = 0; i < views.length; i++) {
      views[i].hidden = views[i].getAttribute('data-view') !== view;
    }
    /* The account is a DROPDOWN now (Membership Build, 2026-12-21):
       the member state wears the dropdown presentation — menu header,
       an X to close — while the auth doors (login, signup, survey…)
       keep the panel they have always had. */
    panel.classList.toggle('bolk-dropdown', view === 'account' || view === 'progress');
    panel.hidden = false;
    setCornerExpanded(true);
  }
  function closePanel() {
    panel.hidden = true;
    setCornerExpanded(false);
  }
  /* EVERY element carrying the corner-button contract follows the
     one session state (Wave-2 fix, 2026-12-21): the panel block's own
     #bolk-corner-btn is the primary, but a page may carry another
     .bolk-corner-btn (a footer copy was seen on the live site still
     reading "📖 Log in" while the corner showed the account) — it
     gets the same label, the same expanded state, and the same click.
     getElementById alone only ever reached the first one. */
  function allCornerBtns() {
    var list = [cornerBtn];
    var extra = document.querySelectorAll('.bolk-corner-btn');
    for (var i = 0; i < extra.length; i++) if (extra[i] !== cornerBtn) list.push(extra[i]);
    return list;
  }
  function setCornerExpanded(open) {
    var btns = allCornerBtns();
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  /* The dropdown's X (Membership Build, 2026-12-21): injected once,
     here, so every page's panel carries it without editing each
     page's markup. Inline positioning so it sits right even on a
     page that has not linked the shared stylesheet yet. */
  if (panel && !$('bolk-panel-x')) {
    var panelX = document.createElement('button');
    panelX.type = 'button';
    panelX.id = 'bolk-panel-x';
    panelX.className = 'bolk-panel-x';
    panelX.setAttribute('aria-label', 'Close');
    panelX.textContent = '✕';
    panelX.style.cssText = 'position:absolute;top:.55rem;right:.55rem;z-index:10;width:34px;height:34px;border-radius:50%;border:1.5px solid #e7dcc0;background:#fffdf4;color:#6b4f26;font-size:.95rem;font-weight:900;font-family:inherit;cursor:pointer;line-height:1';
    panelX.addEventListener('click', function () { closePanel(); });
    panel.appendChild(panelX);
  }
  function msg(id, text, kind) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'bolk-msg' + (kind ? ' ' + kind : '');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  cornerBtn.addEventListener('click', function () {
    if (panel.hidden) { route(); } else { closePanel(); }
  });
  /* Extra corner-contract buttons (see allCornerBtns) open and close
     the same panel — a footer copy is an account entry too, never a
     dead "Log in" label. */
  (function bindCornerExtras() {
    var extra = document.querySelectorAll('.bolk-corner-btn');
    for (var i = 0; i < extra.length; i++) {
      if (extra[i] === cornerBtn) continue;
      extra[i].addEventListener('click', function () {
        if (panel.hidden) { route(); } else { closePanel(); }
      });
    }
  })();

  /* ---------- the guest preview funnel (Serg's model, 2026-12-21) ----
     A visitor tastes the site with NO signup for a few HOURS — Serg's
     ruling: the preview is measured in HOURS ("Hours to enforce"),
     not clicks. The clock starts at the guest's first progress moment
     on this device; inside the window, use is unlimited. When the
     window runs out, the next progress moment is refused and a small
     warm pop-up invites them to a FREE membership — a real account
     with a verified email — which unlocks unlimited use: "you've used
     the free preview; if you like it, get a free membership
     subscription and use it all you want."
     Signed-in accounts and Golden Key kids are NEVER gated. The clock
     lives on this device only. GUEST_PREVIEW_HOURS is the tune-point:
     change the number and the whole funnel follows. */
  var GUEST_PREVIEW_HOURS = 3;
  var GUEST_KEY = 'bolk_guest_preview';
  function guestIsGuest() {
    if (state.user) return false;
    try { if (sessionStorage.getItem('bolkKid')) return false; } catch (e) {}
    return true;
  }
  function guestStarted() {
    try {
      var v = JSON.parse(localStorage.getItem(GUEST_KEY) || 'null');
      return (v && typeof v.started === 'number') ? v.started : 0;
    } catch (e) { return 0; }
  }
  function guestPopup() {
    var pop = document.getElementById('bolk-guest-popup');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'bolk-guest-popup';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-modal', 'true');
      pop.style.cssText = 'position:fixed;inset:0;z-index:10001;display:flex;align-items:center;justify-content:center;background:rgba(58,42,24,.45);padding:1rem';
      pop.innerHTML =
        '<div style="background:#fffdf4;border:1.5px solid #d9be7f;border-radius:24px;max-width:430px;width:100%;padding:1.5rem 1.5rem 1.3rem;box-shadow:0 24px 60px rgba(58,42,24,.35);font-family:Nunito,-apple-system,\'Segoe UI\',Roboto,Arial,sans-serif;color:#3a2a18">' +
        '<div style="text-align:right;font-size:.85rem;color:#6b4f26">ב׳ה</div>' +
        '<div style="font-size:2.2rem;text-align:center" aria-hidden="true">💛</div>' +
        '<h3 style="text-align:center;font-size:1.45rem;margin:.3rem 0 .5rem">You\'ve had a good look around!</h3>' +
        '<p style="text-align:center;font-size:1.02rem;line-height:1.55">Hey! You\'ve used up the free preview. If you like it here, you can get a <strong>free membership subscription</strong> — free forever — and use it all you want now.</p>' +
        '<button type="button" id="bolk-guest-join" style="display:block;width:100%;margin-top:1.1rem;font:inherit;font-weight:900;font-size:1.08rem;color:#fff;background:linear-gradient(180deg,#f09a3e,#e07b2a);border:none;border-radius:999px;padding:.8rem 1.2rem;cursor:pointer;box-shadow:0 10px 22px rgba(224,123,42,.35)">Get my free membership</button>' +
        '<button type="button" id="bolk-guest-later" style="display:block;width:100%;margin-top:.55rem;font:inherit;font-weight:800;font-size:.98rem;color:#2e9e5b;background:transparent;border:none;padding:.5rem;cursor:pointer">Keep looking around</button>' +
        '</div>';
      /* The pop-up lives INSIDE the auth root: the panel's
         click-outside-to-close listener would otherwise close the
         signup panel in the very same tap that opens it (found live,
         2026-12-21: the join button closed the pop-up and nothing
         appeared). */
      (root || document.body).appendChild(pop);
      pop.querySelector('#bolk-guest-join').addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        pop.style.display = 'none';
        show('signup');
      });
      pop.querySelector('#bolk-guest-later').addEventListener('click', function () {
        pop.style.display = 'none';
      });
    }
    pop.style.display = 'flex';
  }
  function guestSpend() {
    if (!guestIsGuest()) return true;
    var started = guestStarted();
    var now = Date.now();
    if (!started) {
      try { localStorage.setItem(GUEST_KEY, JSON.stringify({ started: now })); } catch (e) {}
      return true;
    }
    if (now - started < GUEST_PREVIEW_HOURS * 3600000) return true;
    guestPopup();
    return false;
  }
  window.BOLK_GUEST = { spend: guestSpend, isGuest: guestIsGuest, hours: GUEST_PREVIEW_HOURS };

  /* Any "start free / create your account" door on any page opens the
     one signup (membership.html's Free stop is the first user). */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('.bolk-signup-open') : null;
    if (!t) return;
    e.preventDefault();
    /* Keep this same tap from reaching the click-outside-to-close
       listener below (it would close the dialog in the same tap). */
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (state.user) { route(); } else { show('signup'); }
  });
  document.addEventListener('click', function (e) {
    if (!panel.hidden && !root.contains(e.target)) closePanel();
  });

  /* The Parent Mirror (Serg, 2026-12-21): one click from the account
     opens each child's progress — what they've earned, where they
     are, and (when the trophy snaps land) their pictures. This view
     reads the SAME ledger the child side writes (classroom_progress,
     via classroom_pull_all) plus the game score table — it keeps no
     copy of its own, so the parent's window can never drift from the
     child's. Nothing here renders before login: the panel itself is
     login-gated and every pull runs under the parent's own session,
     so a parent only ever sees their own children. */
  (function buildProgressView() {
    if (!panel || panel.querySelector('[data-view="progress"]')) return;
    var view = document.createElement('div');
    view.className = 'bolk-view';
    view.setAttribute('data-view', 'progress');
    view.hidden = true;
    view.innerHTML =
      '<h3>📈 My children\'s progress</h3>' +
      '<div id="bolk-progress-body"><p class="bolk-note" style="text-align:left">Loading progress…</p></div>' +
      '<button class="bolk-btn ghost" id="bolk-progress-back" type="button">← Back to my account</button>';
    panel.appendChild(view);
    view.querySelector('#bolk-progress-back').addEventListener('click', function () { show('account'); });
  })();

  var _lettersPromise = null;
  function lettersData() {
    if (window.BOLK_CLASSROOM_DATA) return Promise.resolve(window.BOLK_CLASSROOM_DATA);
    if (!_lettersPromise) {
      _lettersPromise = new Promise(function (res) {
        var s = document.createElement('script');
        s.src = 'letters-data.js';
        s.onload = function () { res(window.BOLK_CLASSROOM_DATA || null); };
        s.onerror = function () { res(null); };
        document.head.appendChild(s);
      });
    }
    return _lettersPromise;
  }

  /* The 90-day pace for one child, derived from the SAME ledger rows
     loadProgress already pulled (classroom_pull_all) — a display
     derivation, never a second pace system: the pace GATE itself
     (which letters are open) lives only in classroom.js. Day 1 is the
     earliest date among the child's L: items (their done_on) and S:
     items (the date segment of the key) — loadProgress records that
     as b.first. The unit table mirrors classroom.js's UNITS
     construction (classroom.js is the source of truth): 27 units in
     Aleph-Bet order — each letter, with its Sofit riding inside it as
     its own unit when it has one — opening 2 per week, 3 in week 13.
     A unit counts as finished when its letter's five L: steps are all
     present (so a Sofit is finished exactly when its letter is). */
  function paceFromLedger(b, letters, todayStr) {
    if (!b.first) return { empty: true };
    if (!letters.length) return null;
    var units = [];
    letters.forEach(function (Lt) {
      units.push({ order: Lt.order, name: Lt.name });
      if (Lt.finalGlyph) units.push({ order: Lt.order, name: (Lt.final && Lt.final.name) || (Lt.name + ' Sofit') });
    });
    function finished(order) { return Object.keys(b.L[order] || {}).length >= 5; }
    var unitsDone = 0;
    units.forEach(function (u) { if (finished(u.order)) unitsDone++; });
    var day = Math.floor((new Date(todayStr + 'T12:00:00') - new Date(b.first + 'T12:00:00')) / 86400000) + 1;
    if (day < 1) day = 1;
    if (day > 90) day = 90;
    var week = Math.ceil(day / 7);
    if (week > 13) week = 13;
    var nextComing = null;
    for (var i = 0; i < units.length; i++) {
      var uw = Math.min(13, Math.floor(i / 2) + 1);
      if (uw > week && !finished(units[i].order)) {
        var d = new Date(b.first + 'T12:00:00');
        d.setDate(d.getDate() + (uw - 1) * 7);
        nextComing = { name: units[i].name, opens: d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) };
        break;
      }
    }
    return { day: day, week: week, unitsDone: unitsDone, unitsTotal: units.length, nextComing: nextComing };
  }

  function loadProgress() {
    var body = $('bolk-progress-body');
    if (!body || !state.user) return;
    body.innerHTML = '<p class="bolk-note" style="text-align:left">Loading progress…</p>';
    Promise.all([
      sb.from('children').select('name,birth_date,lane,is_parent').eq('parent_id', state.user.id).is('removed_at', null).order('created_at'),
      sb.rpc('classroom_pull_all'),
      window.BOLK.myScores(),
      lettersData()
    ]).then(function (res) {
      var kids = ((res[0] && res[0].data) || []).filter(function (k) { return !k.is_parent; });
      var rows = (res[1] && res[1].data) || [];
      var scores = res[2] || [];
      var DATA = res[3];
      var letters = ((DATA && DATA.letters) || []).slice().sort(function (a, c) { return a.order - c.order; });
      var actLabels = {};
      ((DATA && DATA.activities) || []).forEach(function (a) { actLabels[a.key] = a.label; });
      var todayNY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      var byKey = {};
      rows.forEach(function (r) {
        if (!byKey[r.child_key]) byKey[r.child_key] = { L: {}, words: 0, last: '', first: '', sheets: {}, bonus: {} };
        var b = byKey[r.child_key];
        var sm = /^S:(\d+):(\d{4}-\d{2}-\d{2}):(\d):(\d+)$/.exec(r.item || '');
        var m = /^L:(\d+):(.+)$/.exec(r.item || '');
        var cand = sm ? sm[2] : (m ? (r.done_on || '') : '');
        if (cand && (!b.first || cand < b.first)) b.first = cand;
        if (sm) {
          if (sm[2] === todayNY) {
            if (sm[3] === '4') b.bonus[r.item] = true; else b.sheets[r.item] = true;
          }
        }
        else if (m) { if (!b.L[m[1]]) b.L[m[1]] = {}; b.L[m[1]][m[2]] = true; }
        else if (/^W:/.test(r.item || '')) b.words++;
        if ((r.done_on || '') > b.last) b.last = r.done_on || '';
      });
      var gameBy = {};
      scores.forEach(function (s) {
        if (!gameBy[s.child_key]) gameBy[s.child_key] = { points: 0, stars: 0, games: 0 };
        gameBy[s.child_key].points += s.best_points || 0;
        gameBy[s.child_key].stars += s.best_stars || 0;
        gameBy[s.child_key].games += 1;
      });
      if (!kids.length) {
        body.innerHTML = '<p class="bolk-note" style="text-align:left">No children added yet — add your children in your account and their progress will live here.</p>';
        return;
      }
      body.innerHTML = kids.map(function (k) {
        var key = (k.name || '').trim().toLowerCase() + '|' + (k.birth_date || '');
        var b = byKey[key] || { L: {}, words: 0, last: '', first: '', sheets: {}, bonus: {} };
        var sheetCount = Object.keys(b.sheets || {}).length;
        var bonusCount = Object.keys(b.bonus || {}).length;
        var sheetLine = '<br>📝 Worksheets today: ' + sheetCount + ' of 21 done' + (sheetCount >= 21 && bonusCount ? ' — plus extra sheets' : '');
        var stars = 0, mastered = 0;
        Object.keys(b.L).forEach(function (o) { var n = Object.keys(b.L[o]).length; stars += n; if (n >= 5) mastered++; });
        var inProg = null, fresh = null;
        letters.forEach(function (Lt) {
          var n = Object.keys(b.L[Lt.order] || {}).length;
          if (n > 0 && n < 5 && !inProg) inProg = { L: Lt };
          if (n === 0 && !fresh) fresh = Lt;
        });
        var where = 'Ready to begin the Aleph-Bet';
        if (letters.length && mastered >= letters.length) where = 'Finished the whole Aleph-Bet 🎉';
        else if (inProg) {
          var missing = ['meet', 'hear', 'trace', 'color', 'game'].filter(function (a) { return !(b.L[inProg.L.order] || {})[a]; });
          where = 'In the middle of ' + inProg.L.name + ' — next: ' + (actLabels[missing[0]] || missing[0]);
        } else if (fresh) where = 'Ready to start ' + fresh.name;
        var pace = paceFromLedger(b, letters, todayNY);
        var paceLine = '';
        if (pace && pace.empty) paceLine = '<br>🗓️ The 90-day road starts with their first lesson.';
        else if (pace) paceLine = '<br>🗓️ Week ' + pace.week + ' of 13 · Day ' + pace.day + ' of 90 — ' + pace.unitsDone + ' of ' + pace.unitsTotal + ' letters finished' +
          (pace.nextComing ? ' · Next: ' + esc(pace.nextComing.name) + ' opens the week of ' + esc(pace.nextComing.opens) : '');
        var g = gameBy[key];
        var grid = letters.map(function (Lt) {
          var n = Object.keys(b.L[Lt.order] || {}).length;
          var st = n >= 5 ? 'background:#f7c948;color:#5b4300' : n > 0 ? 'background:#bfe3c0;color:#2e9e5b' : 'background:#f3ead8;color:#a08c5a';
          return '<span title="' + esc(Lt.name) + ' — ' + n + ' of 5" style="display:inline-block;min-width:2rem;padding:.22rem .1rem;margin:.14rem;border-radius:.6rem;text-align:center;font-weight:800;' + st + '"><span class="hebrew" lang="he">' + esc(Lt.glyph) + '</span><span style="display:block;font-size:.58rem;font-weight:700">' + n + '/5</span></span>';
        }).join('');
        return '<div class="bolk-child" style="display:block;text-align:left"><span class="nm" style="display:block">' +
          '<strong>' + esc(k.name) + '</strong> · level ' + esc(k.lane) + '<br>' +
          '⭐ ' + stars + ' stars · ' + mastered + ' of ' + (letters.length || 22) + ' letters mastered' +
          sheetLine +
          (b.words ? '<br>📖 ' + b.words + (b.words === 1 ? ' word' : ' words') + ' read in Words' : '') +
          (g ? '<br>🏆 ' + g.points + ' game points · ' + g.games + (g.games === 1 ? ' game' : ' games') + ' played' : '') +
          '<br>📍 ' + esc(where) +
          paceLine +
          (b.last ? '<br>🗓️ Last learned: ' + esc(b.last) : '') +
          '</span>' +
          (grid ? '<div style="margin-top:.5rem">' + grid + '</div>' : '') +
          '<div style="margin-top:.55rem"><span class="bolk-note">📸 Pictures of their triumphs will appear here.</span></div>' +
          '</div>';
      }).join('');
    }, function () {
      body.innerHTML = '<p class="bolk-note" style="text-align:left">⚠️ We could not load progress just now — please try again in a moment.</p>';
    });
  }

  function progressDoorHTML() {
    return '<p style="margin-top:.7rem;text-align:left"><button type="button" class="bolk-btn" id="bolk-progress-door" style="width:auto;padding:.55rem 1.1rem">📈 See my children\'s progress</button></p>';
  }
  function wireProgressDoor() {
    var pd = $('bolk-progress-door');
    if (pd) pd.addEventListener('click', function () { show('progress'); loadProgress(); });
  }

  /* The kids-pitch view is injected here (one place, every page) rather
     than copied into each page's panel markup. */
  (function buildKidsPitch() {
    if (!panel || panel.querySelector('[data-view="kids-pitch"]')) return;
    var pitch = document.createElement('div');
    pitch.className = 'bolk-view';
    pitch.setAttribute('data-view', 'kids-pitch');
    pitch.hidden = true;
    pitch.innerHTML =
      '<div class="sun" aria-hidden="true">⭐</div>' +
      '<h3>Give each child their own scoreboard</h3>' +
      '<p class="bolk-note" style="text-align:left">Every child learns at their own pace. Add your children now, and each one gets their own scoreboard — their stars, their finished books, their next step — growing week by week. And in your account, you can follow each child\'s journey at a glance.</p>' +
      '<button class="bolk-btn" id="bolk-pitch-add" type="button">Add my children</button>' +
      '<button class="bolk-btn ghost" id="bolk-pitch-later" type="button">I\'ll do it later</button>' +
      '<p class="bolk-note">You can always add children later from your account — it takes a minute.</p>';
    panel.appendChild(pitch);
    function markSeen() {
      state.kidsPitchDone = true;
      var p = state.profile;
      if (!p) return Promise.resolve();
      var survey = {};
      try { survey = JSON.parse(JSON.stringify(p.survey || {})); } catch (e) { survey = {}; }
      survey.kids_pitch_seen = true;
      p.survey = survey;
      return sb.from('profiles').update({ survey: survey }).eq('id', state.user.id);
    }
    pitch.querySelector('#bolk-pitch-add').addEventListener('click', function () {
      markSeen().then(function () {
        renderAccount();
        show('account');
        var nameInput = $('bolk-child-name');
        if (nameInput) { try { nameInput.focus(); } catch (e) {} }
      });
    });
    pitch.querySelector('#bolk-pitch-later').addEventListener('click', function () {
      markSeen().then(route);
    });
  })();
  /* A page restored from the back/forward cache (iOS swipe-back)
     comes back with the DOM as it was — panel open included. A
     restored page always starts with the panel put away. */
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) closePanel();
  });

  /* ---------- routing after any auth change ---------- */
  function route() {
    if (!state.user) { show('login'); return; }
    // The verification gate: a session without a confirmed email never
    // reaches a member view. (With Confirm email ON, Supabase normally
    // refuses the sign-in itself; this is the belt to that suspender.)
    if (!state.user.email_confirmed_at) {
      $('bolk-verify-email').textContent = state.user.email || '';
      show('verify');
      return;
    }
    if (!state.profile) { loadProfile().then(route); return; }
    var p = state.profile;
    /* A rabbi lands on his students: the dashboard is his account view. */
    if (p.role === 'rabbi' && !/rabbi\.html$/.test(window.location.pathname)) {
      window.location.href = 'rabbi.html';
      return;
    }
    if (p.role !== 'owner' && !p.survey_completed_at) { show('survey'); return; }
    /* The add-children PITCH (Serg, 2026-12-21): right after signup,
       before anything else, a parent with no children yet hears WHY —
       each child gets their own scoreboard, and the parent can follow
       each child's progression — with two doors: add now, or later.
       Shown once (the choice is remembered on the profile). */
    if (p.role !== 'owner' && !(p.survey && p.survey.kids_pitch_seen) && !state.kidsPitchDone && !state.kidsPitchPending) {
      state.kidsPitchPending = true;
      sb.from('children').select('id').eq('parent_id', state.user.id).eq('is_parent', false).is('removed_at', null).limit(1).then(function (r) {
        state.kidsPitchPending = false;
        state.kidsPitchDone = true;
        if (r.data && r.data.length === 0) { show('kids-pitch'); } else { route(); }
      });
      return;
    }
    if (p.role !== 'owner' && p.card_state !== 'exempt' && !p.card_step_completed_at) { show('card'); return; }
    if (p.card_state === 'skipped' && !p.limited_notice_dismissed) { show('notice'); return; }
    tryAttachReferral();
    renderAccount();
    show('account');
    checkMembershipWelcome();
  }

  function loadProfile() {
    return sb.from('profiles').select('*').eq('id', state.user.id).single()
      .then(function (r) {
        state.profile = r.data || null;
        return sb.from('memberships').select('status,tier,current_period_end').eq('profile_id', state.user.id).maybeSingle()
          .then(function (m) { state.membership = m.data || null; }, function () { state.membership = null; });
      })
      .then(function () {
        /* The one digital-access rule (migration 20261223-04): the database
           answers owner / plan / grant / none. A free grant is Member-level
           digital only; full books and print stay with Plan Plus. Fails soft. */
        return sb.rpc('my_digital_access').then(function (a) {
          state.digitalAccess = (!a.error && a.data) ? a.data : null;
        }, function () { state.digitalAccess = null; });
      })
      .then(function () { return state.profile; });
  }
  /* A membership is live while the paid period runs — active, or canceled
     with current_period_end still in the future (a canceled family keeps
     access to period end). One rule for every tier gate. */
  function membershipLive(m) {
    if (!m) return false;
    if (m.status === 'active') return !m.current_period_end || new Date(m.current_period_end) > new Date();
    if (m.status === 'canceled') return !!m.current_period_end && new Date(m.current_period_end) > new Date();
    return false;
  }
  /* Tier emblems (Serg, 2026-12-21): the corner identity block shows
     the SIGNED-IN account's tier emblem next to the active name —
     owner Torah, Member Torah-by-the-name (its card carries the
     star), Plus the books, Free the leaf. The emblem is the
     account's; the name follows the switcher. */
  function tierOf() {
    if (state.profile && state.profile.role === 'owner') return 'owner';
    var m = state.membership;
    if (membershipLive(m)) {
      return m.tier === 'plus' ? 'plus' : 'member';
    }
    if (state.digitalAccess === 'grant') return 'member';
    return 'free';
  }
  function emblemFor(tier) {
    return tier === 'plus' ? '📚' : tier === 'free' ? '🌿' : '📜';
  }

  /* The active learner's name (Serg's switch rule, 2026-12-21): one
     tap on a profile switches EVERYTHING together — the corner, the
     panel greeting, the family-top card, the teacher, the progress.
     activeName is set by the switcher and by the family-top render;
     the corner and the greeting both read it first. */
  var activeName = '';
  function firstNameOf(n) { return (n || '').trim().split(/\s+/)[0] || ''; }
  function setCorner() {
    var label;
    if (state.user && state.user.email_confirmed_at) {
      // Compact corner label (Serg, 2026-12-19): first name only -
      // never the full email; the email lives inside the panel.
      // The name is the ACTIVE learner's (the switch rule above);
      // the emblem is the signed-in account's tier emblem (Serg,
      // 2026-12-21): Torah for the owner, books for Plus, leaf for
      // Free — one corner, one identity block.
      var dn = activeName || (state.profile && state.profile.display_name) || '';
      var short = dn ? dn.split(/\s+/)[0] : 'Account';
      label = emblemFor(tierOf()) + ' ' + esc(short);
    } else {
      label = '📖 Log in';
    }
    /* The label lands on EVERY corner-contract button (Wave-2 fix):
       signed in they all become the account entry; signed out they
       all read "📖 Log in" — no copy is left behind by the session. */
    var btns = allCornerBtns();
    for (var i = 0; i < btns.length; i++) btns[i].innerHTML = label;
  }
  function syncChrome() {
    setCorner();
    var t = $('bolk-account-title');
    if (t && state.user) t.textContent = 'Shalom, ' + (firstNameOf(activeName) || (state.profile && state.profile.display_name) || 'friend');
  }

  /* ITEM 4 (Serg's combined plan, 2:27 PM): after a parent logs in,
 clear any old explicit profile choice and land on her own page —
 the Classroom — where her own progress loads with zero extra
 clicks. A deliberate switch to a child on the page still works
 and persists until the next login. */
function landOnOwnPage() {
  try {
    var raw = localStorage.getItem('bolkClassroomSite.v2');
    if (raw) {
      var st = JSON.parse(raw);
      if (st && st.lastKey) { delete st.lastKey; localStorage.setItem('bolkClassroomSite.v2', JSON.stringify(st)); }
    }
  } catch (e) {}
  if (/classroom\.html/i.test(window.location.pathname)) window.location.reload();
  else window.location.href = 'classroom.html';
}

/* ---------- log in ---------- */
$('bolk-login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    msg('bolk-login-msg', 'Logging in…');
    sb.auth.signInWithPassword({
      email: $('bolk-login-email').value.trim(),
      password: $('bolk-login-password').value
    }).then(function (r) {
      if (r.error) {
        if (/not confirmed/i.test(r.error.message)) {
          $('bolk-verify-email').textContent = $('bolk-login-email').value.trim();
          show('verify');
          msg('bolk-verify-msg', 'This email is not verified yet — tap the link we sent, then log in.', 'err');
        } else {
          msg('bolk-login-msg', 'That email and password do not match. Please try again.', 'err');
        }
        return;
      }
      state.user = r.data.user;
      /* The panel does NOT open on sign-in (Serg, 2026-12-20: the
         account panel "just pops out" while he is logged in — the
         auto-open after login left it hanging over the page for the
         whole session). Sign-in now just updates the corner; the
         panel opens only when the visitor clicks it. */
      tryAttachReferral();
      loadProfile().then(function () { setCorner(); closePanel(); checkMembershipWelcome(); landOnOwnPage(); });
    });
  });
  $('bolk-to-signup').addEventListener('click', function () { show('signup'); });
  $('bolk-to-login').addEventListener('click', function () { show('login'); });
  $('bolk-verify-tologin').addEventListener('click', function () { show('login'); });
  $('bolk-forgot-link').addEventListener('click', function () { show('forgot'); });
  $('bolk-forgot-tologin').addEventListener('click', function () { show('login'); });

  /* ---------- create account ---------- */
  $('bolk-signup-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('bolk-signup-email').value.trim();
    var refField = $('bolk-signup-ref');
    if (refField && refField.value.trim()) {
      if (!setRefStash(refField.value)) {
        msg('bolk-signup-msg', 'That friend code does not look right — check it, or leave it empty.', 'err');
        return;
      }
    }
    msg('bolk-signup-msg', 'Creating your account…');
    /* The code travels with the account, so confirming the email in
       another browser or device still credits the friend. */
    var friendRef = getRefStash();
    var freeTok = getFreeStash();
    var signupData = {};
    if (friendRef) signupData.bolk_ref = friendRef;
    if (freeTok) signupData.bolk_free = freeTok;
    sb.auth.signUp({
      email: email,
      password: $('bolk-signup-password').value,
      options: Object.keys(signupData).length
        ? { emailRedirectTo: SITE + '/', data: signupData }
        : { emailRedirectTo: SITE + '/' }
    }).then(function (r) {
      if (r.error) { msg('bolk-signup-msg', r.error.message, 'err'); return; }
      // With Confirm email ON there is no usable session yet — the gate.
      $('bolk-verify-email').textContent = email;
      show('verify');
      msg('bolk-verify-msg', 'Your account is created. Now tap the link in your email.', 'ok');
    });
  });
  $('bolk-resend').addEventListener('click', function () {
    var email = $('bolk-verify-email').textContent;
    sb.auth.resend({ type: 'signup', email: email }).then(function (r) {
      msg('bolk-verify-msg', r.error ? r.error.message : 'Sent again — check your inbox (and spam folder).', r.error ? 'err' : 'ok');
    });
  });

  /* ---------- password reset ---------- */
  $('bolk-forgot-form').addEventListener('submit', function (e) {
    e.preventDefault();
    sb.auth.resetPasswordForEmail($('bolk-forgot-email').value.trim(), {
      redirectTo: SITE + '/reset.html'
    }).then(function (r) {
      msg('bolk-forgot-msg', r.error ? r.error.message : 'Reset link sent — check your email.', r.error ? 'err' : 'ok');
    });
  });
  $('bolk-reset-form').addEventListener('submit', function (e) {
    e.preventDefault();
    sb.auth.updateUser({ password: $('bolk-reset-password').value }).then(function (r) {
      if (r.error) { msg('bolk-reset-msg', r.error.message, 'err'); return; }
      msg('bolk-reset-msg', 'Password saved. You are logged in.', 'ok');
      sb.auth.getUser().then(function (u) {
        state.user = u.data.user; loadProfile().then(function () { setCorner(); closePanel(); landOnOwnPage(); });
      });
    });
  });

  /* ---------- welcome survey (inside the account) ---------- */
  $('bolk-survey-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var survey = {
      for_whom: $('bolk-survey-for').value,
      my_birth_date: $('bolk-survey-birth').value || null,
      my_birth_after_sunset: $('bolk-survey-sunset').checked,
      city: $('bolk-survey-city').value.trim() || null
    };
    sb.from('profiles').update({
      display_name: $('bolk-survey-name').value.trim() || null,
      survey: survey,
      survey_completed_at: new Date().toISOString()
    }).eq('id', state.user.id).then(function (r) {
      if (r.error) { msg('bolk-survey-msg', r.error.message, 'err'); return; }
      loadProfile().then(route);
    });
  });

  /* ---------- card step (invite, never a gate) ---------- */
  $('bolk-card-connect').addEventListener('click', function () {
    // Card capture itself is Stripe's step and plugs in here when checkout
    // is wired; until then this records the family's intent honestly and
    // moves on — no card data ever touches this site.
    msg('bolk-card-msg', 'Card connection opens with membership checkout — for now, we will ask at the first money moment.', 'ok');
    finishCardStep('skipped');
  });
  $('bolk-card-later').addEventListener('click', function () { finishCardStep('skipped'); });
  function finishCardStep(cardState) {
    sb.from('profiles').update({
      card_state: cardState,
      card_step_completed_at: new Date().toISOString()
    }).eq('id', state.user.id).then(function () { loadProfile().then(route); });
  }

  /* ---------- one-time limited-account notice ---------- */
  $('bolk-notice-ok').addEventListener('click', function () {
    sb.from('profiles').update({ limited_notice_dismissed: true })
      .eq('id', state.user.id).then(function () { loadProfile().then(route); });
  });

  /* ---------- member state ---------- */
  function mondayOf(d) {
    // MUST match the database: record_listen() buckets listens by
    // date_trunc('week', current_date) and the database clock is UTC —
    // so the panel reads the UTC Monday. (The local-Monday version made
    // the panel show 0 while the cap was already hit, every evening and
    // all day Sunday in US time. Found in the 2026-12-20 closing battery.)
    var x = new Date(d); var day = (x.getUTCDay() + 6) % 7; // Monday = 0
    x.setUTCDate(x.getUTCDate() - day);
    return x.toISOString().slice(0, 10);
  }
  function monthStart() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
  }
  function hebrewText(dateStr, afterSunset) {
    try {
      var d = new Date(dateStr + 'T12:00:00');
      if (afterSunset) d.setDate(d.getDate() + 1);
      var f = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' });
      return f.format(d);
    } catch (e) { return null; }
  }
  function laneFor(birthStr) {
    if (!birthStr) return '0-5';
    var age = (Date.now() - new Date(birthStr + 'T12:00:00').getTime()) / 31557600000;
    if (age < 5) return '0-5'; if (age < 12) return '5-12'; return '12+';
  }
  var laneTouched = false;
  $('bolk-child-lane').addEventListener('change', function () { laneTouched = true; });
  $('bolk-child-birth').addEventListener('change', function () {
    if (!laneTouched) $('bolk-child-lane').value = laneFor($('bolk-child-birth').value);
  });

  /* Teacher pick (Consolidated Classroom Plan, Serg 2026-12-21): who
     teaches this child — Menachem or Rebecca. Injected here so every
     page's panel form carries it without editing each page's markup.
     Default: Menachem, until the parent picks. */
  (function () {
    var lane = $('bolk-child-lane');
    if (!lane || $('bolk-child-teacher')) return;
    var lab = document.createElement('label');
    lab.setAttribute('for', 'bolk-child-teacher');
    lab.textContent = 'Who should teach your child?';
    var sel = document.createElement('select');
    sel.id = 'bolk-child-teacher';
    sel.innerHTML = '<option value="menachem">Menachem</option><option value="rebecca">Rebecca</option>';
    lane.parentNode.insertBefore(lab, lane.nextSibling);
    lane.parentNode.insertBefore(sel, lab.nextSibling);
  })();

  function renderAccount() {
    var p = state.profile;
    $('bolk-account-title').textContent = 'Shalom, ' + (firstNameOf(activeName) || (p && p.display_name) || 'friend');
    var jobs = [];
    var summary = { membership: 'Free account', listens: null, tokens: null };

    jobs.push(sb.from('memberships').select('status,tier,current_period_end').eq('profile_id', state.user.id).maybeSingle()
      .then(function (r) {
        if (p && p.role === 'owner') summary.membership = 'Owner — everything is open';
        else if (state.digitalAccess === 'grant') summary.membership = 'Free digital access — the digital home is open';
        else if (r.data && membershipLive(r.data)) summary.membership = (r.data.tier === 'plus' ? 'The Library 📚' : 'Rising Star ⭐') + ' — everything is open';
      }));
    jobs.push(sb.from('listens').select('count').eq('profile_id', state.user.id)
      .eq('week_start', mondayOf(new Date())).maybeSingle()
      .then(function (r) { summary.listens = r.data ? r.data.count : 0; }));
    jobs.push(sb.rpc('grant_monthly_tokens').then(function () {
      return sb.from('token_balances').select('balance').eq('profile_id', state.user.id)
        .eq('period_start', monthStart()).maybeSingle();
    }).then(function (r) { summary.tokens = r.data ? r.data.balance : 0; }));

    Promise.all(jobs).then(function () {
      var rows = '<div class="bolk-row"><span>Membership</span><strong>' + esc(summary.membership) + '</strong></div>';
      rows += '<div class="bolk-row"><span>Listens used this week</span><strong>' + esc(summary.listens == null ? '—' : summary.listens) + '</strong></div>';
      rows += '<div class="bolk-row"><span>AI tokens this month</span><strong>' + esc(summary.tokens == null ? '—' : summary.tokens) + '</strong></div>';
      rows += '<p style="margin-top:.7rem"><a class="bolk-btn" href="index.html" style="text-decoration:none">🏠 Home — roam the whole site</a></p>';
      /* Manage membership — Stripe's own customer portal (turned on
         2026-12-21): the parent enters their email on Stripe's portal
         login page and Stripe sends them their personal management
         link — update a card, see invoices, pause or cancel. */
      rows += '<p style="margin-top:.55rem"><a class="bolk-btn ghost" href="https://billing.stripe.com/p/login/bJe4gAeer4LI6QO2G2eIw00" target="_blank" rel="noopener" style="text-decoration:none">💳 Manage membership</a></p>'
        + '<p class="bolk-note" style="margin-top:.35rem">On Stripe’s secure page, enter your email and Stripe sends you your own management link.</p>';
      $('bolk-account-summary').innerHTML = rows;
    });

    renderRoleExtra(p);
    renderChildren();
    renderFamily();
    renderMembershipExtras();
  }

  /* ----- Family score cards (Games System, Phase 2) -----
     The panel's family shelf: my children's score cards, the cards of
     families linked to mine, pending invitations (mine to accept,
     mine sent), and the invite form. Links are parent-approved on
     both sides; either side can remove a link. */
  function renderFamily() {
    var view = $('bolk-account-summary') ? $('bolk-account-summary').parentNode : null;
    if (!view || !state.user) return;
    var box = $('bolk-family');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bolk-family';
      view.appendChild(box);
    }
    var myEmail = ((state.profile && state.profile.email) || state.user.email || '').toLowerCase();
    var myId = state.user.id;
    Promise.all([window.BOLK.familyCards(), window.BOLK.familyLinks()]).then(function (res) {
      var cards = res[0], links = res[1];
      var html = '<h3 style="margin-top:1rem">👨‍👩‍👧 Family score cards</h3>';
      var mine = cards.filter(function (c) { return c.profile_id === myId; });
      var theirs = cards.filter(function (c) { return c.profile_id !== myId; });
      function cardLine(c, own) {
        var who = c.child_name ? esc(c.child_name) : 'A Book of Life Kids player';
        return '<div class="bolk-row"><span>' + (own ? '' : '💌 ') + who + ' · ' + esc(c.game_name) +
          '</span><strong>🏆 ' + esc(c.points) + '</strong></div>';
      }
      if (mine.length) mine.forEach(function (c) { html += cardLine(c, true); });
      if (theirs.length) {
        html += '<p class="bolk-note" style="text-align:left;margin-top:.5rem">From your family circle:</p>';
        theirs.forEach(function (c) { html += cardLine(c, false); });
      }
      if (!mine.length && !theirs.length) {
        html += '<p class="bolk-note" style="text-align:left">No score cards yet — set a high score in the Play Room and share it with the family. 💛</p>';
      }
      var toAccept = links.filter(function (l) {
        return l.status === 'pending' && l.inviter_id !== myId &&
          (l.invitee_id === myId || (l.invitee_email || '').toLowerCase() === myEmail);
      });
      var connected = links.filter(function (l) { return l.status === 'accepted'; });
      var sent = links.filter(function (l) { return l.status === 'pending' && l.inviter_id === myId; });
      toAccept.forEach(function (l) {
        html += '<div class="bolk-row"><span>💌 A family wants to link score cards with you</span>' +
          '<button type="button" class="bolk-btn" data-fam-accept="' + esc(l.id) + '">Accept</button></div>';
      });
      connected.forEach(function (l) {
        html += '<div class="bolk-row"><span>🔗 Family link is on</span>' +
          '<button type="button" class="bolk-btn" data-fam-remove="' + esc(l.id) + '">Remove</button></div>';
      });
      sent.forEach(function (l) {
        html += '<div class="bolk-row"><span>Invitation sent to ' + esc(l.invitee_email) + ' — waiting</span>' +
          '<button type="button" class="bolk-btn" data-fam-remove="' + esc(l.id) + '">Cancel</button></div>';
      });
      html += '<div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">' +
        '<input type="email" id="bolk-fam-email" placeholder="Family member\u2019s account email" ' +
        'style="flex:1;min-width:200px;padding:.5rem .7rem;border:2px solid #e7dcc0;border-radius:10px;font:inherit">' +
        '<button type="button" class="bolk-btn" id="bolk-fam-invite">Invite family</button></div>' +
        '<p class="bolk-note" id="bolk-fam-msg" style="text-align:left"></p>';
      box.innerHTML = html;
      var inv = $('bolk-fam-invite');
      if (inv) inv.addEventListener('click', function () {
        var em = $('bolk-fam-email').value;
        var m = $('bolk-fam-msg');
        if (!em || em.indexOf('@') < 0) { m.textContent = 'Type the email on their Book of Life Kids account.'; return; }
        window.BOLK.inviteFamily(em).then(function () {
          m.textContent = 'Invitation sent — they accept it in their own account panel. 💛';
          renderFamily();
        }, function () { m.textContent = 'That invitation could not be sent — maybe it is already sent.'; });
      });
      box.querySelectorAll('[data-fam-accept]').forEach(function (b) {
        b.addEventListener('click', function () {
          window.BOLK.acceptFamilyLink(b.getAttribute('data-fam-accept')).then(renderFamily, renderFamily);
        });
      });
      box.querySelectorAll('[data-fam-remove]').forEach(function (b) {
        b.addEventListener('click', function () {
          window.BOLK.removeFamilyLink(b.getAttribute('data-fam-remove')).then(renderFamily, renderFamily);
        });
      });
    });
  }

  function renderRoleExtra(p) {
    var box = $('bolk-role-extra');
    box.innerHTML = '';
    if (!p) return;
    if (p.role === 'sponsor') {
      sb.rpc('sponsor_overview').then(function (r) {
        if (r.error || !r.data) return;
        var rows = '<h3 style="margin-top:1rem">Sponsoring</h3>';
        r.data.forEach(function (row) {
          rows += '<div class="bolk-row"><span>' + esc(row.metric.replace(/_/g, ' ')) + '</span><strong>' +
            (row.suppressed ? 'growing' : esc(row.value)) + '</strong></div>';
        });
        rows += '<p class="bolk-note" style="text-align:left">Totals only — sponsoring is pooled and private, both ways.</p>';
        box.innerHTML = rows;
      });
    } else if (p.role === 'rabbi') {
      /* F10 (2026-12-24): a rabbi never reads a full child row. His students,
         their progress, recordings and feedback live on his dashboard, fed by
         the scoped rabbi_dashboard() database view. */
      box.innerHTML = '<h3 style="margin-top:1rem">My students</h3>'
        + '<p class="bolk-note" style="text-align:left">Your students, their progress, recordings and feedback are on your dashboard.</p>'
        + '<p style="text-align:left"><a class="bolk-btn" href="rabbi.html" style="text-decoration:none">Open my dashboard</a></p>';
    } else if (p.role === 'owner') {
      // No label, no special door — the owner simply sees more in the same
      // panel. The digital-access box is drawn only when the database says
      // my_digital_access() = 'owner' (and owner_grants() is owner-gated).
      Promise.all([
        sb.from('profiles').select('id', { count: 'exact', head: true }),
        sb.from('memberships').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        sb.rpc('my_digital_access').then(function (a) { return (!a.error && a.data) || null; }, function () { return null; })
      ]).then(function (rs) {
        box.innerHTML = '<h3 style="margin-top:1rem">The whole house</h3>' +
          '<div class="bolk-row"><span>Accounts</span><strong>' + (rs[0].count || 0) + '</strong></div>' +
          '<div class="bolk-row"><span>Active memberships</span><strong>' + (rs[1].count || 0) + '</strong></div>' +
          (rs[2] === 'owner' ? '<div id="bolk-grants-wrap"></div>' : '');
        if (rs[2] === 'owner') renderOwnerGrants();
      });
    }
    /* Family code linking (Phase 1, 2026-12-24): a parent enters the Rabbi's
       code, sees his name, picks a child and asks. The Rabbi accepts or
       declines; the parent can end the link at any time. */
    if (p.role !== 'rabbi') renderRabbiLinkBox();
  }

  var pendingRabbi = null;
  function renderRabbiLinkBox() {
    var extra = $('bolk-role-extra');
    if (!extra || !state.user) return;
    var box = $('bolk-rabbi-links');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bolk-rabbi-links';
      extra.parentNode.insertBefore(box, extra.nextSibling);
    }
    if (box.getAttribute('data-wired') !== '1') {
      box.setAttribute('data-wired', '1');
      box.innerHTML = '<h3 style="margin-top:1rem">🔗 Link a Rabbi</h3>'
        + '<p class="bolk-note" style="text-align:left">Enter the code your rabbi gave you. You choose which child, and you can end the link anytime.</p>'
        + '<div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">'
        + '<input type="text" id="bolk-rabbi-code" autocomplete="off" placeholder="Rabbi\u2019s code" aria-label="Rabbi\u2019s code" style="flex:1;min-width:170px;padding:.55rem .7rem;border:2px solid #e7dcc0;border-radius:10px;font:inherit;text-transform:uppercase">'
        + '<button type="button" class="bolk-btn small" id="bolk-rabbi-lookup" style="width:auto;margin-top:0">Look up</button></div>'
        + '<p class="bolk-msg" id="bolk-rabbi-msg" role="status"></p>'
        + '<div id="bolk-rabbi-found"></div>'
        + '<div id="bolk-rabbi-my"></div>';
      $('bolk-rabbi-lookup').addEventListener('click', lookupRabbiCode);
      box.addEventListener('click', function (ev) {
        var ask = ev.target.closest ? ev.target.closest('[data-rabbi-ask]') : null;
        if (ask) { askRabbiLink(); return; }
        var end = ev.target.closest ? ev.target.closest('[data-rabbi-end]') : null;
        if (end) { endRabbiLink(end.getAttribute('data-rabbi-end')); }
      });
    }
    loadMyRabbiLinks();
  }
  function loadMyRabbiLinks() {
    var my = $('bolk-rabbi-my');
    if (!my || !state.user) return;
    sb.rpc('family_my_links').then(function (r) {
      if (r.error || !r.data || !r.data.length) { my.innerHTML = ''; return; }
      var h = '';
      r.data.forEach(function (l) {
        var stateTxt = l.status === 'accepted' ? 'linked' : l.status === 'invited' ? 'waiting for the rabbi' : l.status === 'declined' ? 'declined' : 'ended';
        h += '<div class="bolk-row"><span><strong>' + esc(l.rabbi_name) + '</strong> · ' + esc(l.child_name) + ' — ' + esc(stateTxt) + '</span>'
          + ((l.status === 'accepted' || l.status === 'invited')
              ? '<button type="button" class="bolk-btn small" style="width:auto;margin-top:0" data-rabbi-end="' + esc(l.link_id) + '">End link</button>' : '')
          + '</div>';
      });
      my.innerHTML = '<p class="bolk-note" style="text-align:left;margin-top:.5rem">Your rabbi links:</p>' + h;
    }, function () { my.innerHTML = ''; });
  }
  function lookupRabbiCode() {
    var inp = $('bolk-rabbi-code');
    var found = $('bolk-rabbi-found');
    var code = inp ? inp.value.trim() : '';
    if (!code) { msg('bolk-rabbi-msg', 'Type the code your rabbi gave you.', 'err'); return; }
    msg('bolk-rabbi-msg', 'Looking up…');
    found.innerHTML = '';
    sb.rpc('rabbi_lookup_code', { p_code: code }).then(function (r) {
      if (r.error) { msg('bolk-rabbi-msg', 'We could not check that code just now. Please try again.', 'err'); return; }
      var d = r.data || {};
      if (!d.ok) { msg('bolk-rabbi-msg', 'That code did not match a rabbi. Check the code and try again.', 'err'); return; }
      pendingRabbi = { code: code, name: d.rabbi_name, children: [] };
      msg('bolk-rabbi-msg', 'Found: ' + d.rabbi_name, 'ok');
      sb.from('children').select('id,name').eq('parent_id', state.user.id).eq('is_parent', false).is('removed_at', null).order('created_at')
        .then(function (c) {
          var kids = (c && c.data) || [];
          if (!kids.length) { found.innerHTML = '<p class="bolk-note" style="text-align:left">Add a child first, then ask to link a rabbi.</p>'; return; }
          var opts = kids.map(function (k) { return '<option value="' + esc(k.id) + '">' + esc(k.name) + '</option>'; }).join('');
          found.innerHTML = '<div class="bolk-row" style="flex-wrap:wrap;gap:.5rem;align-items:center"><span>Ask <strong>' + esc(d.rabbi_name) + '</strong> to guide</span>'
            + '<select id="bolk-rabbi-child" aria-label="Choose a child" style="padding:.5rem .6rem;border:2px solid #e7dcc0;border-radius:10px;font:inherit">' + opts + '</select>'
            + '<button type="button" class="bolk-btn small" style="width:auto;margin-top:0" data-rabbi-ask="1">Ask to link</button></div>';
        });
    }, function () { msg('bolk-rabbi-msg', 'We could not check that code just now. Please try again.', 'err'); });
  }
  function askRabbiLink() {
    if (!pendingRabbi) return;
    var sel = $('bolk-rabbi-child');
    var childId = sel ? sel.value : '';
    if (!childId) { msg('bolk-rabbi-msg', 'Choose a child first.', 'err'); return; }
    msg('bolk-rabbi-msg', 'Sending your request…');
    sb.rpc('family_request_link', { p_code: pendingRabbi.code, p_child: childId }).then(function (r) {
      if (r.error) { msg('bolk-rabbi-msg', 'The request could not be sent just now. Please try again.', 'err'); return; }
      var d = r.data || {};
      if (!d.ok) { msg('bolk-rabbi-msg', 'That code is no longer active. Ask your rabbi for a fresh one.', 'err'); return; }
      $('bolk-rabbi-found').innerHTML = '';
      msg('bolk-rabbi-msg', d.status === 'accepted' ? 'You are already linked with ' + d.rabbi_name + '.'
        : d.status === 'invited' ? 'Request sent — ' + d.rabbi_name + ' will accept or decline it.'
        : 'Request sent to ' + d.rabbi_name + '.', 'ok');
      loadMyRabbiLinks();
    }, function () { msg('bolk-rabbi-msg', 'The request could not be sent just now. Please try again.', 'err'); });
  }
  function endRabbiLink(linkId) {
    if (!linkId) return;
    sb.rpc('family_revoke_link', { p_link: linkId }).then(function (r) {
      if (r.error) { msg('bolk-rabbi-msg', 'Could not end the link just now. Please try again.', 'err'); return; }
      msg('bolk-rabbi-msg', 'The link has ended. That rabbi can no longer see this child.', 'ok');
      loadMyRabbiLinks();
    }, function () { msg('bolk-rabbi-msg', 'Could not end the link just now. Please try again.', 'err'); });
  }

  /* ----- Free digital access (owner only, 2026-12-23) ----------------------
     Migration 20261223-04 is LIVE. A grant is its own record: no memberships
     rows, no Stripe objects. The owner makes a link, the family taps it on
     membership.html, and the returned token shows ONCE as a full link.
     owner_grant_create / new_link / switch / owner_grants are owner-gated in
     the database; this box is drawn only when my_digital_access()='owner'. */
  var GRANT_BASE = SITE + '/membership.html#free=';
  function ensureGrantStyle() {
    if ($('bolk-grant-style')) return;
    var st = document.createElement('style');
    st.id = 'bolk-grant-style';
    st.textContent =
      '#bolk-grants-box{margin-top:.75rem;border:1.5px solid #efe7d3;border-radius:16px;background:#fffdf4;padding:.2rem .7rem}'
      + '#bolk-grants-box>summary{cursor:pointer;padding:.65rem .1rem;font-weight:900;color:#6b4f26;outline:none}'
      + '#bolk-grants-box[open]>summary{border-bottom:1px solid #f2ead3}'
      + '#bolk-grants-box label{display:block;font-weight:800;margin:.7rem 0 .3rem;font-size:.88rem;color:#6b4f26}'
      + '#bolk-grants-box input{width:100%;min-height:46px;font-size:.95rem;font-family:inherit;font-weight:700;padding:.5rem .8rem;border:2px solid #efe7d3;border-radius:12px;background:#fff;color:#3a2a18;margin-bottom:.35rem}'
      + '#bolk-grants-box .bolk-btn{width:100%;margin-top:.35rem}'
      + '#bolk-grant-fresh{margin:.6rem 0 .2rem;padding:.65rem .7rem;border:1.5px solid rgba(46,158,91,.5);border-radius:14px;background:#eef7ee}'
      + '#bolk-grant-list{margin-top:.6rem}'
      + '#bolk-grants-box .bolk-grant-row{border-top:1px solid #f2ead3;padding:.6rem 0;text-align:left}'
      + '#bolk-grants-box .gr-top{display:flex;gap:.5rem;justify-content:space-between;align-items:flex-start}'
      + '#bolk-grants-box .gr-label{font-weight:900;color:#3a2a18;word-break:break-word}'
      + '#bolk-grants-box .gr-badge{flex:0 0 auto;font-size:.78rem;font-weight:900;border-radius:999px;padding:.18rem .6rem;background:#f7ecd2;color:#6b4f26;white-space:nowrap}'
      + '#bolk-grants-box .gr-badge.on{background:#e7f4e4;color:#2e6b34}'
      + '#bolk-grants-box .gr-badge.off{background:#f4e4e2;color:#8a3b2e}'
      + '#bolk-grants-box .gr-meta{font-size:.86rem;color:#8a7a5c;line-height:1.5;margin-top:.15rem;word-break:break-word}'
      + '#bolk-grants-box .gr-acts{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.4rem}'
      + '#bolk-grants-box .gr-acts .bolk-btn{width:auto;margin-top:0;padding:.35rem .8rem;min-height:40px;font-size:.88rem}'
      + '#bolk-grants-box .gr-acts .bolk-btn.ghost{background:#fff;color:#3a2a18;border:1.5px solid #e7dcc0;box-shadow:none}';
    document.head.appendChild(st);
  }
  var lastGrants = [];
  function grantErr(e) {
    var m = (e && e.message) ? e.message : '';
    if (/only the owner/i.test(m)) return 'Only the owner account can do this.';
    if (/already used/i.test(m)) return 'This link was already used. Use the switch beside the row instead.';
    if (/that email does not look right/i.test(m)) return 'That email does not look right — check it, or leave it empty.';
    if (/grant not found/i.test(m)) return 'That grant was not found — close the account panel and open it again.';
    return 'Could not do that just now. Please try again.';
  }
  function grantStateWords(g) {
    if (g.state === 'offered') return { badge: 'waiting', cls: '' };
    if (g.state === 'active') return { badge: 'on', cls: 'on' };
    if (g.state === 'off') return { badge: 'off', cls: 'off' };
    if (g.state === 'paid') return { badge: 'ended (they pay now)', cls: '' };
    return { badge: String(g.state || ''), cls: '' };
  }
  function showGrantLink(token) {
    var box = $('bolk-grant-fresh');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = '<div class="bolk-dd-sub" style="margin-top:0">New link — copy it now</div>' +
      '<p class="bolk-note" style="text-align:left;margin:0 0 .35rem">This full link shows once. We keep only its fingerprint, so it cannot be shown again — if it is lost, make a fresh link.</p>' +
      '<div class="bolk-ref-row"><input type="text" id="bolk-grant-link" readonly aria-label="Free digital access link">' +
      '<button type="button" class="bolk-btn small" id="bolk-copy-grant">Copy</button></div>' +
      '<p class="bolk-msg" id="bolk-grant-copy-msg" role="status"></p>';
    var inp = $('bolk-grant-link');
    if (inp) inp.value = GRANT_BASE + token;
    var cp = $('bolk-copy-grant');
    if (cp) cp.addEventListener('click', function () {
      var done = function () { msg('bolk-grant-copy-msg', 'Copied.', 'ok'); };
      if (inp) {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, done);
        else { inp.select(); try { document.execCommand('copy'); } catch (e) {} done(); }
      }
    });
  }
  function renderGrantRows() {
    var list = $('bolk-grant-list');
    if (!list) return;
    if (!lastGrants.length) { list.innerHTML = '<p class="bolk-note" style="text-align:left">No links yet. Make one above.</p>'; return; }
    var h = '';
    lastGrants.forEach(function (g) {
      var st = grantStateWords(g);
      var meta = [];
      if (g.for_email) meta.push('locked to ' + esc(g.for_email));
      if (g.account_email || g.account_name) {
        var acct = (g.account_name ? esc(g.account_name) : '') + (g.account_name && g.account_email ? ' · ' : '') + (g.account_email ? esc(g.account_email) : '');
        meta.push('account: ' + acct);
      }
      if (g.created_at) meta.push('made ' + esc(fmtDate(g.created_at)));
      if (g.claimed_at) meta.push('claimed ' + esc(fmtDate(g.claimed_at)));
      if (g.state === 'offered' && g.link_expires_at) meta.push('link waits until ' + esc(fmtDate(g.link_expires_at)));
      if (g.changed_at && g.changed_at !== g.created_at) meta.push('last change ' + esc(fmtDate(g.changed_at)));
      var acts = '';
      var unclaimed = !g.claimed_at;
      if (g.state === 'offered' || (g.state === 'off' && unclaimed)) {
        acts += '<button type="button" class="bolk-btn small' + (g.state === 'offered' ? '' : ' ghost') + '" data-grant-act="new-link" data-grant="' + esc(g.grant_id) + '">Make a fresh link</button>';
      }
      if (g.state === 'offered' || g.state === 'active') {
        acts += '<button type="button" class="bolk-btn small ghost" data-grant-act="off" data-grant="' + esc(g.grant_id) + '">Switch off</button>';
      }
      if (g.state === 'off' && !unclaimed) {
        acts += '<button type="button" class="bolk-btn small" data-grant-act="on" data-grant="' + esc(g.grant_id) + '">Switch on</button>';
      }
      h += '<div class="bolk-grant-row" data-grant-row="' + esc(g.grant_id) + '">'
        + '<div class="gr-top"><span class="gr-label">' + esc(g.label || 'Untitled link') + '</span>'
        + '<span class="gr-badge ' + st.cls + '">' + esc(st.badge) + '</span></div>'
        + '<div class="gr-meta">' + meta.join(' · ') + '</div>'
        + (acts ? '<div class="gr-acts">' + acts + '</div>' : '')
        + '</div>';
    });
    list.innerHTML = h;
  }
  function ownerGrantsMessage(text, kind) { msg('bolk-grants-msg', text, kind); }
  function loadOwnerGrants() {
    return sb.rpc('owner_grants').then(function (r) {
      if (r.error) {
        lastGrants = []; renderGrantRows();
        ownerGrantsMessage('Could not read the list just now.', 'err'); return;
      }
      lastGrants = r.data || [];
      renderGrantRows();
    }, function () {
      lastGrants = []; renderGrantRows();
      ownerGrantsMessage('Could not read the list just now.', 'err');
    });
  }
  function renderOwnerGrants() {
    var wrap = $('bolk-grants-wrap');
    if (!wrap || $('bolk-grants-box')) return;
    ensureGrantStyle();
    wrap.innerHTML =
      '<details id="bolk-grants-box" class="bolk-dd-sec">'
      + '<summary class="bolk-dd-title">Free digital access</summary>'
      + '<p class="bolk-note" style="text-align:left">Give a family Member-level digital access — all the games, unlimited listens, monthly AI tokens, and Golden Keys. No card, no membership, nothing printed. One link works once, for one account.</p>'
      + '<label for="bolk-grant-label">Name on this link</label>'
      + '<input type="text" id="bolk-grant-label" maxlength="60" placeholder="e.g. Rivka’s family">'
      + '<label for="bolk-grant-email">Their account email (optional)</label>'
      + '<input type="email" id="bolk-grant-email" placeholder="Only this email can use the link">'
      + '<button type="button" class="bolk-btn small" id="bolk-grant-create">Create link</button>'
      + '<p class="bolk-msg" id="bolk-grants-msg" role="status"></p>'
      + '<div id="bolk-grant-fresh" hidden></div>'
      + '<div id="bolk-grant-list"></div>'
      + '</details>';
    $('bolk-grant-create').addEventListener('click', function () {
      var label = ($('bolk-grant-label').value || '').trim();
      var email = ($('bolk-grant-email').value || '').trim();
      if (!label) { ownerGrantsMessage('Give this link a name first — like the family’s name.', 'err'); return; }
      var btn = $('bolk-grant-create');
      btn.disabled = true;
      ownerGrantsMessage('Making the link…');
      sb.rpc('owner_grant_create', { p_label: label, p_email: email || null }).then(function (r) {
        btn.disabled = false;
        if (r.error || !r.data || !r.data.token) { ownerGrantsMessage(grantErr(r.error), 'err'); return; }
        ownerGrantsMessage('Link made. Copy it now.', 'ok');
        showGrantLink(r.data.token);
        $('bolk-grant-label').value = ''; $('bolk-grant-email').value = '';
        loadOwnerGrants();
        loadProfile();
      }, function () { btn.disabled = false; ownerGrantsMessage('Could not make the link just now. Please try again.', 'err'); });
    });
    $('bolk-grant-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-grant-act]');
      if (!b) return;
      var act = b.getAttribute('data-grant-act');
      var id = b.getAttribute('data-grant');
      b.disabled = true;
      if (act === 'new-link') {
        sb.rpc('owner_grant_new_link', { p_grant: id }).then(function (r) {
          if (r.error || !r.data || !r.data.token) { ownerGrantsMessage(grantErr(r.error), 'err'); b.disabled = false; return; }
          ownerGrantsMessage('Fresh link made. The old link stopped working.', 'ok');
          showGrantLink(r.data.token);
          loadOwnerGrants();
        }, function () { b.disabled = false; ownerGrantsMessage('Could not make a fresh link just now. Please try again.', 'err'); });
      } else {
        var on = act === 'on';
        sb.rpc('owner_grant_switch', { p_grant: id, p_on: on }).then(function (r) {
          if (r.error) { b.disabled = false; ownerGrantsMessage(grantErr(r.error), 'err'); return; }
          var st = r.data && r.data.status;
          if (st === 'needs_link') ownerGrantsMessage('This link was never used. Make a fresh link instead.', 'err');
          else if (st === 'has_own_plan') ownerGrantsMessage('They have their own plan now — the grant stays ended.', 'err');
          else if (st === 'already_on') ownerGrantsMessage('They already have another free digital access grant on.', 'err');
          else ownerGrantsMessage(on ? 'Free digital access is on again.' : 'Free digital access is switched off.', 'ok');
          loadOwnerGrants();
          loadProfile();
        }, function () { b.disabled = false; ownerGrantsMessage('Could not change that just now. Please try again.', 'err'); });
      }
    });
    loadOwnerGrants();
  }

  /* Progress comes from the ONE ledger: the server table
     classroom_progress (the record of truth), unioned with this
     device's Classroom cache (localStorage "bolkClassroomSite.v2",
     keyed name|birthDate) for anything not yet synced. The old
     migration seed was DELETED 2026-12-21 — real child data never
     ships in a site file. Stars are DERIVED (1 per completed letter
     activity; a letter with all 5 activities is mastered) — never read
     from the children.stars column, which nothing writes. */
  function ledgerProgress(name, birthDate, serverItems, keyOverride) {
    var key = keyOverride || ((name || '').trim().toLowerCase() + '|' + (birthDate || ''));
    var done = {};
    try {
      var raw = localStorage.getItem('bolkClassroomSite.v2');
      if (raw) {
        var store = JSON.parse(raw);
        var rec = store && store.profiles && store.profiles[key];
        if (rec && rec.done) {
          Object.keys(rec.done).forEach(function (ord) {
            (rec.done[ord] || []).forEach(function (act) {
              if (!done[ord]) done[ord] = {};
              done[ord][act] = true;
            });
          });
        }
      }
    } catch (e) { /* ledger unreadable — fall through with what we have */ }
    /* The server ledger (classroom_progress) — the source that makes
       the parent's numbers match the child's side even when she
       learned in a different browser or on a different device. */
    (serverItems || []).forEach(function (r) {
      var m = /^L:(\d+):(.+)$/.exec(r.item || '');
      if (!m) return;
      if (!done[m[1]]) done[m[1]] = {};
      done[m[1]][m[2]] = true;
    });
    var stars = 0, mastered = 0;
    Object.keys(done).forEach(function (ord) {
      var n = Object.keys(done[ord]).length;
      stars += n;
      if (n >= 5) mastered += 1;
    });
    return { stars: stars, mastered: mastered };
  }

  var _parentEnsured = false;
  function renderChildren(retry) {
    if (!_parentEnsured) {
      _parentEnsured = true;
      /* The parent is a first-class profile (Serg, 2026-12-21): every
         account owns a special child row flagged is_parent, created
         here on first sight; its ledger key is the literal 'parent'. */
      sb.rpc('ensure_parent_profile').then(
        function () { renderChildrenNow(retry); },
        function () { renderChildrenNow(retry); });
      return;
    }
    renderChildrenNow(retry);
  }

  /* Bind the account's profiles (parent + children) into the device
     Classroom store, so the Classroom's switcher and the panel's
     switcher are the same list, keyed the same way. Existing local
     progress records are preserved; only identity fields refresh. */
  function bindProfilesToStore(rows) {
    try {
      var raw = localStorage.getItem('bolkClassroomSite.v2');
      var store = raw ? JSON.parse(raw) : {};
      if (!store.profiles) store.profiles = {};
      /* A removed child keeps the local record (Restore brings it back)
         but leaves the classroom's switcher. Removed rows go first, so a
         child removed and then added again counts as active. */
      rows.forEach(function (k) {
        if (!k.removed_at) return;
        var gone = store.profiles[(k.name || '').trim().toLowerCase() + '|' + (k.birth_date || '')];
        if (gone) gone.removed = true;
      });
      rows.forEach(function (k) {
        if (k.removed_at) return;
        var key = k.is_parent ? 'parent' : ((k.name || '').trim().toLowerCase() + '|' + (k.birth_date || ''));
        var rec = store.profiles[key];
        if (!rec) { rec = { name: k.name || '', birthDate: k.birth_date || '', done: {} }; store.profiles[key] = rec; }
        delete rec.removed;
        rec.name = k.name || rec.name;
        if (k.teacher) rec.teacher = k.teacher;
        if (!k.is_parent) { rec.child = true; rec.birthDate = k.birth_date || ''; if (k.lane) rec.lane = k.lane; }
      });
      /* One Sergey, not two (Serg's phone, 2026-12-21): a legacy
         form-made record carrying the parent's own name is the same
         person as the 'parent' profile — remove the duplicate so the
         switcher never draws him twice. */
      var pRow = null;
      rows.forEach(function (k) { if (k.is_parent) pRow = k; });
      if (pRow) {
        var pn = (pRow.name || '').trim().toLowerCase();
        var childKeys = {}; /* a real child with the parent's name stays */
        rows.forEach(function (k) { if (!k.is_parent) childKeys[(k.name || '').trim().toLowerCase() + '|' + (k.birth_date || '')] = true; });
        Object.keys(store.profiles).forEach(function (key) {
          if (key !== 'parent' && !childKeys[key] && pn && (store.profiles[key].name || '').trim().toLowerCase() === pn) {
            delete store.profiles[key];
            if (store.lastKey === key) store.lastKey = 'parent';
          }
        });
      }
      /* Never manufacture a choice: with no explicit profile tap on this
         device, leave lastKey unset. The Classroom and the family-top
         resolve it at read time (parent's own page by default) instead of
         defaulting to the parent's empty ledger. A removed child's key is
         dropped too. */
      if (store.lastKey && (!store.profiles[store.lastKey] || store.profiles[store.lastKey].removed)) delete store.lastKey;
      localStorage.setItem('bolkClassroomSite.v2', JSON.stringify(store));
    } catch (e) {}
  }
  /* The device's explicit choice only — '' when none was ever made. */
  function explicitProfileKey() {
    try {
      var store = JSON.parse(localStorage.getItem('bolkClassroomSite.v2') || '{}');
      if (store && store.lastKey && store.profiles && store.profiles[store.lastKey]) return store.lastKey;
    } catch (e) {}
    return '';
  }
  /* The parent profile's ledger key is the literal 'parent'. Before that
     profile existed, the parent's own learning could sit in the server
     ledger under his legacy name-key (name|birthdate; birth_date is null
     on the parent row, so the key is usually 'name|'). The local store
     already treats them as one person ("One Sergey, not two"), so every
     parent progress read merges BOTH keys: 'parent' and any key carrying
     the parent's name. Reads only — new writes stay under 'parent'. */
  function isParentLedgerKey(childKey, parentName) {
    var k = childKey || '';
    if (k === 'parent') return true;
    if (!parentName) return false;
    var cut = k.lastIndexOf('|');
    var nm = (cut >= 0 ? k.slice(0, cut) : k).trim().toLowerCase();
    return !!nm && nm === parentName;
  }
  /* Game scores: '' is the account holder (the parent), plus the parent
     key and any legacy name-key. */
  function isParentGameKey(childKey, parentName) {
    if (!childKey) return true;
    return isParentLedgerKey(childKey, parentName);
  }
  /* Switch the active profile for the whole site session on this
     device — no PIN, no re-login: the parent session is already
     verified. The Classroom (if on the page) switches live. */
  var lastLinkByChild = {}, lastKidRows = [], lastParentRow = null;
  function setActiveProfile(key, name, birthDate) {
    try {
      var raw = localStorage.getItem('bolkClassroomSite.v2');
      var store = raw ? JSON.parse(raw) : {};
      if (!store.profiles) store.profiles = {};
      if (!store.profiles[key]) store.profiles[key] = { name: name || '', birthDate: birthDate || '', done: {} };
      store.lastKey = key;
      localStorage.setItem('bolkClassroomSite.v2', JSON.stringify(store));
    } catch (e) {}
    if (window.BOLK_setActiveProfile) { try { window.BOLK_setActiveProfile(key, name, birthDate); } catch (e) {} }
    document.querySelectorAll('[data-switch]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-switch') === key);
    });
    /* Everything switches together (Serg, 2026-12-21): the corner,
       the greeting and the family-top card follow the same tap, and
       a profile whose Golden Key has no PIN yet offers its
       set-your-PIN screen — one PIN per child, the same PIN as her
       key, set once and saved. */
    activeName = name || '';
    syncChrome();
    renderChildren();
    /* Switcher taps only switch (Serg's 2:25 PM exhibit): no PIN prompt
       pops over the Classroom uninvited. PIN setup waits for the
       deliberate tap into that child's management card (Set PIN). */
  }
  /* The Classroom's own picker and the account switcher are ONE switch
     (Serg, 2026-12-24): a name picked in the Classroom goes through this
     same door, so the corner, the panel and the family card all follow. */
  window.BOLK_switchProfile = setActiveProfile;

  /* Family boxes (Serg, 2026-12-23 2:26 PM): every profile — parent first,
     then each child — is a slim one-line strip with a hamburger handle.
     Tap: that one box rolls open; tap again: it rolls shut; opening one
     rolls the others shut. Nothing is open by default. The old layered
     child cards are gone. Golden Key tools live inside the box, never in
     an overlay. */
  var openFamilyBox = null;
  var pendingInline = null;
  function familyKeyOf(k) { return (k.name || '').trim().toLowerCase() + '|' + (k.birth_date || ''); }
  function laneLabel(lane) {
    if (lane === '0-5') return 'Little ones';
    if (lane === '5-12') return 'Ages 5–12';
    if (lane === '12+') return 'Ages 12+';
    return lane || 'Your page';
  }
  function fmtWhen(ts) {
    if (!ts) return '';
    var d = new Date(ts); if (isNaN(d.getTime())) return '';
    var now = new Date();
    if (d.toDateString() === now.toDateString()) return 'today';
    try { return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return ''; }
  }
  function findInlineHost(boxKey) {
    var boxes = document.querySelectorAll('.bolk-fam-box');
    for (var i = 0; i < boxes.length; i++) {
      if (boxes[i].getAttribute('data-fam-box') === boxKey) return boxes[i].querySelector('.kb-inline');
    }
    return null;
  }
  function paintPendingInline() {
    if (!pendingInline || openFamilyBox !== pendingInline.boxKey) return;
    var host = findInlineHost(pendingInline.boxKey);
    if (host) pendingInline.paint(host);
  }
  function setInline(boxKey, paint) {
    pendingInline = { boxKey: boxKey, paint: function (host) { paint(host); } };
    var host = findInlineHost(boxKey);
    if (host) paint(host);
  }
  function updateStickyBar() {
    var bar = $('bolk-sticky-bar');
    if (!bar) return;
    var top = $('bolk-family-top');
    var pn = top ? top.getAttribute('data-parent-name') : '';
    /* The header follows the SELECTED learner (Serg, 2026-12-24 4:26 PM):
       a child's session never sits under the account holder's "your page". */
    var activeKey = (top && top.getAttribute('data-active-key')) || explicitProfileKey() || 'parent';
    var label = firstNameOf(pn) || 'You';
    var who = ' · your page';
    var attr = 'data-fam-parent="1"';
    if (activeKey !== 'parent') {
      var boxes = document.querySelectorAll('.bolk-fam-box');
      for (var i = 0; i < boxes.length; i++) {
        if (boxes[i].getAttribute('data-fam-box') === activeKey) {
          label = boxes[i].getAttribute('data-fam-name') || 'Child';
          var lane = boxes[i].getAttribute('data-fam-lane') || '';
          who = ' · ' + (lane ? laneLabel(lane) : 'their page');
          attr = 'data-fam-active="' + esc(activeKey) + '"';
          break;
        }
      }
    }
    bar.innerHTML = '<button type="button" class="bolk-sticky-parent" ' + attr + '>' + esc(label) + '</button>'
      + '<span class="bolk-sticky-who" id="bolk-sticky-who">' + esc(who) + '</span>';
  }
  function resumeHTML(key, name, birth, rows) {
    var r = null;
    try { if (window.BOLK_resumeFor) r = window.BOLK_resumeFor(key, rows, name, birth); } catch (e) {}
    var attrs = ' data-continue-key="' + esc(key) + '" data-name="' + esc(name || '') + '" data-birth="' + esc(birth || '') + '"';
    if (r) {
      attrs += ' data-continue-order="' + esc(r.order || '') + '" data-continue-step="' + esc(r.step || '') + '"';
      return '<button type="button" class="bolk-fam-continue" data-continue-go="1"' + attrs + '>▶ ' + esc(r.text) + '</button>';
    }
    return '<button type="button" class="bolk-fam-continue" data-continue-go="1"' + attrs + '>▶ Continue in Classroom →</button>';
  }
  function familyBoxHTML(key, k, isSelf, cpByChild, totals, linkByChild, lastByKey) {
    var name = (k.name || '').trim() || (isSelf ? 'You' : 'Child');
    var first = name.split(/\s+/)[0] || name;
    var h = 0; for (var ci = 0; ci < name.length; ci++) h += name.charCodeAt(ci);
    var av = '<span class="bolk-avatar bolk-av' + (h % 5) + '" aria-hidden="true">' + esc(name.charAt(0).toUpperCase() || '?') + '</span>';
    var prog = isSelf
      ? ledgerProgress(k.name, '', cpByChild['parent'], 'parent')
      : ledgerProgress(k.name, k.birth_date, cpByChild[key]);
    var gt = totals[key];
    var last = fmtWhen(lastByKey ? lastByKey[key] : '');
    var laneTxt = isSelf ? 'your page' : laneLabel(k.lane);
    var open = openFamilyBox === key;
    var headBits = ['<strong>' + esc(name) + (isSelf ? ' (you)' : '') + '</strong>'];
    if (laneTxt && String(laneTxt).trim()) headBits.push(esc(laneTxt));
    if (last && String(last).trim()) headBits.push(esc(last));
    var headLine = headBits.join(' · ');
    var body = resumeHTML(key, k.name, isSelf ? '' : (k.birth_date || ''), cpByChild[key]);
    body += '<div class="fam-facts">';
    if (!isSelf) {
      if (k.lane) body += '<span>Level: ' + esc(laneLabel(k.lane)) + '</span>';
      if (k.hebrew_date_text) body += '<span>Hebrew birthday: ' + esc(k.hebrew_date_text) + '</span>';
      if (k.birth_parsha) body += '<span>Birth Parasha: ' + esc(k.birth_parsha) + '</span>';
    }
    body += '<span>⭐ ' + prog.stars + ' stars' + (prog.mastered ? ' · ' + prog.mastered + (prog.mastered === 1 ? ' letter' : ' letters') + ' mastered' : '') + '</span>';
    if (gt) body += '<span>🏆 ' + gt.points + ' game points · ' + gt.games + (gt.games === 1 ? ' game' : ' games') + ' played</span>';
    body += '</div>';
    body += keyControlsHTML(k, linkByChild[k.id] || null, isSelf);
    if (!isSelf) body += '<p style="margin:.55rem 0 0"><button type="button" class="bolk-btn ghost small bolk-child-remove" data-remove-child="' + k.id + '" aria-label="Remove ' + esc(name) + '">Remove ' + esc(first) + '</button></p>';
    return '<div class="bolk-fam-box' + (isSelf ? ' parent' : '') + (open ? ' open' : '') + '" data-fam-box="' + esc(key) + '" data-fam-name="' + esc(first) + '" data-fam-lane="' + esc(isSelf ? '' : (k.lane || '')) + '">'
      + '<button type="button" class="bolk-fam-head" data-family-toggle="' + esc(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
      + av + '<span class="fam-line">' + headLine + '</span><span class="fam-stars">⭐ ' + prog.stars + '</span><span class="bolk-fam-ham" aria-hidden="true">☰</span></button>'
      + '<div class="bolk-fam-body">' + body + '</div></div>';
  }
  function renderFamilyTop(parentRow, kidRows, cpByChild, totals, linkByChild, activeKey, lastByKey, removedKids) {
    var list = $('bolk-children-list');
    if (!list) return;
    var top = $('bolk-family-top');
    if (!top) {
      top = document.createElement('div');
      top.id = 'bolk-family-top';
      var view = list.closest ? list.closest('[data-view="account"]') : null;
      if (view && view.insertBefore) view.insertBefore(top, view.firstChild);
      else list.parentElement.insertBefore(top, list);
    }
    if (list.parentNode && top.parentNode === list.parentNode && top.nextSibling !== list) {
      list.parentNode.insertBefore(list, top.nextSibling);
    }
    var active = activeKey || explicitProfileKey() || 'parent';
    top.setAttribute('data-active-key', active);
    function chipFor(key, name, birth) {
      var nm = (name || '?').trim();
      var h = 0; for (var i = 0; i < nm.length; i++) h += nm.charCodeAt(i);
      return '<button type="button" data-switch="' + esc(key) + '" data-name="' + esc(nm) + '" data-birth="' + esc(birth || '') + '" class="' + (active === key ? 'on' : '') + '">'
        + '<span class="bolk-avatar bolk-av' + (h % 5) + '">' + esc(nm.charAt(0).toUpperCase() || '?') + '</span>'
        + esc(nm.split(/\s+/)[0]) + (key === 'parent' ? ' (you)' : '') + '</button>';
    }
    top.setAttribute('data-parent-name', parentRow ? (parentRow.name || '') : '');
    var html = '<div class="bolk-sticky-bar" id="bolk-sticky-bar"></div>'
      + '<div class="bolk-chips bolk-switch" aria-label="Who is learning — tap to switch">'
      + '<span class="bolk-switch-label">Who’s learning?</span>'
      + (parentRow ? chipFor('parent', parentRow.name, '') : '')
      + kidRows.map(function (k) { return chipFor(familyKeyOf(k), k.name, k.birth_date); }).join('')
      + '</div>'
      + '<div class="bolk-fam-strip" aria-label="Family summary — tap a line to open its box">'
      + (parentRow ? familyBoxHTML('parent', parentRow, true, cpByChild, totals, linkByChild, lastByKey) : '')
      + kidRows.map(function (k) { return familyBoxHTML(familyKeyOf(k), k, false, cpByChild, totals, linkByChild, lastByKey); }).join('')
      + '</div>';
    top.innerHTML = html;
    var removedHTML = (removedKids && removedKids.length && typeof removedKidsHTML === 'function') ? removedKidsHTML(removedKids) : '';
    if (!kidRows.length) {
      list.innerHTML = '<p class="bolk-note" style="text-align:left">No children added yet.</p>' + progressDoorHTML() + removedHTML;
    } else {
      list.innerHTML = progressDoorHTML() + removedHTML;
    }
    var activeRow = null, activeIsParent = false;
    if (parentRow && active === 'parent') { activeRow = parentRow; activeIsParent = true; }
    if (!activeRow) {
      kidRows.forEach(function (k) { if (familyKeyOf(k) === active) activeRow = k; });
    }
    if (!activeRow && parentRow) { activeRow = parentRow; activeIsParent = true; }
    if (activeRow) {
      activeName = activeRow.name || activeName;
      setCorner();
    }
    updateStickyBar();
    paintPendingInline();
  }

  /* Recently removed children (2026-12-23): removal keeps the record for
     30 days, restorable with one tap. Their paid books never leave Your
     Books — the books list reads by account, not by the child row, and
     the database never cascades a child delete onto a book. */
  function removedKidsHTML(removedKids) {
    if (!removedKids || !removedKids.length) return '';
    var rows = removedKids.map(function (k) {
      var until = '';
      try {
        var t = new Date(k.removed_at).getTime() + 30 * 864e5;
        until = ' · restorable until ' + new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      } catch (e) {}
      return '<div class="bolk-row" data-removed-child="' + esc(k.id) + '"><span><strong>' + esc(k.name) + '</strong>' + esc(until) + '</span>'
        + '<button type="button" class="bolk-btn small" data-restore-child="' + esc(k.id) + '">↩ Restore</button></div>';
    }).join('');
    return '<div class="bolk-dd-sec" id="bolk-removed-children">'
      + '<p class="bolk-note" style="text-align:left">Recently removed — kept for 30 days. Tap Restore to bring them back.</p>'
      + rows + '</div>';
  }

  function renderChildrenNow(retry) {
    Promise.all([
      sb.from('children').select('*').eq('parent_id', state.user.id).order('created_at'),
      sb.from('game_scores').select('child_key,best_points,last_played_at').eq('profile_id', state.user.id),
      sb.from('child_links').select('id,child_id,revoked,last_used_at,rooms,pin_hash').eq('parent_id', state.user.id),
      sb.rpc('classroom_pull_all').then(function (x) { return x; }, function () { return { data: null }; })
    ]).then(function (res) {
        var r = res[0], scores = (res[1] && res[1].data) || [];
        var cpRows = (res[3] && res[3].data) || [];
        var cpByChild = {};
        cpRows.forEach(function (row) {
          if (!cpByChild[row.child_key]) cpByChild[row.child_key] = [];
          cpByChild[row.child_key].push(row);
        });
        var links = (res[2] && res[2].data) || [];
        var linkByChild = {};
        links.forEach(function (L) { linkByChild[L.child_id] = L; });
        lastLinkByChild = linkByChild;
        var totals = {};
        var lastByKey = {};
        scores.forEach(function (s) {
          if (!totals[s.child_key]) totals[s.child_key] = { points: 0, games: 0 };
          totals[s.child_key].points += s.best_points;
          totals[s.child_key].games += 1;
          if (s.last_played_at && (!lastByKey[s.child_key] || String(s.last_played_at) > String(lastByKey[s.child_key]))) lastByKey[s.child_key] = s.last_played_at;
        });
        cpRows.forEach(function (row) {
          var d = row.done_on || '';
          if (d && (!lastByKey[row.child_key] || String(d) > String(lastByKey[row.child_key]))) lastByKey[row.child_key] = d;
        });
        var list = $('bolk-children-list');
        var parentRow = null, kidRows = [], removedKids = [];
        (r.data || []).forEach(function (k) {
          if (k.is_parent) parentRow = k;
          else if (k.removed_at) {
            /* Past 30 days Restore is refused, so the row is not offered. */
            if (new Date(k.removed_at).getTime() + 30 * 864e5 > Date.now()) removedKids.push(k);
          }
          else kidRows.push(k);
        });
        lastKidRows = kidRows; lastParentRow = parentRow;
        if (!r.error && r.data) {
          bindProfilesToStore(r.data);
          /* Active child's teacher may have changed on the server: tell
             the classroom to re-render the helper at once. */
          try {
            var ak = explicitProfileKey();
            var stT = JSON.parse(localStorage.getItem('bolkClassroomSite.v2') || '{}');
            var tt = stT && stT.profiles && stT.profiles[ak] ? stT.profiles[ak].teacher : '';
            if (tt) window.dispatchEvent(new CustomEvent('bolk-teacher-change', { detail: { key: ak, teacher: tt } }));
          } catch (e) {}
        }
        /* One Sergey, not two (B''): the parent's own progress reads cover
           BOTH ledger keys — 'parent' and his legacy name-key — and his
           game scores merge the account-holder '' key and name-key too. */
        if (parentRow) {
          var pn = (parentRow.name || '').trim().toLowerCase();
          /* A child may carry the parent's name: a key that belongs to a
             child row (active or removed) is never the parent's. */
          var childKeys = {};
          (r.data || []).forEach(function (k) { if (!k.is_parent) childKeys[familyKeyOf(k)] = true; });
          cpRows.forEach(function (row) {
            if (row.child_key !== 'parent' && !childKeys[row.child_key] && isParentLedgerKey(row.child_key, pn)) {
              if (!cpByChild['parent']) cpByChild['parent'] = [];
              cpByChild['parent'].push(row);
            }
          });
          Object.keys(lastByKey).forEach(function (lk) {
            if (lk !== 'parent' && !childKeys[lk] && isParentLedgerKey(lk, pn)) {
              if (!lastByKey['parent'] || String(lastByKey[lk]) > String(lastByKey['parent'])) lastByKey['parent'] = lastByKey[lk];
            }
          });
          var pTotals = { points: 0, games: 0 };
          Object.keys(totals).forEach(function (tk) {
            if (!childKeys[tk] && isParentGameKey(tk, pn)) { pTotals.points += totals[tk].points; pTotals.games += totals[tk].games; delete totals[tk]; }
          });
          if (pTotals.games) totals['parent'] = pTotals;
        }
        /* Default identity = HIS OWN NAME (Serg's 2:24 PM correction):
           with no explicit switch on this device, the parent lands on his
           own profile ('parent') and his own progress, zero taps. A
           deliberate tap on a child is his choice and persists. The
           device store is not written — the default stays read-time. */
        var explicitKey = explicitProfileKey();
        var resolvedKey = explicitKey || 'parent';
        if (!explicitKey && window.BOLK_applyDefaultProfile) {
          try { window.BOLK_applyDefaultProfile('parent'); } catch (e) {}
        }
        if (!list) return;
        if (r.error || !kidRows.length) {
          /* A load that failed — or raced the session restore (e.g.
             right after a password-reset return) — must never pose as
             an empty family. Retry once quietly; only a second empty
             answer may say "No children added yet", and an error gets
             an honest message with a retry button. */
          if (!retry) { setTimeout(function () { renderChildren(true); }, 1200); if (r.error) list.innerHTML = '<p class="bolk-note" style="text-align:left">Loading your children…</p>'; return; }
          if (r.error) {
            list.innerHTML = '<p class="bolk-note" style="text-align:left">⚠️ We could not load your children just now.</p>'
              + '<p style="text-align:left"><button type="button" class="bolk-btn" id="bolk-children-retry" style="width:auto;padding:.5rem 1.1rem">↻ Try again</button></p>';
            var rb = $('bolk-children-retry');
            if (rb) rb.addEventListener('click', function () { renderChildren(); });
            return;
          }
          renderFamilyTop(parentRow, [], cpByChild, totals, linkByChild, resolvedKey, lastByKey, removedKids);
          wireKidKeys();
          wireProgressDoor();
          return;
        }
        renderFamilyTop(parentRow, kidRows, cpByChild, totals, linkByChild, resolvedKey, lastByKey, removedKids);
        wireKidKeys();
        wireProgressDoor();
      });
  }

  /* ----- Golden Key (kid entry links, 2026-12-21) -----
     Per child: her own key (link/QR + her PIN). The generation flow
     lives here in her panel block: choose rooms -> create -> the QR
     pops up on this page for her to scan. The raw token is shown ONCE
     (only its hash is stored), so re-showing means reissuing. */
  var KID_ROOMS = [
    ['classroom', '✏️ Classroom'], ['games', '🧩 Games'], ['coloring', '🎨 Coloring'],
    ['birthday', '🎂 Birthday door'], ['listen', '🎧 Listen & Watch'], ['books', '📚 Books'],
    ['scroll', '📜 Parasha scroll'], ['growth', '🌟 My Stars'], ['barmitzvah', '🕎 Bar Mitzvah room']
  ];
  function kidRoomsFor(lane) {
    return KID_ROOMS.filter(function (rm) { return rm[0] !== 'barmitzvah' || lane === '12+'; });
  }
  function keyControlsHTML(k, L, isSelf) {
    var first = esc((k.name || '').split(/\s+/)[0] || 'Your child');
    var poss = isSelf ? 'Your' : first + '’s';
    var she = isSelf ? 'you' : 'she';
    var herObj = isSelf ? 'your' : 'her';
    var h = '<div class="bolk-keybox" data-keybox="' + k.id + '" data-firstname="' + first + '"' + (isSelf ? ' data-self="1"' : '') + '>';
    h += '<div class="kb-title">🔑 ' + poss + ' Golden Key</div>';
    var curT = (k.teacher === 'rebecca') ? 'rebecca' : 'menachem';
    h += '<div class="kb-teacher"><span>Who teaches ' + (isSelf ? 'you' : first) + '?</span>'
      + '<button type="button" data-teacher="menachem" data-child="' + k.id + '"' + (curT === 'menachem' ? ' class="on"' : '') + '>Menachem</button>'
      + '<button type="button" data-teacher="rebecca" data-child="' + k.id + '"' + (curT === 'rebecca' ? ' class="on"' : '') + '>Rebecca</button></div>';
    if (!L) {
      h += '<div class="kb-state">No key yet. Make one and ' + (isSelf ? 'you get your own door — your rooms only, opened by your own PIN.' : first + ' gets her own door — her rooms only, opened by her own PIN.') + '</div>';
      h += '<div class="kb-actions"><button type="button" data-keyact="make" data-child="' + k.id + '" data-lane="' + esc(k.lane || '') + '">🔑 Make ' + herObj + ' Golden Key</button></div>';
    } else {
      var st = L.revoked ? 'Off — the key does not open anything.'
        : ('On · PIN: ' + (L.pin_hash ? 'set by ' + (isSelf ? 'you' : first) : 'not set yet — ' + she + ' choose' + (isSelf ? '' : 's') + ' it on first open')
           + ' · Last used: ' + (L.last_used_at ? new Date(L.last_used_at).toLocaleDateString() : 'never'));
      h += '<div class="kb-state">' + st + '</div>';
      h += '<div class="kb-rooms" role="group" aria-label="Her rooms">'
        + kidRoomsFor(k.lane).map(function (rm) {
            var on = !L.rooms || L.rooms[rm[0]] !== false;
            return '<label><input type="checkbox" data-room="' + rm[0] + '" data-link="' + L.id + '"' + (on ? ' checked' : '') + (L.revoked ? ' disabled' : '') + '> ' + rm[1] + '</label>';
          }).join('')
        + '<label><input type="checkbox" data-room="speakers" data-link="' + L.id + '"' + ((!L.rooms || L.rooms.speakers !== false) ? ' checked' : '') + (L.revoked ? ' disabled' : '') + '> 🔊 Speakers</label>'
        + '</div>';
      h += '<div class="kb-actions">'
        + (!L.pin_hash && !L.revoked ? '<button type="button" data-keyact="setpin" data-link="' + L.id + '">Set ' + herObj + ' PIN</button>' : '')
        + '<button type="button" data-keyact="reissue" data-link="' + L.id + '" data-child="' + k.id + '">' + (L.revoked ? 'Turn on — make a new key' : 'Show a new key (QR)') + '</button>'
        + (L.revoked ? '' : '<button type="button" data-keyact="resetpin" data-link="' + L.id + '">Reset ' + herObj + ' PIN</button>'
        + '<button type="button" class="warn" data-keyact="revoke" data-link="' + L.id + '">Turn the key off</button>')
        + '</div>';
      h += '<div class="kb-state" style="margin-top:.35rem">A new key replaces the old one — the old QR/link stops working. ' + (isSelf ? 'Your' : 'Her') + ' PIN stays the same unless you reset it.</div>';
    }
    h += '<div class="kb-inline"></div>';
    return h + '</div>';
  }

  function showKeySetup(childId, firstName, lane, isSelf, boxKey) {
    setInline(boxKey, function (host) {
      host.innerHTML = '<div class="kp-card">'
        + '<div style="font-size:2rem">🔑</div>'
        + '<h3 style="font-weight:900;margin:.3rem 0">Make ' + (isSelf ? 'your' : esc(firstName) + '’s') + ' Golden Key</h3>'
        + '<p style="line-height:1.55">Choose ' + (isSelf ? 'your' : 'her') + ' rooms — only these doors will exist on ' + (isSelf ? 'your' : 'her') + ' key. You can change them any time from ' + (isSelf ? 'your' : 'her') + ' panel.</p>'
        + '<div style="text-align:left;margin:.8rem 0;display:grid;grid-template-columns:1fr 1fr;gap:.4rem .8rem">'
        + kidRoomsFor(lane).map(function (rm) {
            return '<label style="font-weight:700;display:flex;gap:.35rem;align-items:center"><input type="checkbox" data-setup-room="' + rm[0] + '" checked> ' + rm[1] + '</label>';
          }).join('')
        + '<label style="font-weight:700;display:flex;gap:.35rem;align-items:center;margin-top:.55rem"><input type="checkbox" data-setup-room="speakers" checked> 🔊 Speaker buttons — read labels aloud (turn off if ' + (isSelf ? 'you read' : 'she reads') + ' on ' + (isSelf ? 'your' : 'her') + ' own)</label>'
        + '</div>'
        + '<p style="display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap"><button type="button" class="bolk-btn" id="kpCreate">🔑 Create the key</button>'
        + '<button type="button" class="bolk-btn ghost" id="kpCancel">Not now</button></p>'
        + '</div>';
      var cancel = host.querySelector('#kpCancel');
      if (cancel) cancel.addEventListener('click', function () { closeKeyPop(boxKey); });
      var create = host.querySelector('#kpCreate');
      if (create) create.addEventListener('click', function () {
        var rooms = {};
        host.querySelectorAll('[data-setup-room]').forEach(function (x) { rooms[x.getAttribute('data-setup-room')] = x.checked; });
        sb.rpc('kid_create_link', { p_child_id: childId, p_rooms: rooms }).then(function (r) {
          if (r.error) { alert('Could not make the key: ' + r.error.message); return; }
          showKeyPop(firstName, r.data.token, isSelf, boxKey);
          renderChildren();
        });
      });
    });
  }

  /* One PIN per child (Serg, 2026-12-21): the PIN set here IS her
     Golden Key PIN — one PIN per child, the same one opens her key.
     Born inside her box: it never overlays the Classroom. */
  function showPinPop(link, first, isSelf, boxKey) {
    setInline(boxKey, function (host) {
      host.innerHTML = '<div class="kp-card">'
        + '<div style="font-size:2rem">🔢</div>'
        + '<h3 style="font-weight:900;margin:.3rem 0">Set ' + (isSelf ? 'your' : esc(first || 'her') + '’s') + ' PIN</h3>'
        + '<p style="line-height:1.55">One PIN for ' + (isSelf ? 'you' : esc(first || 'her')) + ' — the same 4 numbers open ' + (isSelf ? 'your' : 'her') + ' Golden Key every time. Choose them together, and ' + (isSelf ? 'you are' : 'she is') + ' set — no second PIN anywhere.</p>'
        + '<div style="display:grid;gap:.55rem;max-width:260px;margin:.8rem auto;text-align:left">'
        + '<label style="font-weight:700">Choose 4 numbers<input id="kpPin1" inputmode="numeric" autocomplete="off" maxlength="4" style="width:100%;margin-top:.25rem;padding:.55rem .7rem;border:1.5px solid rgba(184,134,11,.45);border-radius:10px;font-size:1.15rem;letter-spacing:.35em;text-align:center"></label>'
        + '<label style="font-weight:700">Type them again<input id="kpPin2" inputmode="numeric" autocomplete="off" maxlength="4" style="width:100%;margin-top:.25rem;padding:.55rem .7rem;border:1.5px solid rgba(184,134,11,.45);border-radius:10px;font-size:1.15rem;letter-spacing:.35em;text-align:center"></label>'
        + '</div>'
        + '<p id="kpPinMsg" role="status" style="min-height:1.3em;font-weight:700"></p>'
        + '<p style="display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap"><button type="button" class="bolk-btn" id="kpPinSave">Save the PIN</button>'
        + '<button type="button" class="bolk-btn ghost" id="kpPinCancel">Not now</button></p>'
        + '</div>';
      var cancel = host.querySelector('#kpPinCancel');
      if (cancel) cancel.addEventListener('click', function () { closeKeyPop(boxKey); });
      var save = host.querySelector('#kpPinSave');
      if (save) save.addEventListener('click', function () {
        var p1 = (host.querySelector('#kpPin1').value || '').trim(), p2 = (host.querySelector('#kpPin2').value || '').trim();
        var m = host.querySelector('#kpPinMsg');
        if (!/^\d{4}$/.test(p1)) { m.textContent = 'The PIN is exactly 4 numbers.'; return; }
        if (p1 !== p2) { m.textContent = 'The two tries do not match — type them again.'; return; }
        m.textContent = 'Saving…';
        sb.rpc('kid_set_pin', { p_link_id: link.id, p_pin: p1 }).then(function (r) {
          if (r.error) { m.textContent = 'Could not save the PIN: ' + r.error.message; return; }
          closeKeyPop(boxKey);
          renderChildren();
        });
      });
    });
  }

  var _qrLoaded = false;
  function loadQR(cb) {
    if (window.qrcode) { cb(); return; }
    if (_qrLoaded) { setTimeout(function () { loadQR(cb); }, 120); return; }
    _qrLoaded = true;
    var sc = document.createElement('script');
    sc.src = 'qrcode.js'; sc.onload = cb; sc.onerror = cb;
    document.head.appendChild(sc);
  }
  function closeKeyPop(boxKey) {
    if (boxKey) {
      if (pendingInline && pendingInline.boxKey === boxKey) pendingInline = null;
      var host = findInlineHost(boxKey);
      if (host) host.innerHTML = '';
    } else {
      pendingInline = null;
      document.querySelectorAll('.kb-inline').forEach(function (h) { h.innerHTML = ''; });
    }
  }
  function showKeyPop(childName, token, isSelf, boxKey) {
    var url = 'https://bookoflifekids.com/kid.html?t=' + token;
    setInline(boxKey, function (host) {
      host.innerHTML = '<div class="kp-card">'
        + '<div style="font-size:2rem">🔑</div>'
        + '<h3 style="font-weight:900;margin:.3rem 0">' + (isSelf ? 'Your' : esc(childName) + '’s') + ' Golden Key</h3>'
        + '<p style="line-height:1.55">' + (isSelf ? 'Hold your phone or tablet up to this code — it opens your PIN pad. First time, you choose your own 4-number PIN.' : 'Hold her phone or tablet up to this code — it opens her PIN pad. First time, she chooses her own 4-number PIN with you beside her.') + '</p>'
        + '<div class="kp-qr" id="kpQr"></div>'
        + '<div class="kp-link">' + esc(url) + '</div>'
        + '<p style="display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap"><button type="button" class="bolk-btn" id="kpCopy">📋 Copy the link</button>'
        + '<button type="button" class="bolk-btn ghost" id="kpDone">Done</button></p>'
        + '<p class="bolk-note">This key is shown once — if you lose it, make a new one from ' + (isSelf ? 'your' : 'her') + ' panel (the old one stops working).</p>'
        + '</div>';
      loadQR(function () {
        var box = host.querySelector('#kpQr');
        if (box && window.qrcode) {
          try {
            var qr = window.qrcode(0, 'M');
            qr.addData(url); qr.make();
            box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 10, scalable: true });
          } catch (e) { box.textContent = ''; }
        }
      });
      var done = host.querySelector('#kpDone');
      if (done) done.addEventListener('click', function () { closeKeyPop(boxKey); });
      var copy = host.querySelector('#kpCopy');
      if (copy) copy.addEventListener('click', function () {
        var ok = function () { copy.textContent = '✓ Copied'; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, ok);
        else ok();
      });
    });
  }

  var _kidWired = false;
  function wireKidKeys() {
    if (_kidWired) return; _kidWired = true;
    document.addEventListener('click', function (ev) {
      var fam = ev.target.closest ? ev.target.closest('[data-family-toggle]') : null;
      if (fam) {
        var boxKey = fam.getAttribute('data-family-toggle');
        var willOpen = openFamilyBox !== boxKey;
        openFamilyBox = willOpen ? boxKey : null;
        if (!willOpen || !pendingInline || pendingInline.boxKey !== boxKey) pendingInline = null;
        document.querySelectorAll('.bolk-fam-box').forEach(function (bx) {
          var on = willOpen && bx.getAttribute('data-fam-box') === boxKey;
          bx.classList.toggle('open', on);
          var hd = bx.querySelector('.bolk-fam-head');
          if (hd) hd.setAttribute('aria-expanded', on ? 'true' : 'false');
        });
        updateStickyBar();
        return;
      }
      var famActive = ev.target.closest ? ev.target.closest('[data-fam-active]') : null;
      if (famActive) {
        var ak = famActive.getAttribute('data-fam-active');
        openFamilyBox = ak;
        pendingInline = null;
        document.querySelectorAll('.bolk-fam-box').forEach(function (bx) {
          var on = bx.getAttribute('data-fam-box') === ak;
          bx.classList.toggle('open', on);
          var hd = bx.querySelector('.bolk-fam-head');
          if (hd) hd.setAttribute('aria-expanded', on ? 'true' : 'false');
          if (on && bx.scrollIntoView) bx.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        updateStickyBar();
        return;
      }
      var famParent = ev.target.closest ? ev.target.closest('[data-fam-parent]') : null;
      if (famParent) {
        openFamilyBox = 'parent';
        pendingInline = null;
        setActiveProfile('parent');
        return;
      }
      var cont = ev.target.closest ? ev.target.closest('[data-continue-go]') : null;
      if (cont) {
        var ck = cont.getAttribute('data-continue-key');
        var ord = cont.getAttribute('data-continue-order');
        var stp = cont.getAttribute('data-continue-step');
        setActiveProfile(ck, cont.getAttribute('data-name'), cont.getAttribute('data-birth'));
        if (ord && window.BOLK_openLesson && /classroom/i.test(window.location.pathname)) {
          closePanel();
          window.BOLK_openLesson(Number(ord), stp);
        } else {
          window.location.href = 'classroom.html';
        }
        return;
      }
      var sw = ev.target.closest ? ev.target.closest('[data-switch]') : null;
      if (sw) {
        setActiveProfile(sw.getAttribute('data-switch'), sw.getAttribute('data-name'), sw.getAttribute('data-birth'));
        return;
      }
      var chip = ev.target.closest ? ev.target.closest('[data-chip]') : null;
      if (chip) {
        var row = document.getElementById('bolk-child-' + chip.getAttribute('data-chip'));
        if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.style.outline = '3px solid #b8860b'; setTimeout(function () { row.style.outline = ''; }, 1600); }
        return;
      }
      var b = ev.target.closest ? ev.target.closest('[data-keyact]') : null;
      if (!b) return;
      var act = b.getAttribute('data-keyact');
      if (act === 'make') {
        var kb = b.closest('.bolk-keybox');
        var box0 = kb ? kb.closest('.bolk-fam-box') : null;
        showKeySetup(b.getAttribute('data-child'), kb ? kb.getAttribute('data-firstname') : 'Your child', b.getAttribute('data-lane') || '', !!(kb && kb.getAttribute('data-self')), box0 ? box0.getAttribute('data-fam-box') : '');
      } else if (act === 'reissue') {
        var kb2 = b.closest('.bolk-keybox');
        var box2 = kb2 ? kb2.closest('.bolk-fam-box') : null;
        sb.rpc('kid_reissue', { p_link_id: b.getAttribute('data-link') }).then(function (r) {
          if (r.error) { alert('Could not make a new key: ' + r.error.message); return; }
          showKeyPop(kb2 ? kb2.getAttribute('data-firstname') : 'Your child', r.data.token, !!(kb2 && kb2.getAttribute('data-self')), box2 ? box2.getAttribute('data-fam-box') : '');
          renderChildren();
        });
      } else if (act === 'setpin') {
        var kb3 = b.closest('.bolk-keybox');
        var box3 = kb3 ? kb3.closest('.bolk-fam-box') : null;
        showPinPop({ id: b.getAttribute('data-link') }, kb3 ? kb3.getAttribute('data-firstname') : 'Your child', !!(kb3 && kb3.getAttribute('data-self')), box3 ? box3.getAttribute('data-fam-box') : '');
      } else if (act === 'resetpin') {
        sb.rpc('kid_reset_pin', { p_link_id: b.getAttribute('data-link') }).then(function (r) {
          if (r.error) { alert('Could not reset the PIN: ' + r.error.message); return; }
          renderChildren();
        });
      } else if (act === 'revoke') {
        sb.rpc('kid_revoke', { p_link_id: b.getAttribute('data-link') }).then(function (r) {
          if (r.error) { alert('Could not turn the key off: ' + r.error.message); return; }
          renderChildren();
        });
      }
    });
    document.addEventListener('change', function (ev) {
      var cb = ev.target.closest ? ev.target.closest('[data-room][data-link]') : null;
      if (!cb) return;
      var box = cb.closest('.bolk-keybox');
      var rooms = {};
      box.querySelectorAll('[data-room]').forEach(function (x) { rooms[x.getAttribute('data-room')] = x.checked; });
      sb.rpc('kid_set_rooms', { p_link_id: cb.getAttribute('data-link'), p_rooms: rooms }).then(function (r) {
        if (r.error) alert('Could not save her rooms: ' + r.error.message);
      });
    });
  }

  document.addEventListener('click', function (ev) {
    var tb = ev.target.closest ? ev.target.closest('[data-teacher][data-child]') : null;
    if (!tb) return;
    var childId = tb.getAttribute('data-child');
    var teacher = tb.getAttribute('data-teacher') === 'rebecca' ? 'rebecca' : 'menachem';
    var row = null;
    if (lastParentRow && String(lastParentRow.id) === String(childId)) row = lastParentRow;
    lastKidRows.forEach(function (k) { if (String(k.id) === String(childId)) row = k; });
    var key = row ? (row.is_parent ? 'parent' : ((row.name || '').trim().toLowerCase() + '|' + (row.birth_date || ''))) : '';
    var prev = row ? row.teacher : '';
    function paintStore(t) {
      if (!key) return;
      try {
        var raw = localStorage.getItem('bolkClassroomSite.v2');
        var st = raw ? JSON.parse(raw) : {};
        if (!st.profiles) st.profiles = {};
        if (!st.profiles[key]) st.profiles[key] = { name: row.name || '', birthDate: row.birth_date || '', done: {} };
        st.profiles[key].teacher = t;
        localStorage.setItem('bolkClassroomSite.v2', JSON.stringify(st));
      } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('bolk-teacher-change', { detail: { key: key, teacher: t } })); } catch (e) {}
    }
    function paintButtons(t) {
      var box = tb.parentElement;
      if (!box) return;
      box.querySelectorAll('[data-teacher]').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-teacher') === t);
      });
    }
    /* Immediate re-render (2026-12-22): the face, name and soon-to-play
       clip switch with the tap; the server save follows. */
    if (row) row.teacher = teacher;
    paintStore(teacher);
    paintButtons(teacher);
    sb.rpc('set_child_teacher', { p_child_id: childId, p_teacher: teacher }).then(function (r) {
      if (r.error) {
        alert('Could not save the teacher: ' + r.error.message);
        if (row) row.teacher = prev;
        paintStore(prev || 'menachem');
        paintButtons(prev || 'menachem');
        return;
      }
      renderChildren();
    });
  });

  $('bolk-child-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var birth = $('bolk-child-birth').value || null;
    var sunset = $('bolk-child-sunset').checked;
    var row = {
      parent_id: state.user.id,
      name: $('bolk-child-name').value.trim(),
      lane: $('bolk-child-lane').value,
      teacher: ($('bolk-child-teacher') ? $('bolk-child-teacher').value : 'menachem'),
      birth_date: birth,
      born_after_sunset: sunset,
      hebrew_date_text: birth ? hebrewText(birth, sunset) : null
    };
    if (!row.name) return;
    sb.from('children').insert(row).then(function (r) {
      if (r.error) { msg('bolk-account-msg', r.error.message, 'err'); return; }
      $('bolk-child-name').value = ''; $('bolk-child-birth').value = '';
      $('bolk-child-sunset').checked = false; laneTouched = false;
      msg('bolk-account-msg', 'Added — private to your family.', 'ok');
      renderChildren();
    });
  });

  /* Every sign-out ends in a page reload (2026-12-24), so nothing the
     last family saw (names, referral link, children, gifts) can reach
     the next family that signs in on this browser. */
  var loggingOut = false;
  $('bolk-logout').addEventListener('click', function () {
    loggingOut = true; /* reload below, after the device stores are wiped */
    sb.auth.signOut().then(function () {
      state.user = null; state.profile = null; state.membership = null;
      state.kidsPitchDone = false; state.kidsPitchPending = false;
      /* No learner survives a logout (privacy rule): wipe the
         classroom/words device stores, and on the Classroom page
         reload so the picker falls straight to the login gate. */
      try {
        localStorage.removeItem('bolkClassroomSite.v2');
        localStorage.removeItem('bolkClassroomWords.v1');
        /* The feeling-law marker described the account that just
           left — it goes too, so the next account on this browser
           is greeted (or silently recorded) on its own record. */
        localStorage.removeItem(WELCOME_KEY);
      } catch (e) {}
      /* And no membership marking survives it either (Wave-2 fix):
         "This is you" badges, the welcome strip, the toast — cleared
         here; the membership page's calculator follows via the
         SIGNED_OUT reload in onAuthStateChange below. */
      clearMembershipMarking();
      setCorner(); closePanel();
      window.location.reload();
    });
  });

  /* ==========================================================================
     MEMBERSHIP BUILD (2026-12-21) — the account DROPDOWN, the liquid
     meter, gifts, referrals, and the feeling-law welcome. The settled
     tiers: Sprout 🌿 (free) / Rising Star ⭐ (Member) / The Library 📚
     (Member Plus). All money moves through the create-checkout Edge
     Function — the server recomputes every price; this file only
     carries the click. Every RPC below fails SOFT: until the
     membership schema is applied, the new sections simply stay
     hidden and the account works exactly as before.
     ========================================================================== */

  /* Referral capture (Meter Plan Slice 1, 2026-12-22): a personal
     link (?ref=<profile uuid>) is stashed on arrival on any page in
     localStorage AND a 30-day first-party cookie (bolk_ref). A new
     account may also type a friend's code in the signup form. The
     stash is attached once the new account exists and its email is
     verified (attach_referral's own gate), and only cleared on a
     clean answer, so an early attempt never loses the referral. */
  var REF_MAX_AGE = 30 * 86400; /* 30 days, in seconds */
  function parseRefCode(raw) {
    if (!raw) return null;
    raw = String(raw).trim();
    var m = /[?&]ref=([^&#\s]+)/.exec(raw);
    if (m) { try { raw = decodeURIComponent(m[1]); } catch (e) { raw = m[1]; } }
    raw = raw.trim();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
  }
  function setRefStash(ref) {
    ref = parseRefCode(ref);
    if (!ref) return false;
    try { localStorage.setItem('bolk_ref', ref); } catch (e) {}
    try {
      var sec = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = 'bolk_ref=' + encodeURIComponent(ref) +
        '; Max-Age=' + REF_MAX_AGE + '; Path=/; SameSite=Lax' + sec;
    } catch (e) {}
    return true;
  }
  function getRefStash() {
    var ref = null;
    try { ref = localStorage.getItem('bolk_ref'); } catch (e) {}
    if (!ref) {
      try {
        var m = document.cookie.match(/(?:^|;\s*)bolk_ref=([^;]+)/);
        if (m) ref = decodeURIComponent(m[1]);
      } catch (e) {}
    }
    return parseRefCode(ref);
  }
  function clearRefStash() {
    try { localStorage.removeItem('bolk_ref'); } catch (e) {}
    try {
      var sec = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = 'bolk_ref=; Max-Age=0; Path=/; SameSite=Lax' + sec;
    } catch (e) {}
  }
  try {
    var refParam = parseRefCode(new URLSearchParams(window.location.search).get('ref'));
    if (refParam) setRefStash(refParam);
  } catch (e) {}

  /* Free digital access links (2026-12-23): the link is
     membership.html#free=<token>. It travels exactly like bolk_ref: stashed
     on arrival in localStorage and a 30-day first-party cookie (bolk_free),
     carried in the account metadata at signup so confirming the email on
     another device keeps it, then claimed once by a verified signed-in
     account. The token is never put in a query string. */
  function parseFreeToken(raw) {
    if (!raw) return null;
    raw = String(raw).trim();
    try { raw = decodeURIComponent(raw); } catch (e) {}
    return /^[0-9a-f]{64}$/i.test(raw) ? raw.toLowerCase() : null;
  }
  function setFreeStash(tok) {
    tok = parseFreeToken(tok);
    if (!tok) return false;
    try { localStorage.setItem('bolk_free', tok); } catch (e) {}
    try {
      var sec = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = 'bolk_free=' + encodeURIComponent(tok) +
        '; Max-Age=' + REF_MAX_AGE + '; Path=/; SameSite=Lax' + sec;
    } catch (e) {}
    return true;
  }
  function getFreeStash() {
    var tok = null;
    try { tok = localStorage.getItem('bolk_free'); } catch (e) {}
    if (!tok) {
      try {
        var m = document.cookie.match(/(?:^|;\s*)bolk_free=([^;]+)/);
        if (m) tok = decodeURIComponent(m[1]);
      } catch (e) {}
    }
    return parseFreeToken(tok);
  }
  function clearFreeStash() {
    try { localStorage.removeItem('bolk_free'); } catch (e) {}
    try {
      var sec = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = 'bolk_free=; Max-Age=0; Path=/; SameSite=Lax' + sec;
    } catch (e) {}
  }
  function freeTokenFromHash() {
    try {
      var m = /(?:^#|[#&])free=([^&]+)/.exec(window.location.hash || '');
      if (m) return parseFreeToken(m[1]);
    } catch (e) {}
    return null;
  }
  function stampFreeFromHash() {
    var tok = freeTokenFromHash();
    if (tok) setFreeStash(tok);
    return tok;
  }
  try { stampFreeFromHash(); } catch (e) {}
  window.addEventListener('hashchange', function () { try { stampFreeFromHash(); } catch (e) {} });
  function freeDoneKey() {
    return state.user && state.user.id ? 'bolk_free_done_' + state.user.id : null;
  }
  function freeClaimDone() {
    var k = freeDoneKey();
    if (!k) return false;
    try { return !!localStorage.getItem(k); } catch (e) { return false; }
  }
  function markFreeClaimDone() {
    var k = freeDoneKey();
    if (!k) return;
    try { localStorage.setItem(k, '1'); } catch (e) {}
  }
  /* For claiming: a live link or stash first, then the signup copy of the
     token in the account metadata (the cross-device path), unless this
     browser already finished this account's claim. */
  function currentFreeToken() {
    var tok = freeTokenFromHash() || getFreeStash();
    if (tok) return tok;
    if (freeClaimDone()) return null;
    var meta = state.user && state.user.user_metadata;
    return parseFreeToken(meta && meta.bolk_free);
  }
  var freeClaimPromise = null;
  function claimFreeGrant() {
    if (freeClaimPromise) return freeClaimPromise;
    var tok = currentFreeToken();
    if (!tok) return Promise.resolve(null);
    /* Do not wait on the page bootstrap: read the session if state.user is
       not filled yet. A signed-out or unverified visitor keeps the token. */
    var getUser = state.user ? Promise.resolve(state.user)
      : sb.auth.getSession().then(function (s) {
          return (s && s.data && s.data.session) ? s.data.session.user : null;
        }, function () { return null; });
    freeClaimPromise = getUser.then(function (u) {
      if (!u) { freeClaimPromise = null; return { status: 'needs_account', signedIn: false }; }
      if (!u.email_confirmed_at) { freeClaimPromise = null; return { status: 'needs_account', signedIn: true }; }
      if (!state.user) state.user = u;
      return sb.rpc('claim_digital_grant', { p_token: tok }).then(function (r) {
        if (r.error) { freeClaimPromise = null; return { status: 'error' }; }
        var res = r.data || { status: 'error' };
        var st = res.status || 'error';
        /* Keep the token only for a wrong-email or unreadable answer: the same
           browser may sign in with the right email next. Terminal answers clear
           the stash and mark this account done on this browser; the account
           metadata keeps its copy harmlessly for the cross-device path. */
        if (st !== 'wrong_email' && st !== 'error' && st !== 'needs_account') { clearFreeStash(); markFreeClaimDone(); }
        state.freeClaim = res;
        loadProfile().then(function () { setCorner(); });
        try { window.dispatchEvent(new CustomEvent('bolk-free-claim', { detail: res })); } catch (e) {}
        return res;
      }, function () { freeClaimPromise = null; return { status: 'error' }; });
    }, function () { freeClaimPromise = null; return { status: 'error' }; });
    return freeClaimPromise;
  }
  function maybeClaimFree() {
    freeClaimPromise = null;
    if (!state.user || !state.user.email_confirmed_at) return;
    if (!currentFreeToken()) return;
    claimFreeGrant();
  }
  function tryAttachReferral() {
    if (!state.user || !state.user.email_confirmed_at) return;
    var uid = state.user.id, doneKey = 'bolk_ref_done_' + uid, done = null;
    try { done = localStorage.getItem(doneKey); } catch (e) {}
    /* The code she signed up with wins over a link this browser saw. */
    var ref = (!done && parseRefCode((state.user.user_metadata || {}).bolk_ref)) || getRefStash();
    if (!ref) return;
    if (ref === uid) { clearRefStash(); return; }
    sb.rpc('attach_referral', { p_referrer: ref }).then(function (r) {
      if (r.error) return;
      clearRefStash();
      try { localStorage.setItem(doneKey, '1'); } catch (e) {}
    }, function () { /* keep the stash — a later visit retries */ });
  }
  /* "Have a friend's code?" — one plain field added to the signup form
     on every page (the form markup is repeated in each HTML page). */
  (function addSignupRefField() {
    var form = document.getElementById('bolk-signup-form');
    if (!form || document.getElementById('bolk-signup-ref')) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<label class="bolk-sr" for="bolk-signup-ref">Have a friend\'s code?</label>' +
      '<input type="text" id="bolk-signup-ref" autocomplete="off" placeholder="Have a friend\'s code? (optional)">';
    var btn = form.querySelector('button[type="submit"]');
    if (btn) form.insertBefore(wrap, btn); else form.appendChild(wrap);
  })();

  /* The one checkout door: POST the signed-in session's JWT to
     create-checkout and follow the URL it returns. The page never
     sends a total — the server recomputes it from the rules. */
  function startCheckout(payload) {
    return sb.auth.getSession().then(function (s) {
      var sess = s && s.data && s.data.session;
      if (!sess) throw new Error('Please log in first.');
      return fetch(SUPABASE_URL + '/functions/v1/create-checkout', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + sess.access_token,
          'apikey': SUPABASE_PUBLISHABLE_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok || !j || !j.url) throw new Error((j && j.error) || 'Checkout could not start just now.');
          return j;
        });
      });
    }).then(function (j) { window.location.href = j.url; });
  }

  /* The same endpoint, for the answers that are NOT a redirect: the
     read-only plan summary (mode 'plan') and an in-place plan change
     or owner test walk (mode 'family' on an account that already has
     a plan). Returns the parsed answer; throws the server's words. */
  function planCheckout(payload) {
    return sb.auth.getSession().then(function (s) {
      var sess = s && s.data && s.data.session;
      if (!sess) throw new Error('Please log in first.');
      return fetch(SUPABASE_URL + '/functions/v1/create-checkout', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + sess.access_token,
          'apikey': SUPABASE_PUBLISHABLE_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw new Error((j && j.error) || 'That could not be done just now.');
          return j;
        });
      });
    });
  }

  /* Add a child from anywhere (the order list's "+ Add another child"
     row rides this) — the SAME insert the account panel's form makes:
     lane from the birth date unless given, Hebrew date text computed
     the same way, Menachem the default teacher. One code path, so a
     child added mid-order is identical to one added in the panel. */
  function addChild(opts) {
    if (!state.user) return Promise.reject(new Error('Please log in first.'));
    var birth = opts.birth_date || null;
    var row = {
      parent_id: state.user.id,
      name: String(opts.name || '').trim(),
      lane: opts.lane || laneFor(birth),
      teacher: opts.teacher || 'menachem',
      birth_date: birth,
      born_after_sunset: !!opts.born_after_sunset,
      hebrew_date_text: birth ? hebrewText(birth, !!opts.born_after_sunset) : null
    };
    if (!row.name) return Promise.reject(new Error("The child's name is needed."));
    return sb.from('children').insert(row).then(function (r) {
      if (r && r.error) throw new Error(r.error.message);
      return row;
    });
  }

  /* The signed-in parent's children (id, name, lane, birth_date) — the
     pickers that personalize an order (e.g. the one-time book) read
     this. Empty array when signed out. */
  function myChildren() {
    if (!state.user) return Promise.resolve([]);
    return sb.from('children').select('id,name,lane,birth_date')
      .eq('parent_id', state.user.id).eq('is_parent', false).is('removed_at', null).order('created_at')
      .then(function (r) { return (r && r.data) || []; });
  }

  function tierName(t) {
    return t === 'plus' ? 'The Library 📚'
      : t === 'member' ? 'Rising Star ⭐'
      : t === 'owner' ? 'Owner'
      : 'Sprout 🌿';
  }
  function myTierKey() {
    if (state.profile && state.profile.role === 'owner') return 'owner';
    var m = state.membership;
    if (membershipLive(m)) {
      return m.tier === 'plus' ? 'plus' : 'member';
    }
    return 'free';
  }

  /* ----- the dropdown's menu header (built once, filled per render) -- */
  function buildAccountMenu(view) {
    if (!view || $('bolk-menu-head')) return;
    var head = document.createElement('div');
    head.id = 'bolk-menu-head';
    head.innerHTML =
      '<div class="bolk-menu-email" id="bolk-menu-email"></div>' +
      '<div class="bolk-menu-tier" id="bolk-menu-tier"></div>' +
      '<nav class="bolk-menu" aria-label="Your account">' +
        '<a class="bolk-menu-row" href="membership.html">⭐ Membership</a>' +
        '<button type="button" class="bolk-menu-row" id="bolk-menu-children">👧 My children</button>' +
        '<button type="button" class="bolk-menu-row" id="bolk-menu-gifts">🎁 Gifts</button>' +
        '<a class="bolk-menu-row" href="https://billing.stripe.com/p/login/bJe4gAeer4LI6QO2G2eIw00" target="_blank" rel="noopener">💳 Manage billing</a>' +
        '<button type="button" class="bolk-menu-row" id="bolk-menu-settings">⚙️ Settings</button>' +
        '<button type="button" class="bolk-menu-row" id="bolk-menu-signout">Log out</button>' +
      '</nav>' +
      '<div id="bolk-meter-box" class="bolk-dd-sec" hidden></div>' +
      '<div id="bolk-gifts-box" class="bolk-dd-sec" hidden></div>' +
      '<div id="bolk-ref-box" class="bolk-dd-sec">' +
        '<div class="bolk-dd-title">💛 Share Book of Life Kids</div>' +
        '<p class="bolk-note" style="text-align:left">Your personal link — when a friend joins through it, you get 1 drop (the first five friends who join). When a friend becomes a paying member, you get 4 more drops.</p>' +
        '<div class="bolk-ref-row"><input type="text" id="bolk-ref-link" readonly aria-label="Your personal referral link">' +
        '<button type="button" class="bolk-btn small" id="bolk-copy-ref">Copy</button></div>' +
        '<p class="bolk-note" style="text-align:left">A friend can also type this link or its code in the signup form on their own device.</p>' +
        '<p class="bolk-msg" id="bolk-ref-msg" role="status"></p>' +
        '<div id="bolk-share-row" class="bolk-dd-sec" hidden></div>' +
      '</div>' +
      '<div id="bolk-refs-box" class="bolk-dd-sec" hidden></div>';
    var title = $('bolk-account-title');
    if (title && title.parentNode === view) view.insertBefore(head, title.nextSibling);
    else view.insertBefore(head, view.firstChild);

    $('bolk-menu-children').addEventListener('click', function () {
      var t = $('bolk-children-list');
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('bolk-menu-gifts').addEventListener('click', function () {
      var t = $('bolk-gifts-box');
      if (t && !t.hidden) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else { var m = $('bolk-refs-box'); if (m) m.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
    $('bolk-menu-settings').addEventListener('click', function () {
      /* Settings = the same welcome-survey fields, prefilled from the
         profile so saving never blanks what is already there. */
      var p = state.profile;
      if (p) {
        var sv = p.survey || {};
        if ($('bolk-survey-name')) $('bolk-survey-name').value = p.display_name || '';
        if ($('bolk-survey-birth')) $('bolk-survey-birth').value = sv.my_birth_date || '';
        if ($('bolk-survey-sunset')) $('bolk-survey-sunset').checked = !!sv.my_birth_after_sunset;
        if ($('bolk-survey-city')) $('bolk-survey-city').value = sv.city || '';
        if (sv.for_whom && $('bolk-survey-for')) {
          $('bolk-survey-for').value = sv.for_whom;
          var radio = document.querySelector('input[name="bolk-for"][value="' + sv.for_whom + '"]');
          if (radio) radio.checked = true;
        }
      }
      show('survey');
    });
    $('bolk-menu-signout').addEventListener('click', function () {
      var lo = $('bolk-logout');
      if (lo) lo.click();
    });
    $('bolk-copy-ref').addEventListener('click', function () {
      var inp = $('bolk-ref-link');
      var done = function () { msg('bolk-ref-msg', 'Copied — share it with a friend. 💛', 'ok'); };
      if (inp) {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, done);
        else { inp.select(); try { document.execCommand('copy'); } catch (e) {} done(); }
      }
    });
  }

  function renderMembershipExtras() {
    var view = panel ? panel.querySelector('[data-view="account"]') : null;
    if (!view || !state.user) return;
    buildAccountMenu(view);
    var emailEl = $('bolk-menu-email'), tierEl = $('bolk-menu-tier'), refEl = $('bolk-ref-link');
    if (emailEl) emailEl.textContent = state.user.email || '';
    if (tierEl) {
      var t = myTierKey();
      tierEl.textContent = t === 'owner' ? 'Owner — everything is open'
        : t === 'free' ? 'Sprout 🌿 — free account'
        : tierName(t) + ' — everything is open';
    }
    if (refEl && !refEl.value) refEl.value = SITE + '/?ref=' + state.user.id;
    renderMeter();
    renderReferrals();
    renderShareRow();
    renderGifts();
  }

  /* ----- the kindness meter (Meter Plan Slice 1): drops from
     referrals fill it. No free-month claim path and no claim button
     (the Meter Plan replaces the free-month meter; the Kindness Cup
     panel comes in Slice 2). ----- */
  function renderMeter() {
    var box = $('bolk-meter-box');
    if (!box || !state.user) return;
    sb.rpc('my_meter').then(function (r) {
      if (r.error || !r.data) { box.hidden = true; return; }
      var d = r.data;
      var units = d.units || 0, full = d.full_at || 10;
      if (!(full > 0)) full = 10;
      // The live count, cycle by cycle: every full set of drops earns
      // a book, and the overflow is already filling the next cycle.
      // No calendar or month boundary — the count alone moves the
      // cycle, so this never freezes at 100%.
      var cycleUnits = ((units % full) + full) % full;
      var pct = Math.round(100 * cycleUnits / full);
      box.innerHTML = '<div class="bolk-dd-title">💛 Your kindness meter</div>' +
        '<div class="bolk-meter-track" role="progressbar" aria-valuenow="' + cycleUnits + '" aria-valuemin="0" aria-valuemax="' + full + '" aria-label="Kindness meter" style="position:relative;height:28px;border-radius:999px;overflow:hidden;background:#f7ecd2;border:1.5px solid rgba(184,134,11,.4);margin:.5rem 0 .35rem">' +
        '<div class="bolk-meter-fill" style="width:' + pct + '%"></div>' +
        '<span class="bolk-meter-pct" aria-hidden="true" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:.8rem;font-weight:700;letter-spacing:.03em;color:rgba(255,255,255,.82);text-shadow:0 1px 2px rgba(31,61,43,.35);pointer-events:none">' + pct + '%</span></div>' +
        '<p class="bolk-note" style="text-align:left;margin:.1rem 0 0;font-size:.72rem;line-height:1.35;color:#7c6a4d">' + cycleUnits + ' of ' + full + ' drops — friends who join through your link, friends who become members, and gifts you give fill it.</p>';

      box.hidden = false;
    }, function () { box.hidden = true; });
  }

  /* ----- friends who joined through your link: safe view only
     (my_referrals: display ordinal + state + date; never a friend's
     name, email, or profile id). ----- */
  function renderReferrals() {
    var box = $('bolk-refs-box');
    if (!box || !state.user) return;
    sb.rpc('my_referrals').then(function (r) {
      if (r.error || !r.data || !r.data.length) { box.hidden = true; return; }
      var label = { signed_up: 'signed up', paying: 'paying member', credited: 'paying member — credited' };
      var h = '<div class="bolk-dd-sub">Friends who joined through your link</div>';
      r.data.forEach(function (x) {
        h += '<div class="bolk-gift-row"><span>Friend ' + esc(x.ordinal) + ' — ' +
          esc(label[x.state] || x.state) +
          (x.created_at ? ' · ' + esc(fmtDate(x.created_at)) : '') + '</span></div>';
      });
      box.innerHTML = h;
      box.hidden = false;
    }, function () { box.hidden = true; });
  }

  /* ----- share row (Meter Plan Slice 2 amendment, 2026-12-22): one tap
     opens the app with her personal link already inside the message.
     The server rotates the variant per account per channel; every tap
     serves the next one (never the same variant back-to-back).
     WhatsApp pays +1 on her "I sent it" word (ledger-locked once).
     Facebook/Instagram record a pending intent; +1 pays when the first
     referred signup lands after it. Google button held: no real BOLK
     Google review page exists, so no URL is invented here. ----- */
  var _shareVariantsPromise = null;
  function shareVariantsData() {
    if (window.BOLK_SHARE_VARIANTS) return Promise.resolve(window.BOLK_SHARE_VARIANTS);
    if (!_shareVariantsPromise) {
      _shareVariantsPromise = new Promise(function (res) {
        var sc = document.createElement('script');
        sc.src = 'share-variants.js';
        sc.onload = function () { res(window.BOLK_SHARE_VARIANTS || null); };
        sc.onerror = function () { res(null); };
        document.head.appendChild(sc);
      });
    }
    return _shareVariantsPromise;
  }
  var shareUI = {
    data: null,
    next: { whatsapp: 0, facebook: 0, instagram: 0 },
    states: { whatsapp: 'open', facebook: 'open', instagram: 'open' },
    waConfirm: false,
    note: ''
  };
  function shareCounts() {
    var d = shareUI.data || {};
    return {
      whatsapp: (d.whatsapp || []).length || 1,
      facebook: (d.facebook || []).length || 1,
      instagram: (d.instagram || []).length || 1
    };
  }
  function shareLink() { return SITE + '/?ref=' + state.user.id; }
  function shareVariant(channel) {
    if (!shareUI.data || !state.user) return '';
    var arr = shareUI.data[channel] || [];
    if (!arr.length) return '';
    var idx = Math.min(Math.max(0, shareUI.next[channel] || 0), arr.length - 1);
    return String(arr[idx] || '');
  }
  function shareText(channel) {
    return shareVariant(channel).replace(/\{link\}/g, shareLink());
  }
  /* For the native share sheet: the variant is the text and her link is
     the url, so the placeholder is removed to avoid showing it twice. */
  function shareNativeText(channel) {
    return shareVariant(channel).replace(/\s*\{link\}\s*$/, '').replace(/\s+$/, '');
  }
  function shareAfter(channel, box) {
    shareAdvance(channel);
    shareUI.states[channel] = 'waiting';
    shareUI.note = '';
    drawShareRow(box);
    sb.rpc('share_record_intent', { p_channel: channel }).then(function (r) {
      if (!r.error && r.data && r.data.state === 'done') {
        shareUI.states[channel] = 'done';
        drawShareRow(box);
      }
    }, function () {});
  }
  function isMobileDevice() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  }
  /* Instagram fallback (no Web Share API): copy the message + link, then
     open Instagram — app handoff where the platform allows it,
     instagram.com otherwise. */
  function openInstagramFallback(text, box) {
    copyText(text).then(function () {
      shareUI.note = 'Your message is copied — paste it in your post or story.';
      drawShareRow(box);
    }, function () {
      shareUI.note = 'Could not copy automatically — copy it from the link above.';
      drawShareRow(box);
    });
    if (isMobileDevice()) {
      var hidden = false;
      var onHide = function () { if (document.visibilityState === 'hidden') hidden = true; };
      document.addEventListener('visibilitychange', onHide);
      window.location.href = 'instagram://';
      setTimeout(function () {
        document.removeEventListener('visibilitychange', onHide);
        if (!hidden && document.visibilityState !== 'hidden') {
          window.location.href = 'https://www.instagram.com/';
        }
      }, 1200);
    } else {
      window.open('https://www.instagram.com/', '_blank', 'noopener');
    }
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (res, rej) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) res(); else rej(new Error('copy failed'));
      } catch (e) { rej(e); }
    });
  }
  function shareAdvance(channel) {
    var counts = shareCounts();
    sb.rpc('share_advance', { p_channel: channel, p_count: counts[channel] }).then(function (r) {
      if (!r.error && r.data && typeof r.data.next_index === 'number') {
        shareUI.next[channel] = r.data.next_index;
      }
    }, function () {});
  }
  function shareBtnStyle(bg) {
    return 'display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:.15rem;' +
      'min-width:5.4rem;padding:.6rem .5rem;border-radius:1rem;border:none;cursor:pointer;font:inherit;' +
      'font-weight:800;font-size:.82rem;color:#fff;background:' + bg + ';box-shadow:0 4px 10px rgba(0,0,0,.14)';
  }
  function renderShareRow() {
    var box = $('bolk-share-row');
    if (!box || !state.user) return;
    shareVariantsData().then(function (data) {
      if (!data) { box.hidden = true; return; }
      shareUI.data = data;
      return sb.rpc('my_share_state', { p_counts: shareCounts() }).then(function (r) {
        if (r.error || !r.data) { box.hidden = true; return; }
        shareUI.next = r.data.next || shareUI.next;
        var st = r.data.states || {};
        shareUI.states.whatsapp = st.whatsapp || 'open';
        shareUI.states.facebook = st.facebook || 'open';
        shareUI.states.instagram = st.instagram || 'open';
        drawShareRow(box);
      }, function () { box.hidden = true; });
    });
  }
  function drawShareRow(box) {
    var st = shareUI.states;
    var h = '<div class="bolk-dd-sub">Share in one tap — the message is ready</div>' +
      '<p class="bolk-note" style="text-align:left">Your personal link is already inside every message. Tap an app to open it.</p>' +
      '<div style="display:flex;gap:.55rem;flex-wrap:wrap;justify-content:flex-start;margin:.35rem 0">';
    if (st.whatsapp === 'done') {
      h += '<button type="button" disabled style="' + shareBtnStyle('#25D366') + ';opacity:.55">✅<span>WhatsApp</span><span style="font-size:.68rem">Done</span></button>';
    } else if (shareUI.waConfirm) {
      h += '<button type="button" id="bolk-share-wa-sent" style="' + shareBtnStyle('#128C7E') + '">✅<span>I sent it</span><span style="font-size:.68rem">give me my drop</span></button>';
    } else {
      h += '<button type="button" id="bolk-share-wa" style="' + shareBtnStyle('#25D366') + '">💬<span>WhatsApp</span></button>';
    }
    if (st.facebook === 'done') {
      h += '<button type="button" disabled style="' + shareBtnStyle('#1877F2') + ';opacity:.55">✅<span>Facebook</span><span style="font-size:.68rem">Done</span></button>';
    } else if (st.facebook === 'waiting') {
      h += '<button type="button" disabled style="' + shareBtnStyle('#1877F2') + ';opacity:.7">⏳<span>Facebook</span><span style="font-size:.68rem">Waiting for your first friend</span></button>';
    } else {
      h += '<button type="button" id="bolk-share-fb" style="' + shareBtnStyle('#1877F2') + '">📘<span>Facebook</span></button>';
    }
    if (st.instagram === 'done') {
      h += '<button type="button" disabled style="' + shareBtnStyle('#C13584') + ';opacity:.55">✅<span>Instagram</span><span style="font-size:.68rem">Done</span></button>';
    } else if (st.instagram === 'waiting') {
      h += '<button type="button" disabled style="' + shareBtnStyle('#C13584') + ';opacity:.7">⏳<span>Instagram</span><span style="font-size:.68rem">Waiting for your first friend</span></button>';
    } else {
      h += '<button type="button" id="bolk-share-ig" style="' + shareBtnStyle('#C13584') + '">📸<span>Instagram</span></button>';
    }
    h += '</div>';
    if (shareUI.waConfirm) {
      h += '<p class="bolk-note" style="text-align:left">Did WhatsApp open with your message ready? When you send it, tap “I sent it” to get your drop.</p>';
    }
    if (shareUI.note) {
      h += '<p class="bolk-note" style="text-align:left">' + esc(shareUI.note) + '</p>';
    }
    h += '<p class="bolk-msg" id="bolk-share-msg" role="status"></p>';
    box.innerHTML = h;
    box.hidden = false;

    var wa = $('bolk-share-wa');
    if (wa) wa.addEventListener('click', function () {
      var text = shareText('whatsapp');
      if (!text) return;
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
      shareAdvance('whatsapp');
      shareUI.waConfirm = true;
      drawShareRow(box);
    });
    var waSent = $('bolk-share-wa-sent');
    if (waSent) waSent.addEventListener('click', function () {
      waSent.disabled = true;
      sb.rpc('share_confirm_whatsapp').then(function (r) {
        if (r.error) { msg('bolk-share-msg', r.error.message, 'err'); waSent.disabled = false; return; }
        shareUI.waConfirm = false;
        shareUI.states.whatsapp = 'done';
        drawShareRow(box);
        var d = r.data || {};
        msg('bolk-share-msg', d.credited ? 'Thank you! 1 drop added. 💛'
          : (d.already ? 'Already counted — thank you! 💛' : 'Share counted.'), 'ok');
        renderMeter();
      }, function () {
        msg('bolk-share-msg', 'Could not send just now — please try again.', 'err');
        waSent.disabled = false;
      });
    });
    var fb = $('bolk-share-fb');
    if (fb) fb.addEventListener('click', function () {
      var text = shareText('facebook');
      if (!text) return;
      var link = shareLink();
      var sharer = function () {
        window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(link) +
          '&quote=' + encodeURIComponent(text), '_blank', 'noopener');
        shareAfter('facebook', box);
      };
      if (typeof navigator.share === 'function') {
        /* Mobile first: the native share sheet with Facebook as a target. */
        navigator.share({ text: shareNativeText('facebook'), url: link }).then(function () {
          shareAfter('facebook', box);
        }, function (err) {
          if (err && err.name === 'AbortError') return;
          sharer();
        });
      } else {
        sharer();
      }
    });
    var ig = $('bolk-share-ig');
    if (ig) ig.addEventListener('click', function () {
      var text = shareText('instagram');
      if (!text) return;
      var link = shareLink();
      if (typeof navigator.share === 'function') {
        /* Mobile first: the native share sheet (Instagram where offered). */
        navigator.share({ text: shareNativeText('instagram'), url: link }).then(function () {
          shareAfter('instagram', box);
        }, function (err) {
          if (err && err.name === 'AbortError') return;
          openInstagramFallback(text, box);
          shareAfter('instagram', box);
        });
      } else {
        openInstagramFallback(text, box);
        shareAfter('instagram', box);
      }
    });
  }

  /* ----- gifts: given + received, claim + "Continue it myself" ----- */
  function fmtDate(ts) {
    if (!ts) return '';
    try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return ''; }
  }
  function renderGifts() {
    var box = $('bolk-gifts-box');
    if (!box || !state.user) return;
    Promise.all([
      sb.rpc('my_given_gifts').then(function (r) { return r.error ? null : (r.data || []); }, function () { return null; }),
      sb.rpc('my_received_gifts').then(function (r) { return r.error ? null : (r.data || []); }, function () { return null; }),
      sb.from('memberships').select('status,funded_by,gift_id,current_period_end').eq('profile_id', state.user.id).maybeSingle()
        .then(function (r) { return r.data || null; }, function () { return null; })
    ]).then(function (res) {
      var given = res[0], received = res[1], mem = res[2];
      if (given === null && received === null) { box.hidden = true; return; }
      given = given || []; received = received || [];
      var h = '<div class="bolk-dd-title">🎁 Gifts</div>';
      /* Received first — a gift waiting for her is the headline. */
      received.forEach(function (g) {
        var term = (g.term_months || 1) + ' month' + (g.term_months === 1 ? '' : 's');
        if (!g.claimed_by_me && g.status === 'funded') {
          h += '<div class="bolk-gift-row"><span>🎁 A gift from ' + esc(g.giver_name) + ' — ' + term + ' of Book of Life Kids is waiting for you.</span>' +
            '<button type="button" class="bolk-btn small" data-claim-gift="' + esc(g.gift_id) + '">Claim it</button></div>';
        } else if (g.claimed_by_me && mem && mem.funded_by === 'gift' && mem.gift_id === g.gift_id && mem.status === 'active') {
          h += '<div class="bolk-gift-row"><span>Your membership is a gift from ' + esc(g.giver_name) + ', covered through ' + esc(fmtDate(g.ends_at || mem.current_period_end)) + '.</span>' +
            (g.takeover_state !== 'completed'
              ? '<button type="button" class="bolk-btn small" data-takeover-gift="' + esc(g.gift_id) + '">Continue it myself</button>' : '') +
            '</div>';
        } else if (g.claimed_by_me) {
          /* Gifts run end to end: a waiting gift shows its start date. */
          var waits = g.status === 'claimed' && g.starts_at && new Date(g.starts_at) > new Date();
          h += '<div class="bolk-gift-row"><span>🎁 Gift from ' + esc(g.giver_name) + ' — ' + term + ' · ' +
            (waits ? 'starts ' + esc(fmtDate(g.starts_at)) : esc(g.status)) + '</span></div>';
        }
      });
      if (given.length) {
        h += '<div class="bolk-dd-sub">Gifts you\'ve given</div>';
        given.forEach(function (g) {
          var term = (g.term_months || 1) + ' month' + (g.term_months === 1 ? '' : 's');
          var when = g.ends_at ? ' · through ' + fmtDate(g.ends_at) : '';
          h += '<div class="bolk-gift-row"><span>💝 For ' + esc(g.receiver_name) + ' — ' + term + ' · ' + esc(g.status) + when + '</span></div>';
        });
      }
      if (!received.length && !given.length) {
        h += '<p class="bolk-note" style="text-align:left">No gifts yet — you can gift a membership to a friend from the <a href="membership.html">Membership page</a>.</p>';
      }
      h += '<p class="bolk-msg" id="bolk-gift-msg" role="status"></p>';
      box.innerHTML = h;
      box.hidden = false;
    });
  }

  /* Dropdown actions: claim a gift, continue a gift on her own card,
     remove a child. One delegated listener for all three. */
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target : null;
    if (!t) return;
    var claimBtn = t.closest('[data-claim-gift]');
    if (claimBtn) {
      claimBtn.disabled = true;
      sb.rpc('claim_gift', { p_gift: claimBtn.getAttribute('data-claim-gift') }).then(function (r) {
        if (r.error) { msg('bolk-gift-msg', r.error.message, 'err'); claimBtn.disabled = false; return; }
        var starts = r.data && r.data.starts_at;
        msg('bolk-gift-msg', starts
          ? 'The gift is yours 💛 It starts ' + fmtDate(starts) + ', when your other gift ends.'
          : 'The gift is yours — welcome! 💛', 'ok');
        loadProfile().then(function () { renderAccount(); checkMembershipWelcome(); });
      });
      return;
    }
    var takeBtn = t.closest('[data-takeover-gift]');
    if (takeBtn) {
      takeBtn.disabled = true;
      msg('bolk-gift-msg', 'Opening your secure checkout…');
      startCheckout({ mode: 'takeover', gift_id: takeBtn.getAttribute('data-takeover-gift') })
        .catch(function (e) { msg('bolk-gift-msg', e.message || 'Checkout could not start just now.', 'err'); takeBtn.disabled = false; });
      return;
    }
    var rmBtn = t.closest('[data-remove-child]');
    if (rmBtn) {
      var childId = rmBtn.getAttribute('data-remove-child');
      var row = null;
      lastKidRows.forEach(function (k) { if (k.id === childId) row = k; });
      var nm = row ? row.name : 'this child';
      if (!window.confirm('Remove ' + nm + '? Their Golden Key pauses, and their record is kept for 30 days so you can restore them with one tap. Their books stay in Your Books. A paid monthly box does not stop by itself: to change your plan, write to hello@bookoflifekids.com.')) return;
      rmBtn.disabled = true;
      /* Soft removal (2026-12-23): the child record is kept for 30 days
         and is restorable with a tap; paid books stay in Your Books
         because they belong to the account, not the child row. */
      sb.rpc('remove_child', { p_child: childId }).then(function (r) {
        if (r && r.error) { alert('Could not remove ' + nm + ': ' + r.error.message); rmBtn.disabled = false; return; }
        if (row) {
          try {
            var raw = localStorage.getItem('bolkClassroomSite.v2');
            if (raw) {
              var store = JSON.parse(raw);
              var key = (row.name || '').trim().toLowerCase() + '|' + (row.birth_date || '');
              if (store.lastKey === key) store.lastKey = 'parent';
              localStorage.setItem('bolkClassroomSite.v2', JSON.stringify(store));
            }
          } catch (e) {}
        }
        renderChildren();
      }, function () { alert('Could not remove ' + nm + ' just now.'); rmBtn.disabled = false; });
      return;
    }
    var rsBtn = t.closest('[data-restore-child]');
    if (rsBtn) {
      var restoreId = rsBtn.getAttribute('data-restore-child');
      rsBtn.disabled = true;
      sb.rpc('restore_child', { p_child: restoreId }).then(function (r) {
        if (r && r.error) { alert('Could not restore this child: ' + r.error.message); rsBtn.disabled = false; return; }
        var out = r && r.data;
        if (out && out.restored === false) {
          alert(out.reason === 'window_expired' ? 'The 30-day restore window has passed.' : 'Could not restore this child just now.');
          rsBtn.disabled = false;
          return;
        }
        renderChildren();
      }, function () { alert('Could not restore this child just now.'); rsBtn.disabled = false; });
    }
  });

  /* ----- the FEELING LAW welcome (Serg: "subscriptions have to feel
     like you are now subscribed") — when the membership on this
     account BECAME active (or stepped up a tier) since the last
     visit, ONE warm banner says so, naming the tier and what is open
     now. The marker is written on every check, so the banner can
     only fire on a real change — and a first sight on a new device
     is remembered silently, never celebrated by mistake. */
  var WELCOME_KEY = 'bolk_seen_membership';
  /* The feeling law, reversed (Wave-2 fix, 2026-12-21): the moment
     there is NO session, every "this is yours" marking on the page
     clears — the tier cards' "✓ This is you" badges hide, the
     welcome strip hides and empties, and any welcome toast goes.
     membership.html renders those markings itself (its feelingLaw /
     markCard / showStrip), so this is the contract from this side:
     bolk-auth.js owns the session, and on sign-out it un-marks what
     the session had marked. The calculator's by-name list is the one
     piece this cannot reach — it lives in the page script's own
     closure (its kids/useStepper state, re-read from getSession()
     only at boot) — so a SIGNED_OUT on membership.html reloads the
     page (below), and its boot renders the signed-out calculator:
     the count stepper and the plain sign-up note. */
  function clearMembershipMarking() {
    var tags = document.querySelectorAll('.this-you');
    for (var i = 0; i < tags.length; i++) tags[i].hidden = true;
    var stops = document.querySelectorAll('.stop.is-you');
    for (var j = 0; j < stops.length; j++) stops[j].classList.remove('is-you');
    var strip = document.getElementById('bolk-welcome-strip');
    if (strip) { strip.hidden = true; strip.innerHTML = ''; }
    var toast = document.getElementById('bolk-welcome-toast');
    if (toast && toast.parentNode) toast.parentNode.removeChild(toast);
  }
  function checkMembershipWelcome() {
    if (!state.user || !state.profile) return;
    var cur = { status: 'none', tier: 'free' };
    if (state.profile.role === 'owner') cur = { status: 'owner', tier: 'owner' };
    else if (membershipLive(state.membership)) {
      cur = { status: 'active', tier: state.membership.tier === 'plus' ? 'plus' : 'member' };
    }
    var prev = null;
    try { prev = JSON.parse(localStorage.getItem(WELCOME_KEY) || 'null'); } catch (e) {}
    try { localStorage.setItem(WELCOME_KEY, JSON.stringify(cur)); } catch (e) {}
    if (!prev) return;
    var wasActive = prev.status === 'active' || prev.status === 'owner';
    var steppedUp = cur.status === 'active' && prev.tier === 'member' && cur.tier === 'plus';
    if ((cur.status === 'active' && !wasActive) || steppedUp) showWelcomeToast(cur.tier);
  }
  function showWelcomeToast(tier) {
    if (document.getElementById('bolk-welcome-toast')) return;
    var name = tierName(tier);
    var text = tier === 'plus'
      ? 'Welcome to ' + name + '! Your membership is live — every book opens in full, every movie plays, listening is unlimited, and each child on your plan has their own printed box on its way. It is all open now, under your name in the corner.'
      : 'Welcome to ' + name + '! Your membership is live — samples and previews of every book and movie are open now, for every child in your family. It is all open now, under your name in the corner.';
    var toast = document.createElement('div');
    toast.id = 'bolk-welcome-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML = '<div class="bwt-sun" aria-hidden="true">☀️</div>' +
      '<p>' + text + '</p>' +
      '<button type="button" class="bolk-btn small" id="bwt-ok">Start exploring</button>';
    (root || document.body).appendChild(toast);
    toast.querySelector('#bwt-ok').addEventListener('click', function () { toast.remove(); });
    setTimeout(function () { if (toast.parentNode) toast.remove(); }, 20000);
  }

  /* ---------- session bootstrap + auth events ---------- */
  /* The auth library announces SIGNED_IN again every time the tab comes
     back into view. The family is bound once per signed-in account, so
     returning to the tab never redraws a box she is typing in. */
  var familyBoundFor = null;
  function bindFamilyOnce() {
    if (!state.user || familyBoundFor === state.user.id) return;
    if (!$('bolk-children-list') && !/classroom\.html/i.test(window.location.pathname)) return;
    familyBoundFor = state.user.id;
    renderChildren();
  }
  sb.auth.getSession().then(function (r) {
    state.user = r.data.session ? r.data.session.user : null;
    /* Credit the friend on arrival, not only once she has walked the
       whole welcome and opened her account panel. */
    if (state.user) tryAttachReferral();
    if (state.user) loadProfile().then(function () {
      setCorner(); checkMembershipWelcome();
      /* Bind profiles and resolve the active child on Classroom entry too,
         without waiting for the account panel to be opened. */
      bindFamilyOnce(); maybeClaimFree();
    }); else setCorner();
    if (window.location.hash.indexOf('reset-password') !== -1 && state.user) show('reset');
  });
  sb.auth.onAuthStateChange(function (event, session) {
    state.user = session ? session.user : null;
    if (event === 'PASSWORD_RECOVERY') { show('reset'); return; }
    /* Signed in on a page the guest lock froze at load (the Classroom):
       reload once so the whole page binds to the real profiles —
       Menachem, the picker and the progress all wake up together
       instead of half the page still saying "log in" (drive-proven
       defect, 2026-12-21). Only pages that set the flag reload. */
    if (event === 'SIGNED_IN' && window.BOLK_GUEST_LOCK) { location.reload(); return; }
    if (state.user) {
      freeClaimPromise = null;
      loadProfile().then(function () {
        setCorner();
        bindFamilyOnce(); maybeClaimFree();
      });
    } else {
      state.profile = null; state.membership = null;
      state.kidsPitchDone = false; state.kidsPitchPending = false;
      /* Any render with no session shows no membership marking
         (Wave-2 fix) — badges, strip and toast clear here, whoever
         signed out and from whichever tab. */
      clearMembershipMarking();
      setCorner();
      if (event === 'SIGNED_OUT') {
        try { localStorage.removeItem(WELCOME_KEY); } catch (e) {}
        /* Signed out from another tab, or the session ended: reload
           here too. The Log out button does its own reload. */
        if (!loggingOut) window.location.reload();
      }
    }
  });

  /* ---------- public hooks for the listen/play pages (later wiring) ------
     BOLK.recordListen()  -> Promise<{allowed, member, used, limit}>
     BOLK.spendTokens(n)  -> Promise<{spent, balance}>
     BOLK.getProfile()    -> current profile or null                        */
  window.BOLK = {
    client: sb,
    /* The membership calculator + gift door (membership.html) ride
       the same checkout door as the dropdown's takeover button. */
    startCheckout: startCheckout,
    planCheckout: planCheckout,
    myChildren: myChildren,
    addChild: addChild,
    getProfile: function () { return state.profile; },
    /* The token that came with a link on this device (for the membership page);
       claimFreeGrant() also reads the signup metadata copy. */
    freeToken: function () { return freeTokenFromHash() || getFreeStash(); },
    claimFreeGrant: claimFreeGrant,
    recordListen: function () {
      return sb.rpc('record_listen').then(function (r) {
        if (r.error) throw r.error;
        return r.data;
      });
    },
    /* Classroom progress sync (2026-12-21): the shared ledger of
       record. classroom.js calls these; the kid shim in bolk-kid.js
       provides the same two functions inside a Golden Key session. */
    classroomPullAll: function () {
      return sb.rpc('classroom_pull_all').then(function (r) {
        if (r.error) throw r.error;
        return r.data || [];
      });
    },
    classroomPush: function (childKey, items) {
      return sb.rpc('classroom_push', { p_child_key: childKey, p_items: items || [] }).then(function (r) {
        if (r.error) throw r.error;
        return r.data;
      });
    },
    spendTokens: function (n) {
      return sb.rpc('spend_tokens', { n: n }).then(function (r) {
        if (r.error) throw r.error;
        return r.data;
      });
    },
    /* Full access = the owner, or an active membership whose paid period
       is actually running (the same rule record_listen uses). The Play
       page gates its Members games on this — for real, not as a badge.
       Added 2026-12-20, parked session (walk N2). */
    hasFullAccess: function () {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) return false;
        var legacy = function () {
          return sb.from('profiles').select('role').eq('id', user.id).maybeSingle()
            .then(function (pr) {
              if (pr.data && pr.data.role === 'owner') return true;
              return sb.from('memberships').select('status,current_period_end')
                .eq('profile_id', user.id).maybeSingle()
                .then(function (r) {
                  return membershipLive(r.data);
                }, function () { return false; });
            }, function () { return false; });
        };
        /* The one digital rule (20261223-04): owner, live plan, or an active
           free grant. A switched-off grant answers 'none' at the next check. */
        return sb.rpc('my_digital_access').then(function (a) {
          return (!a.error && a.data) ? a.data !== 'none' : legacy();
        }, legacy);
      }, function () { return false; });
    },
    /* Printing (Serg, 2026-12-28): print is a PAYING-member privilege —
       the owner, or a live paid membership of any tier ($10 Member and
       everything above it). A free account does not print; a comp grant
       does not print (it is not paying); a visitor does not print. Every
       print path checks this at the moment of printing. */
    canPrint: function () {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) return false;
        return sb.from('profiles').select('role').eq('id', user.id).maybeSingle()
          .then(function (pr) {
            if (pr.data && pr.data.role === 'owner') return true;
            return sb.from('memberships').select('status,current_period_end')
              .eq('profile_id', user.id).maybeSingle()
              .then(function (r) { return membershipLive(r.data); }, function () { return false; });
          }, function () { return false; });
      }, function () { return false; });
    },
    /* Top tier = Member Plus, or the owner (who stands above every
       tier). The Tier Law (Serg, 2026-12-21): the $10 Member tier gets
       SAMPLES; the top tier gets PRINTED + DIGITAL in full. Book
       surfaces gate their full book on this — never on hasFullAccess,
       which any active membership passes. */
    hasTopTier: function () {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) return false;
        return sb.from('profiles').select('role').eq('id', user.id).maybeSingle()
          .then(function (pr) {
            if (pr.data && pr.data.role === 'owner') return true;
            return sb.from('memberships').select('status,tier,current_period_end')
              .eq('profile_id', user.id).maybeSingle()
              .then(function (r) {
                return !!r.data && r.data.tier === 'plus' && membershipLive(r.data);
              }, function () { return false; });
          }, function () { return false; });
      }, function () { return false; });
    },
    /* ----- The Games System (Serg's GO, 2026-12-20 night) -----
       One score store for every game: points and per-game bests on the
       account, score cards, and family links. Design:
       files/GAME-SCORES-SYSTEM-DESIGN-2026-12-20.md                */
    /* The child currently playing, from the Classroom's own identity
       (bolkClassroomSite.v2 -> lastKey). Returns {key, name} or null
       when the account holder is playing. */
    activeChild: function () {
      try {
        var raw = localStorage.getItem('bolkClassroomSite.v2');
        if (!raw) return null;
        var store = JSON.parse(raw);
        if (store && store.lastKey && store.profiles && store.profiles[store.lastKey]) {
          var rec = store.profiles[store.lastKey];
          return { key: store.lastKey, name: rec.name || '', teacher: rec.teacher || '' };
        }
      } catch (e) {}
      return null;
    },
    /* Report a finished game. The database upserts the per-game best
       and returns { best, new_best, total, games } — total is the sum
       of per-game bests for this player: the headline high score. */
    reportScore: function (gameId, points, stars) {
      var child = window.BOLK.activeChild();
      return sb.rpc('record_game_score', {
        p_game: gameId, p_points: points, p_stars: stars || 0,
        p_child: child ? child.key : ''
      }).then(function (r) {
        if (r.error) throw r.error;
        return r.data;
      });
    },
    /* All my game_scores rows (the panel + the Play chip read these). */
    myScores: function () {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) return [];
        return sb.from('game_scores').select('child_key,game_id,best_points,best_stars,plays')
          .eq('profile_id', user.id)
          .then(function (r) { return r.data || []; }, function () { return []; });
      }, function () { return []; });
    },
    /* Save a score card (the Family share destination). */
    saveScoreCard: function (card) {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) throw new Error('sign-in required');
        var child = window.BOLK.activeChild();
        return sb.from('score_cards').insert({
          profile_id: user.id,
          child_key: child ? child.key : '',
          child_name: card.childName || '',
          game_id: card.gameId, game_name: card.gameName, points: card.points
        }).then(function (r) {
          if (r.error) throw r.error;
          return true;
        });
      });
    },
    /* Score cards I can see: mine + accepted family links' (RLS). */
    familyCards: function () {
      return sb.from('score_cards')
        .select('profile_id,child_name,game_name,points,created_at')
        .order('created_at', { ascending: false }).limit(12)
        .then(function (r) { return r.data || []; }, function () { return []; });
    },
    familyLinks: function () {
      return sb.from('family_links')
        .select('id,inviter_id,invitee_id,invitee_email,status')
        .then(function (r) { return r.data || []; }, function () { return []; });
    },
    inviteFamily: function (email) {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) throw new Error('sign-in required');
        return sb.from('family_links').insert({
          inviter_id: user.id, invitee_email: String(email || '').trim().toLowerCase()
        }).then(function (r) {
          if (r.error) throw r.error;
          return true;
        });
      });
    },
    acceptFamilyLink: function (id) {
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) throw new Error('sign-in required');
        return sb.from('family_links')
          .update({ status: 'accepted', invitee_id: user.id }).eq('id', id)
          .then(function (r) {
            if (r.error) throw r.error;
            return true;
          });
      });
    },
    removeFamilyLink: function (id) {
      return sb.from('family_links').delete().eq('id', id)
        .then(function (r) {
          if (r.error) throw r.error;
          return true;
        });
    },
    /* Period stars for the WEEKLY / MONTHLY share cards: the active
       child's stars inside the current week (the database's UTC week,
       the same window as the listen cap) and the current month,
       across games (dated events, server) + classroom letters
       (doneDates) + classroom words (BOLK_wordStarDates). Stars from
       before dating began count all-time only — never invented into
       a period. Returns { week, month }. */
    periodStars: function () {
      var child = window.BOLK.activeChild();
      var key = child ? child.key : '';
      var wk = mondayOf(new Date());
      var now = new Date();
      var mo = now.getUTCFullYear() + '-' + String(now.getUTCMonth() + 1).padStart(2, '0') + '-01';
      var out = { week: 0, month: 0 };
      function bump(d) { if (!d) return; if (d >= wk) out.week++; if (d >= mo) out.month++; }
      try {
        var raw = localStorage.getItem('bolkClassroomSite.v2');
        var store = raw ? JSON.parse(raw) : null;
        var rec = store && store.profiles && store.profiles[key];
        if (rec && rec.doneDates) Object.keys(rec.doneDates).forEach(function (k) { bump(rec.doneDates[k]); });
      } catch (e) {}
      try {
        if (window.BOLK_wordStarDates) window.BOLK_wordStarDates().forEach(bump);
      } catch (e) {}
      return sb.auth.getSession().then(function (s) {
        var user = s && s.data && s.data.session && s.data.session.user;
        if (!user) return out;
        return sb.from('game_star_events').select('stars,created_at')
          .eq('profile_id', user.id).eq('child_key', key)
          .then(function (r) {
            (r.data || []).forEach(function (ev) {
              var d = (ev.created_at || '').slice(0, 10);
              for (var i = 0; i < (ev.stars || 0); i++) bump(d);
            });
            return out;
          }, function () { return out; });
      }, function () { return out; });
    }
  };

  /* Password visibility (Serg, 2026-12-20 — he hit the missing eye
     himself during a sign-in): every password field on the site gets
     a little eye inside it. Click to view what's typed, click again
     to hide. A real <button>, so keyboard and screen readers get it
     too. Auth logic untouched — only the field's type flips. */
  (function passwordEyes() {
    var css = '.bolk-pw-wrap{position:relative;display:block;margin-bottom:.65rem}'
      + '.bolk-pw-wrap>input{margin-bottom:0 !important;padding-right:3.4rem !important}'
      + '.bolk-pw-wrap-inline{display:inline-block;margin-bottom:0;vertical-align:middle}'
      + '.bolk-pw-eye{position:absolute;right:.4rem;top:50%;transform:translateY(-50%);'
      + 'background:none;border:none;cursor:pointer;font-size:1.25rem;line-height:1;'
      + 'padding:.45rem;border-radius:10px;color:#7a4d12}'
      + '.bolk-pw-eye:hover{background:#fdf3d8}'
      + '.bolk-pw-eye:focus-visible{outline:3px solid #c99700;outline-offset:1px}';
    function enhance() {
      if (!document.getElementById('bolk-pw-css')) {
        var st = document.createElement('style');
        st.id = 'bolk-pw-css'; st.textContent = css;
        document.head.appendChild(st);
      }
      document.querySelectorAll('input[type="password"]').forEach(function (inp) {
        if (inp.dataset.eyeDone) return;
        inp.dataset.eyeDone = '1';
        var inPanel = !!inp.closest('.bolk-panel');
        var wrap = document.createElement('span');
        wrap.className = 'bolk-pw-wrap' + (inPanel ? '' : ' bolk-pw-wrap-inline');
        inp.parentNode.insertBefore(wrap, inp);
        wrap.appendChild(inp);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bolk-pw-eye';
        btn.textContent = '👁️';
        btn.setAttribute('aria-label', 'Show password');
        btn.setAttribute('aria-pressed', 'false');
        btn.addEventListener('click', function () {
          var show = inp.type === 'password';
          inp.type = show ? 'text' : 'password';
          btn.textContent = show ? '🙈' : '👁️';
          btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
          btn.setAttribute('aria-pressed', show ? 'true' : 'false');
          inp.focus();
        });
        wrap.appendChild(btn);
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enhance);
    else enhance();
  })();

  /* ---------- the modern look (Serg, 2026-12-20: "I don't want it
     to look like 1980s") ----------
     The panel's base styles live in every page's own <style>; this
     layer is injected from the one shared script so ONE pass
     restyles the account box on all pages at once: soft layered
     shadow, a gentle drop-and-fade entrance, pill buttons with soft
     shadows (the hard offset "3D press" shadow is gone), quiet
     focus rings, friendly avatar rows for the children — the
     Netflix-picker spirit the B-44 child switcher will live in.
     Presentation only: no behavior changes. */
  (function modernPanel() {
    if (document.getElementById('bolk-modern-style')) return;
    var css = ''
      + '@keyframes bolkPanelIn{from{opacity:0;transform:translateY(-8px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}'
      + '#bolk-auth-root .bolk-corner-btn{background:#fffdf6;border:1px solid rgba(58,42,24,.10);box-shadow:0 4px 14px rgba(58,42,24,.13);text-shadow:none;padding:.45rem .85rem;transition:transform .15s ease,box-shadow .15s ease,background .15s ease}'
      + '#bolk-auth-root .bolk-corner-btn:hover{transform:translateY(-1px);box-shadow:0 7px 20px rgba(58,42,24,.17);text-decoration:none}'
      + '#bolk-auth-root .bolk-corner-btn[aria-expanded="true"]{background:#fff3da}'
      + '#bolk-auth-root .bolk-panel{border:1px solid rgba(58,42,24,.07);border-radius:26px;box-shadow:0 30px 80px rgba(58,42,24,.25),0 6px 20px rgba(58,42,24,.12);padding:1.7rem 1.6rem 1.5rem;animation:bolkPanelIn .22s cubic-bezier(.21,.9,.3,1.12);transform-origin:top left}'
      + '#bolk-auth-root .bolk-panel .sun{width:56px;height:56px;margin:0 auto .45rem;background:radial-gradient(circle at 50% 38%,#fff8e2,#ffeab8);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:1.65rem;box-shadow:inset 0 0 0 1px rgba(184,134,11,.16)}'
      + '#bolk-auth-root .bolk-panel h3{font-size:1.5rem;margin-bottom:.9rem}'
      + '#bolk-auth-root .bolk-panel input[type="email"],#bolk-auth-root .bolk-panel input[type="password"],#bolk-auth-root .bolk-panel input[type="text"],#bolk-auth-root .bolk-panel input[type="date"],#bolk-auth-root .bolk-panel select{border:1.5px solid #e8dfc6;background:#ffffff;transition:border-color .15s ease,box-shadow .15s ease}'
      + '#bolk-auth-root .bolk-panel input:focus,#bolk-auth-root .bolk-panel select:focus{border-color:#e07b2a;background:#ffffff;box-shadow:0 0 0 4px rgba(224,123,42,.14);outline:none}'
      + '#bolk-auth-root .bolk-btn{border-radius:999px;box-shadow:0 8px 20px rgba(224,123,42,.30);transition:transform .15s ease,box-shadow .15s ease,background .15s ease}'
      + '#bolk-auth-root .bolk-btn:hover{transform:translateY(-1px);box-shadow:0 11px 26px rgba(224,123,42,.36)}'
      + '#bolk-auth-root .bolk-btn:active{transform:translateY(0);box-shadow:0 4px 12px rgba(224,123,42,.28)}'
      + '#bolk-auth-root .bolk-btn.ghost{border:1.5px solid #e7dcc0;box-shadow:none}'
      + '#bolk-auth-root .bolk-btn.ghost:hover{box-shadow:0 4px 12px rgba(58,42,24,.08)}'
      + '#bolk-auth-root .bolk-link{border-radius:999px;padding:.45rem .6rem;transition:background .15s ease}'
      + '#bolk-auth-root .bolk-link:hover{background:#fbf3df;text-decoration:none}'
      + '#bolk-auth-root .bolk-row{padding:.65rem .1rem;border-bottom:1px solid #f2ead3;font-size:1rem}'
      + '#bolk-auth-root .bolk-panel label.bolk-choice{border:1.5px solid #efe7d3;border-radius:18px;transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease}'
      + '#bolk-auth-root .bolk-panel label.bolk-choice:hover{transform:translateY(-1px);box-shadow:0 6px 16px rgba(58,42,24,.09)}'
      + '#bolk-auth-root .bolk-choice:has(input:checked){box-shadow:0 0 0 3px rgba(224,123,42,.18)}'
      + '#bolk-auth-root .bolk-child .nm{line-height:1.5}'
      + '#bolk-auth-root .bolk-avatar{flex:0 0 auto;width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:1.15rem;color:#fff;margin-top:.1rem;box-shadow:0 3px 8px rgba(58,42,24,.18)}'
      + '#bolk-auth-root .bolk-av0{background:#1d5c46}#bolk-auth-root .bolk-av1{background:#b8860b}#bolk-auth-root .bolk-av2{background:#e07b2a}#bolk-auth-root .bolk-av3{background:#7a4a8c}#bolk-auth-root .bolk-av4{background:#2e6f8e}'
      + '#bolk-auth-root .bolk-keybox{margin:.2rem 0 .3rem;padding:.75rem .85rem;border:1.5px solid rgba(184,134,11,.4);border-radius:14px;background:linear-gradient(180deg,#fffdf2,#fdf6dd);text-align:left}'
      + '#bolk-auth-root .bolk-keybox .kb-title{font-weight:900;color:#2e9e5b;margin-bottom:.3rem}'
      + '#bolk-auth-root .bolk-keybox .kb-teacher{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap;margin:.3rem 0 .5rem;font-weight:700;color:#3a2a18}'
      + '#bolk-auth-root .bolk-keybox .kb-teacher button{border:1.5px solid #b8860b;background:#fffdf4;color:#6b4f26;border-radius:999px;padding:.22rem .75rem;font-weight:700;font-family:inherit;cursor:pointer}'
      + '#bolk-auth-root .bolk-keybox .kb-teacher button.on{background:#2e9e5b;border-color:#2e9e5b;color:#fff}'
      + '#bolk-auth-root .bolk-keybox .kb-state{font-size:.92rem;line-height:1.5}'
      + '#bolk-auth-root .bolk-keybox .kb-rooms{display:flex;flex-wrap:wrap;gap:.35rem .8rem;margin:.55rem 0}'
      + '#bolk-auth-root .bolk-keybox .kb-rooms label{font-size:.9rem;font-weight:700;display:flex;gap:.3rem;align-items:center;cursor:pointer}'
      + '#bolk-auth-root .bolk-keybox .kb-actions{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.5rem}'
      + '#bolk-auth-root .bolk-keybox .kb-actions button{font-family:inherit;font-weight:800;font-size:.88rem;border-radius:999px;padding:.42rem .85rem;cursor:pointer;border:1.5px solid rgba(46,158,91,.4);background:#eef7ee;color:#2e9e5b}'
      + '#bolk-auth-root .bolk-keybox .kb-actions button.warn{border-color:rgba(123,29,18,.4);background:#fdf0ee;color:#7b1d12}'
      + '#bolk-auth-root .bolk-chips{display:flex;flex-wrap:wrap;gap:.5rem;margin:0 0 .8rem}'
      + '#bolk-auth-root .bolk-chips button.on{background:linear-gradient(180deg,#ffb03a,#f08c1a);color:#fff;border-color:#d87f16;box-shadow:0 3px 10px rgba(240,140,26,.35)}'
      + '#bolk-auth-root .bolk-switch-label{font-weight:900;color:#7a4d12;align-self:center;margin-right:.15rem}'
      + '#bolk-family-top{margin:0 0 .2rem}'
      + '#bolk-sticky-bar{position:sticky;top:-1.7rem;z-index:9;display:flex;align-items:center;gap:.15rem;margin:-1.7rem -1.6rem .55rem;padding:.5rem 3.2rem .5rem 1.1rem;background:#fffdf4;border-bottom:1.5px solid #f2ead3;border-radius:26px 26px 0 0}'
      + '.bolk-sticky-parent{font-family:inherit;font-weight:900;font-size:.95rem;color:#2e9e5b;background:transparent;border:none;cursor:pointer;padding:.15rem .2rem;text-decoration:underline}'
      + '.bolk-sticky-who{font-weight:900;font-size:.95rem;color:#6b4f26}'
      + '#bolk-auth-root .bolk-child{display:flex;gap:.75rem;align-items:flex-start;border:1px solid #eee3c6;background:linear-gradient(180deg,#fffdf6,#fbf6e7);border-radius:18px;padding:.8rem .9rem;box-shadow:0 2px 8px rgba(58,42,24,.05)}'
      + '#bolk-auth-root .bolk-fam-strip{display:flex;flex-direction:column;gap:.4rem;margin:.15rem 0 .7rem}'
      + '#bolk-auth-root .bolk-fam-box{border:1.5px solid #eee3c6;background:linear-gradient(180deg,#fffdf6,#fbf6e7);border-radius:16px;overflow:hidden}'
      + '#bolk-auth-root .bolk-fam-box.parent{border-color:rgba(184,134,11,.55);background:linear-gradient(180deg,#fffbe9,#fdf3d3)}'
      + '#bolk-auth-root .bolk-fam-head{display:flex;align-items:center;gap:.55rem;width:100%;text-align:left;font-family:inherit;font-size:.94rem;font-weight:800;color:#3a2a18;background:transparent;border:none;padding:.5rem .65rem;cursor:pointer}'
      + '#bolk-auth-root .bolk-fam-head .bolk-avatar{width:32px;height:32px;font-size:.95rem;margin:0}'
      + '#bolk-auth-root .bolk-fam-head .fam-line{flex:1;min-width:0;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:1.35}'
      + '#bolk-auth-root .bolk-fam-head .fam-stars{flex:0 0 auto;white-space:nowrap}'
      + '#bolk-auth-root .bolk-fam-ham{flex:0 0 auto;font-size:1.15rem;line-height:1;color:#6b4f26;border:1.5px solid #e7dcc0;border-radius:10px;padding:.12rem .4rem;background:#fffdf4}'
      + '#bolk-auth-root .bolk-fam-box.open .bolk-fam-ham{background:#fdf0d0;border-color:#b8860b}'
      + '#bolk-auth-root .bolk-fam-body{display:none;padding:0 .75rem .8rem;border-top:1.5px solid rgba(184,134,11,.22)}'
      + '#bolk-auth-root .bolk-fam-box.open .bolk-fam-body{display:block;animation:famRoll .2s ease}'
      + '@keyframes famRoll{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}'
      + '#bolk-auth-root .bolk-fam-continue{display:block;width:100%;text-align:left;font-family:inherit;font-weight:900;font-size:.93rem;color:#1f7a45;background:#eef7ee;border:1.5px solid rgba(46,158,91,.4);border-radius:12px;padding:.5rem .7rem;margin:.6rem 0 .45rem;cursor:pointer}'
      + '#bolk-auth-root .fam-facts{display:flex;flex-wrap:wrap;gap:.2rem .7rem;font-size:.85rem;font-weight:700;color:#6b4f26;margin:.15rem 0 .45rem}'
      + '#bolk-auth-root .bolk-fam-remove{margin-top:.55rem}'
      + '#bolk-auth-root a{color:#2e9e5b;font-weight:700;text-decoration-color:rgba(184,134,11,.45);text-underline-offset:2px}'
      + '#bolk-auth-root input[type="checkbox"],#bolk-auth-root input[type="radio"]{accent-color:#b8860b;width:1.15em;height:1.15em}'
      + '#bolk-auth-root .bolk-chips button{display:flex;align-items:center;gap:.45rem;font-family:inherit;font-weight:800;font-size:.92rem;border:1.5px solid rgba(184,134,11,.4);background:#fffef9;border-radius:999px;padding:.3rem .8rem .3rem .35rem;cursor:pointer};color:#3a2a18}'
      + '#bolk-auth-root .bolk-chips .bolk-avatar{width:30px;height:30px;font-size:.95rem;margin:0}'
      + '#bolk-auth-root .kb-inline:empty{display:none}'
      + '#bolk-auth-root .kb-inline .kp-card{margin-top:.6rem;background:linear-gradient(160deg,#fdf6dd,#fffef9);border:2px solid #b8860b;border-radius:16px;padding:.85rem;text-align:center}'
      + '#bolk-auth-root .kb-inline .kp-qr{display:flex;justify-content:center;margin:.6rem 0}'
      + '#bolk-auth-root .kb-inline .kp-qr svg{width:180px;height:180px}'
      + '#bolk-auth-root .kb-inline .kp-link{word-break:break-all;font-size:.78rem;background:#fff;border:1px solid rgba(184,134,11,.4);border-radius:10px;padding:.45rem .55rem;margin:.4rem 0}'
      + '@media (prefers-reduced-motion: reduce){#bolk-auth-root .bolk-panel{animation:none}#bolk-auth-root .bolk-fam-box.open .bolk-fam-body{animation:none}#bolk-auth-root .bolk-corner-btn,#bolk-auth-root .bolk-btn,#bolk-auth-root .bolk-link,#bolk-auth-root .bolk-panel label.bolk-choice{transition:none}}';
    var st = document.createElement('style');
    st.id = 'bolk-modern-style';
    st.textContent = css;
    document.head.appendChild(st);
  })();
})();

/* =====================================================================
   HEAD-COVERING REMINDER BUBBLE — ENTRY MOMENTS ONLY (Serg, 2026-12-23).
   A small note with the child's teacher kindly invites everyone to
   cover their head before learning. It is an INVITATION, never a gate:
   nothing is blocked, hidden, or changed whether or not it is dismissed.

   Shows at most ONCE per browser session (sessionStorage flag
   'bolkCoverBubble.v1' = '1', set the moment it appears), shared by
   every trigger and across all pages. It shows ONLY at these learning
   moments, and never logged-out (a live account session or a Golden
   Key session is required):
     1. Entering a letter lesson at its first step — classroom.js calls
        window.BOLK_showCoverBubble('learn') from openLesson().
     2. Opening a Parasha book reader — the #scrollOverlay gaining the
        'open' class (books.html, vayechi.html), observed only.
     3. Opening the Bar Mitzvah practice scroll — the same #scrollOverlay
        'open' signal on bar-mitzvah.html, observed only.
     4. Opening a blessing in the Blessings Room — blessings.html calls
        window.BOLK_showCoverBubble('bless') when a blessing's reader
        opens (Serg, 2026-12-28: the reminder belongs to the prayer
        moment too).
   Never on the overview/steps page as a floating pop-up, never while
   browsing logged-out, never mid-activity. No arrival timers.

   WHY THERE IS NO CLASSROOM-ENTRY TRIGGER (Serg-caught, 2026-12-28):
   the note once also fired on classroom.html page entry (inline, at
   the top). But sign-in lands every family IN the Classroom, so the
   entry note spent the session's single showing on page arrival —
   before any learning began — and the Parasha scroll, the moment
   Serg checks, never received it. Page arrival is not a learning
   moment; the Classroom's qualifying moment is the lesson itself
   (trigger 1). The #bolk-cover-entry mount remains in classroom.html,
   unused by this block, in case Serg ever rules the entry back in.
   (Restored 2026-12-28: PR #121's stale working copy had silently
   reverted this removal; PR #125 re-removes it and adds trigger 4.)

   Teacher purity: the note IS the child's teacher, resolved from the
   same records the site already uses — the Golden Key session's teacher
   first (sessionStorage 'bolkKid'), then the Classroom's active profile
   (localStorage 'bolkClassroomSite.v2' -> profiles[lastKey].teacher).
   Anything that is not 'rebecca' is Menachem. Guests get Menachem.

   Sound: the bubble is text only and NEVER makes a sound.
   ===================================================================== */
(function () {
  "use strict";

  var FLAG = 'bolkCoverBubble.v1';
  var TEACHERS = {
    menachem: { name: 'Menachem', face: 'teachers/menachem/face.webp' },
    rebecca: { name: 'Rebecca', face: 'teachers/rebecca/face.webp' }
  };
  var TEXT = {
    bless: 'Before we say a blessing, let\u2019s cover our heads \u2014 a kippah, a hat, or a scarf, whatever you have at home. It helps us remember Who we\u2019re speaking to.',
    scroll: 'Before we open the scroll, let\u2019s cover our heads \u2014 a kippah, a hat, or a scarf, whatever you have at home. It helps us remember Who we\u2019re learning with.',
    learn: 'Before we learn, let\u2019s cover our heads \u2014 a kippah, a hat, or a scarf, whatever you have at home. It helps us remember Who we\u2019re learning with.'
  };

  function pageName() { return ((window.location.pathname || '').split('/').pop() || '').toLowerCase(); }

  /* Logged-out visitors never see the note: a live account session or a
     Golden Key session is required (same token rule classroom.js uses). */
  function hasLiveSession() {
    try { if (sessionStorage.getItem('bolkKid')) return true; } catch (e) {}
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('sb-') === 0 && k.indexOf('-auth-token') > 0) {
          var v = JSON.parse(localStorage.getItem(k) || 'null');
          if (v && v.access_token && (!v.expires_at || v.expires_at * 1000 > Date.now())) return true;
        }
      }
    } catch (e) {}
    return false;
  }
  function alreadyShown() {
    try { return sessionStorage.getItem(FLAG) === '1'; } catch (e) { return false; }
  }
  function markShown() {
    try { sessionStorage.setItem(FLAG, '1'); } catch (e) {}
  }

  /* The child's teacher, from the site's own records (see header). */
  function coverTeacherKey() {
    var card = document.getElementById('menachemAv');            /* the Classroom's own card knows best */
    var t = card && card.getAttribute('data-teacher');
    if (!t) try {
      var kid = JSON.parse(sessionStorage.getItem('bolkKid') || 'null');
      if (kid && kid.teacher) t = kid.teacher;
    } catch (e) {}
    if (!t) {
      try {
        var store = JSON.parse(localStorage.getItem('bolkClassroomSite.v2') || 'null');
        if (store && store.lastKey && store.profiles && store.profiles[store.lastKey]) {
          t = store.profiles[store.lastKey].teacher;
        }
      } catch (e) {}
    }
    return TEACHERS[t] ? t : 'menachem';
  }

  /* Keep an already-open bubble in step with an immediate teacher switch. */
  function paintBubble() {
    var box = document.getElementById('bolk-cover-bubble');
    if (!box) return;
    var t = TEACHERS[coverTeacherKey()];
    var av = box.querySelector('.bcb-avatar'); if (av) av.textContent = t.initial;
    var who = box.querySelector('.bcb-text strong'); if (who) who.textContent = t.name + ' says: ';
  }
  window.addEventListener('bolk-teacher-change', paintBubble);

  var shown = false;
  function showBubble(variant, opts) {
    if (shown || alreadyShown()) return;
    if (!hasLiveSession()) return;
    var inline = !!(opts && opts.inline);
    var mount = (inline && opts.container) ? opts.container : null;
    if (inline && !mount) return;
    shown = true;
    markShown();
    var teacher = TEACHERS[coverTeacherKey()];

    var box = document.createElement('div');
    box.id = 'bolk-cover-bubble';
    box.setAttribute('role', 'note');
    if (inline) box.className = 'inline';

    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'bcb-x';
    x.setAttribute('aria-label', 'Close');
    x.textContent = '\u2715';

    var av = document.createElement('div');
    av.className = 'bcb-avatar';
    av.setAttribute('aria-hidden', 'true');
    av.style.backgroundImage = 'url(' + teacher.face + ')';

    var body = document.createElement('div');
    body.className = 'bcb-body';
    var p = document.createElement('p');
    p.className = 'bcb-text';
    var who = document.createElement('strong');
    who.textContent = teacher.name + ' says: ';
    p.appendChild(who);
    p.appendChild(document.createTextNode(TEXT[variant] || TEXT.learn));
    var ready = document.createElement('button');
    ready.type = 'button';
    ready.className = 'bcb-ready';
    ready.textContent = 'We\u2019re ready';
    body.appendChild(p);
    body.appendChild(ready);

    box.appendChild(x);
    /* In the Classroom the living teacher is already on the page, so
       the note carries no second picture of the same teacher. */
    if (!document.getElementById('helperSlot')) box.appendChild(av);
    box.appendChild(body);
    if (inline) mount.appendChild(box);
    else document.body.appendChild(box);

    if (!inline) {
      /* Slide/fade in on the next frame so the transition runs. */
      var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 30); };
      raf(function () { box.className += ' in'; });
    }

    function dismiss() {
      if (inline) { if (box.parentNode) box.parentNode.removeChild(box); return; }
      box.className += ' out';
      setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 300);
    }
    x.addEventListener('click', dismiss);
    ready.addEventListener('click', dismiss);
  }

  /* The classroom letter-lesson first-step trigger (classroom.js openLesson). */
  window.BOLK_showCoverBubble = function (variant) { showBubble(variant || 'learn'); };

  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  onReady(function () {
    /* (2/3) The Parasha reader and the Bar Mitzvah practice scroll —
       observe-only. The scroll lives in an overlay (#scrollOverlay)
       that gains the class 'open'; watching the class never touches
       the scroll's own behaviour, and if the overlay is already open
       when we arrive, that counts as the opening. */
    var overlay = document.getElementById('scrollOverlay');
    if (overlay && window.MutationObserver) {
      var watch = new MutationObserver(function () {
        if ((' ' + overlay.className + ' ').indexOf(' open ') > -1) {
          showBubble('scroll');
          watch.disconnect();
        }
      });
      watch.observe(overlay, { attributes: true, attributeFilter: ['class'] });
      if ((' ' + overlay.className + ' ').indexOf(' open ') > -1) { showBubble('scroll'); watch.disconnect(); }
    }
  });
})();
