/* Book of Life Kids — KID MODE guard (Golden Key, 2026-12-21).
 *
 * Loaded after bolk-auth.js on the kid-facing pages. When a Golden Key
 * session is active in this tab (sessionStorage 'bolkKid', set by
 * kid.html), this script:
 *   - validates the grant once per page (kid_check) and refreshes the
 *     room set — a room a parent switched off is gone on the next page;
 *   - enforces the scope: if this page's room is not on her key, it
 *     bounces back to kid.html;
 *   - strips the commercial/parent surfaces (nav links to Shop,
 *     Membership, Sponsor, Events; the account corner; the cart) — in
 *     kid mode they are not rendered;
 *   - re-points the account layer's listen/score calls to the kid
 *     versions, so her listens count against the family's cap and her
 *     scores land in the same store under her own key;
 *   - adds a floating "My Room" home button. (Piece 2, 2026-12-21:
 *     the bar's old "Hear this page" speaker is DELETED — it read
 *     arbitrary page text in the device voice, and no recorded clip
 *     exists for arbitrary text. The bar is navigation only now.)
 * With no kid session, it does nothing at all.
 */
(function () {
  "use strict";
  var sess = null;
  try { sess = JSON.parse(sessionStorage.getItem('bolkKid') || 'null'); } catch (e) {}
  if (!sess || !sess.token || !sess.grant) return;

  var PAGE_ROOM = {
    'classroom.html': 'classroom', 'play.html': 'games',
    'birthday.html': 'birthday', 'listen.html': 'listen',
    'watch.html': 'listen', 'books.html': 'books',
    'vayechi.html': 'scroll', 'haazinu.html': 'listen',
    'haazinu-little.html': 'listen', 'bar-mitzvah.html': 'barmitzvah'
  };
  var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var room = PAGE_ROOM[page];
  if (!room) return; // not a kid-facing page: kid mode simply doesn't apply

  var rooms = sess.rooms || {};
  if (!rooms[room]) { location.replace('kid.html?t=' + encodeURIComponent(sess.token)); return; }

  var SUPABASE_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';
  var sb = null;
  try { sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); } catch (e) {}

  function save() { try { sessionStorage.setItem('bolkKid', JSON.stringify(sess)); } catch (e) {} }

  /* ---- validate + refresh rooms (once per page) ---- */
  if (sb) {
    sb.rpc('kid_check', { p_token: sess.token, p_grant: sess.grant }).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.status !== 'ok') {
        try { sessionStorage.removeItem('bolkKid'); } catch (e) {}
        location.replace('kid.html?t=' + encodeURIComponent(sess.token));
        return;
      }
      sess.rooms = d.rooms || {}; sess.full_access = !!d.full_access;
      applySpeakerOff();
      if (sess.rooms.speakers === false) { var mSpk = document.getElementById('menachemSpk'); if (mSpk) mSpk.remove(); }
      sess.first_name = d.first_name; sess.child_key = d.child_key; sess.lane = d.lane; sess.teacher = d.teacher || sess.teacher || 'menachem';
      save();
      /* The parent may have switched her teacher: refresh the device
         store and tell the classroom helper to re-render at once. */
      try {
        var rawT = localStorage.getItem('bolkClassroomSite.v2');
        var stT = rawT ? JSON.parse(rawT) : {};
        if (!stT.profiles) stT.profiles = {};
        var tk = sess.child_key || '';
        if (tk) {
          if (!stT.profiles[tk]) stT.profiles[tk] = { name: sess.first_name || '', birthDate: '', done: {} };
          stT.profiles[tk].teacher = sess.teacher;
          localStorage.setItem('bolkClassroomSite.v2', JSON.stringify(stT));
          window.dispatchEvent(new CustomEvent('bolk-teacher-change', { detail: { key: tk, teacher: sess.teacher } }));
        }
      } catch (e) {}
      if (!sess.rooms[room]) location.replace('kid.html?t=' + encodeURIComponent(sess.token));
    }).catch(function () {});
  }

  /* ---- re-point the account layer's kid-relevant calls ---- */
  function shim() {
    if (!window.BOLK || !sb) return;
    window.BOLK.recordListen = function () {
      return sb.rpc('kid_record_listen', { p_token: sess.token, p_grant: sess.grant })
        .then(function (r) { if (r.error) throw r.error; return r.data; });
    };
    window.BOLK.reportScore = function (game, points, stars) {
      return sb.rpc('kid_record_score', {
        p_token: sess.token, p_grant: sess.grant,
        p_game: game, p_points: points, p_stars: stars
      }).then(function (r) { if (r.error) throw r.error; return r.data; });
    };
    window.BOLK.hasFullAccess = function () { return Promise.resolve(!!sess.full_access); };
    /* Classroom progress sync (2026-12-21): inside her key, her
       completions write to the same server ledger the parent reads. */
    window.BOLK.classroomPullAll = function () {
      return sb.rpc('kid_classroom_pull', { p_token: sess.token, p_grant: sess.grant })
        .then(function (r) {
          if (r.error) throw r.error;
          return (r.data || []).map(function (x) { return { child_key: sess.child_key, item: x.item, done_on: x.done_on }; });
        });
    };
    window.BOLK.classroomPush = function (childKey, items) {
      return sb.rpc('kid_classroom_push', { p_token: sess.token, p_grant: sess.grant, p_items: items || [] })
        .then(function (r) { if (r.error) throw r.error; return r.data; });
    };
    window.BOLK.activeChild = function () {
      return { key: sess.child_key, name: sess.first_name || '', teacher: sess.teacher || 'menachem' };
    };
  }
  if (window.BOLK) shim();
  else document.addEventListener('DOMContentLoaded', shim);

  /* ---- kid mode: the Classroom picker never renders ----
     The Golden Key already says who is learning. Set the classroom
     identity from the key's child_key and hide the whole picker —
     no name/birthdate form, no switching into a sibling's profile. */
  function applyKidClassroom() {
    if (page !== 'classroom.html') return;
    var picker = document.querySelector('.picker');
    if (!picker) return;
    if (sess.rooms && sess.rooms.speakers === false) {
      var ms = document.getElementById('menachemSpeak');
      if (ms) ms.style.display = 'none';
    }
    var trySet = function () {
      if (sess.child_key === 'parent' && window.BOLK_setActiveProfile) {
        window.BOLK_setActiveProfile('parent', sess.first_name || 'Parent', '');
        picker.style.display = 'none';
        return true;
      }
      if (sess.child_key && window.BOLK_setProfileByKey && window.BOLK_setProfileByKey(sess.child_key)) {
        picker.style.display = 'none';
        return true;
      }
      return false;
    };
    if (!trySet()) { setTimeout(trySet, 900); setTimeout(trySet, 2200); }
  }

  /* Golden Key speakers-off (Piece 2): no speakers drawn, no sound.
     The governor's gate already silences every governed voice from
     this session's rooms map; the teacher's voice switch hides
     itself the same way. The scroll pages' read-along button is not
     governor-drawn, so it is kept undrawn here. */
  function applySpeakerOff() {
    if (!sess.rooms || sess.rooms.speakers !== false) return;
    var ss = document.getElementById('scrollSpeak');
    if (ss) ss.style.display = 'none';
    var ms = document.getElementById('menachemSpeak');
    if (ms) ms.style.display = 'none';
  }

  /* ---- strip commerce + account surfaces, add kid chrome ---- */
  function applyChrome() {
    applyKidClassroom();
    var kill = ['shop.html', 'membership.html', 'sponsor.html', 'events.html'];
    document.querySelectorAll('a').forEach(function (a) {
      var h = (a.getAttribute('href') || '').toLowerCase();
      if (kill.some(function (k) { return h.indexOf(k) >= 0; })) a.style.display = 'none';
    });
    ['bolk-auth-root', 'bolk-cart-root'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    document.querySelectorAll('.cart-btn,#cartBtn,[data-cart]').forEach(function (el) { el.style.display = 'none'; });

    if (document.getElementById('bolkKidBar')) return;
    var bar = document.createElement('div');
    bar.id = 'bolkKidBar';
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:9999;display:flex;gap:.5rem;align-items:center;background:rgba(255,253,246,.97);border:1.5px solid rgba(184,134,11,.5);border-radius:999px;padding:.45rem .6rem;box-shadow:0 14px 32px rgba(58,42,24,.25);font-family:Nunito,-apple-system,\'Segoe UI\',Roboto,Arial,sans-serif';
    var label = document.createElement('span');
    label.textContent = '🔑 ' + (sess.first_name || 'My Room');
    label.style.cssText = 'font-weight:900;color:#2e9e5b;padding:0 .35rem';
    var home = document.createElement('a');
    home.href = 'kid.html?t=' + encodeURIComponent(sess.token);
    home.textContent = '🏠 My Room';
    home.style.cssText = 'font-weight:900;color:#3a2a18;text-decoration:none;background:linear-gradient(180deg,#f6dd8f,#e8c96a);border-radius:999px;padding:.5rem .95rem';
    bar.appendChild(label); bar.appendChild(home);
    document.body.appendChild(bar);
    applySpeakerOff();
    document.body.style.paddingBottom = '5.2rem';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyChrome);
  else applyChrome();
})();

/* =====================================================================
   HEAD-COVERING REMINDER BUBBLE — KID ROOM PORT (2026-12-22).
   Append-only section; the IIFE above is untouched.

   The original bubble lives in bolk-auth.js + bolk-modern.css, but
   the kid room's home, kid.html, loads NEITHER file — so this port
   carries the bubble on bolk-kid.js, the script the kid room's
   pages share. It is the SAME bubble, not a second one:
     - same sessionStorage flag 'bolkCoverBubble.v1', set the moment
       it appears, so across every surface it shows at most ONCE per
       session — whichever copy fires first, the other stays silent,
       and an already-rendered #bolk-cover-bubble is never duplicated;
     - same words (scroll + learn variants), same "We're ready" and
       ✕ dismissals, non-modal, never a gate — nothing is blocked,
       hidden, or changed whether or not it is dismissed;
     - text only, no sound ever, so Golden Key speakers-off needs
       no gate here either;
     - the teacher is the child's own, read fresh from the Golden
       Key session record (sessionStorage 'bolkKid' -> teacher) at
       the moment the bubble appears: 'rebecca' -> Rebecca (ר),
       anything else -> Menachem (מ) — the same normalization the
       rest of the kid room uses;
     - the styles are the #bolk-cover-bubble rules from
       bolk-modern.css, injected from JS only when the page does
       not already carry them (kid.html has no stylesheet for
       them; the room pages load bolk-modern.css, so there the
       injection is skipped), house palette only, with the
       prefers-reduced-motion rules included.

   Triggers (observe-only — this section never touches kid.html's
   room logic or any page's controls):
     1. kid.html — room entry: a MutationObserver watches
        #roomCard's 'hidden' attribute; when the room opens (the
        welcome renders in the same breath), the bubble follows.
        NOTE: kid.html does not load bolk-kid.js today (its scripts
        are the supabase CDN, bolk-audio.js and its inline script),
        so this trigger is armed but inert until the file is loaded
        there — named in the build report. The scroll door itself
        is not intercepted: it navigates to vayechi.html, where
        trigger 2 fires.
     2. vayechi.html — the Parsha scroll room itself (PAGE_ROOM
        'scroll'): on arrival, and when the in-page scroll overlay
        (#scrollOverlay) gains its 'open' class — the same
        observe-only watch bolk-auth.js uses, so the port stands
        on its own in kid mode. Only with a live Golden Key session
        whose key holds the scroll room; parent-side visits to the
        page remain bolk-auth.js's bubble's business.
   ===================================================================== */
(function () {
  "use strict";

  var FLAG = 'bolkCoverBubble.v1';
  var TEACHERS = {
    menachem: { name: 'Menachem', initial: 'מ' },
    rebecca: { name: 'Rebecca', initial: 'ר' }
  };
  var TEXT = {
    scroll: 'Before we open the scroll, let\u2019s cover our heads \u2014 a kippah, a hat, or a scarf, whatever you have at home. It helps us remember Who we\u2019re learning with.',
    learn: 'Before we learn, let\u2019s cover our heads \u2014 a kippah, a hat, or a scarf, whatever you have at home. It helps us remember Who we\u2019re learning with.'
  };
  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  if (page !== 'kid.html' && page !== 'vayechi.html') return;

  function alreadyShown() {
    try { return sessionStorage.getItem(FLAG) === '1'; } catch (e) { return false; }
  }
  function markShown() {
    try { sessionStorage.setItem(FLAG, '1'); } catch (e) {}
  }
  function kidSession() {
    try { return JSON.parse(sessionStorage.getItem('bolkKid') || 'null'); } catch (e) { return null; }
  }
  /* The child's teacher, from the Golden Key session record — read
     at show time, so the kid_check refresh in the IIFE above (which
     re-saves sess.teacher) is already reflected. */
  function coverTeacher() {
    var sess = kidSession();
    var t = sess && sess.teacher;
    return TEACHERS[t] ? TEACHERS[t] : TEACHERS.menachem;
  }

  /* The bubble's styles — the #bolk-cover-bubble section of
     bolk-modern.css, verbatim (house palette only). Injected only
     when no loaded stylesheet already carries these rules. */
  var CSS = [
    '#bolk-cover-bubble{',
    '  position:fixed; left:14px; bottom:14px; z-index:10002;',
    '  display:flex; align-items:flex-start; gap:.65rem;',
    '  max-width:330px; width:calc(100vw - 28px);',
    '  background:linear-gradient(180deg,#fffdf4,#f7ecd2);',
    '  border:1.5px solid #b8860b; border-radius:18px;',
    '  box-shadow:0 14px 34px rgba(58,42,24,.22);',
    '  padding:.75rem .85rem .8rem .75rem;',
    "  font-family:Nunito,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;",
    '  color:#6b4f26;',
    '  opacity:0; transform:translateY(14px);',
    '  transition:opacity .35s ease, transform .35s ease;',
    '}',
    '#bolk-cover-bubble.in{ opacity:1; transform:translateY(0); }',
    '#bolk-cover-bubble.out{ opacity:0; transform:translateY(8px); }',
    '#bolk-cover-bubble .bcb-avatar{',
    '  flex:0 0 auto; width:46px; height:46px; border-radius:50%;',
    '  background:#2e9e5b; border:2px solid #b8860b; color:#f7ecd2;',
    '  display:flex; align-items:center; justify-content:center;',
    '  font-size:1.4rem; font-weight:900; line-height:1;',
    '  animation:bolkCoverBob 3.2s ease-in-out infinite;',
    '}',
    '@keyframes bolkCoverBob{',
    '  0%,100%{ transform:translateY(0) rotate(-2.5deg); }',
    '  50%{ transform:translateY(-3px) rotate(2.5deg); }',
    '}',
    '#bolk-cover-bubble .bcb-body{ flex:1 1 auto; min-width:0; }',
    '#bolk-cover-bubble .bcb-text{ margin:0; font-size:.95rem; line-height:1.45; }',
    '#bolk-cover-bubble .bcb-text strong{ color:#2e9e5b; }',
    '#bolk-cover-bubble .bcb-ready{',
    '  margin-top:.55rem; font-family:inherit; font-weight:800; font-size:.92rem;',
    '  background:#2e9e5b; border:1.5px solid #2e9e5b; color:#fff;',
    '  border-radius:999px; padding:.45rem 1.1rem; cursor:pointer; min-height:40px;',
    '}',
    '#bolk-cover-bubble .bcb-ready:hover{ background:#1f7a45; border-color:#1f7a45; }',
    '#bolk-cover-bubble .bcb-x{',
    '  position:absolute; top:.3rem; right:.45rem;',
    '  background:none; border:none; cursor:pointer;',
    '  color:#6b4f26; font-size:.95rem; line-height:1; padding:.3rem;',
    '  font-family:inherit;',
    '}',
    '@media (prefers-reduced-motion: reduce){',
    '  #bolk-cover-bubble{ transition:none; }',
    '  #bolk-cover-bubble .bcb-avatar{ animation:none; }',
    '}'
  ].join('\n');

  function stylesPresent() {
    try {
      for (var i = 0; i < document.styleSheets.length; i++) {
        var rules = null;
        try { rules = document.styleSheets[i].cssRules; } catch (e) { continue; }
        if (!rules) continue;
        for (var j = 0; j < rules.length; j++) {
          if (rules[j].selectorText && rules[j].selectorText.indexOf('#bolk-cover-bubble') > -1) return true;
        }
      }
    } catch (e) {}
    return false;
  }
  function ensureStyles() {
    if (document.getElementById('bolk-cover-bubble-css')) return;
    if (stylesPresent()) return;
    var st = document.createElement('style');
    st.id = 'bolk-cover-bubble-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  var shown = false;
  function showBubble(variant) {
    if (shown || alreadyShown()) return;
    /* Another copy (bolk-auth.js, on the room pages) already put the
       bubble on this page — that IS the one show for the session. */
    if (document.getElementById('bolk-cover-bubble')) { shown = true; markShown(); return; }
    shown = true;
    markShown();
    ensureStyles();
    var teacher = coverTeacher();

    var box = document.createElement('div');
    box.id = 'bolk-cover-bubble';
    box.setAttribute('role', 'note');

    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'bcb-x';
    x.setAttribute('aria-label', 'Close');
    x.textContent = '✕';

    var av = document.createElement('div');
    av.className = 'bcb-avatar';
    av.setAttribute('aria-hidden', 'true');
    av.textContent = teacher.initial;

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
    box.appendChild(av);
    box.appendChild(body);
    document.body.appendChild(box);

    /* Slide/fade in on the next frame so the transition runs. */
    var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 30); };
    raf(function () { box.className += ' in'; });

    function dismiss() {
      box.className += ' out';
      setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 300);
    }
    x.addEventListener('click', dismiss);
    ready.addEventListener('click', dismiss);
  }

  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  if (page === 'kid.html') {
    /* (1) Room entry — observe-only. kid.html's own enterRoom()
       unhides #roomCard and fills the welcome line in one motion;
       watching the 'hidden' attribute never touches her controls,
       and the observer's callback runs after that motion, so the
       welcome has rendered by the time the bubble follows. */
    onReady(function () {
      var rc = document.getElementById('roomCard');
      if (!rc) return;
      var fired = false;
      var tryShow = function () {
        if (fired || rc.hidden !== false) return;
        fired = true;
        setTimeout(function () { showBubble('learn'); }, 900);
      };
      if (window.MutationObserver) {
        new MutationObserver(tryShow).observe(rc, { attributes: true, attributeFilter: ['hidden'] });
      }
      tryShow(); /* the room may already be open (returning session) */
    });
    return;
  }

  /* (2) vayechi.html — the Parsha scroll room itself. Kid sessions
     only, and only when her key holds the scroll room (otherwise the
     IIFE above is already bouncing her back to kid.html). */
  var sess = kidSession();
  if (!sess || !sess.grant) return;
  if (sess.rooms && sess.rooms.scroll === false) return;
  onReady(function () {
    /* Arrival — a gentle moment after the page settles. */
    setTimeout(function () { showBubble('scroll'); }, 900);

    /* The in-page scroll opening — observe-only, the same watch
       bolk-auth.js uses: the overlay (#scrollOverlay) gaining its
       'open' class. Already open on arrival counts as the opening. */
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
