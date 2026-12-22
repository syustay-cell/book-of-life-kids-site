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
 *   - adds a floating "My Room" home button and a speaker button that
 *     reads the page's main heading and first instruction aloud.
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
      kidChecked = true; syncSpk();
      if (sess.rooms.speakers === false) { var mSpk = document.getElementById('menachemSpk'); if (mSpk) mSpk.remove(); }
      sess.first_name = d.first_name; sess.child_key = d.child_key; sess.lane = d.lane; sess.teacher = d.teacher || sess.teacher || 'menachem';
      save();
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

  /* The kid-bar speaker is drawn ONLY after the server confirms the
     parent's speaker choice (kidChecked) — an OFF choice must never
     flash a speaker at first paint (defect found 2026-12-21). */
  var kidChecked = false, kidBarEl = null, kidSpkEl = null;
  function syncSpk() {
    if (!kidBarEl || !kidSpkEl) return;
    if (sess.rooms && sess.rooms.speakers === false) { if (kidSpkEl.isConnected) kidSpkEl.remove(); return; }
    if (kidChecked && !kidSpkEl.isConnected) kidBarEl.appendChild(kidSpkEl);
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
    var spk = document.createElement('button');
    spk.type = 'button'; spk.id = 'bolkKidSpk'; spk.textContent = '🔊 Hear this page';
    spk.style.cssText = 'font-weight:800;color:#2e9e5b;background:#eef7ee;border:1.5px solid rgba(46,158,91,.35);border-radius:999px;padding:.5rem .9rem;cursor:pointer;font-family:inherit';
    spk.addEventListener('click', function () {
      var bits = [];
      var h = document.querySelector('h1') || document.querySelector('h2');
      if (h) bits.push(h.textContent.trim());
      var p = document.querySelector('.intro, .section-sub, main p, .card p');
      if (p) bits.push(p.textContent.trim());
      var text = bits.join('. ');
      /* Play/stop toggle (Serg's rule, 2026-12-21): tap to hear the
         page, tap the same speaker again to stop it. */
      if (text) window.BOLK_AUDIO.speakToggle(spk, text);
    });
    bar.appendChild(label); bar.appendChild(home);
    kidBarEl = bar; kidSpkEl = spk; syncSpk();
    document.body.appendChild(bar);
    document.body.style.paddingBottom = '5.2rem';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyChrome);
  else applyChrome();
})();
