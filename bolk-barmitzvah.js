/* ============================================================================
   Book of Life Kids — bolk-barmitzvah.js — Bar Mitzvah track + aliyah progress
   Phase 1, pieces 3-4 (2026-12-24). Loaded on bar-mitzvah.html.

   * Kid session (Golden Key): each aliyah on the practice ladder shows the
     current step (four steps), and the child can mark "I finished this step"
     or "Practice again". Marks sync through kid_aliyah_push / kid_aliyah_pull
     (the same gate as classroom progress). The Rabbi's own mark is never
     touched from here.
   * Signed-in parent: the finder result can be saved as the child's Bar
     Mitzvah track SUGGESTION (bm_save_suggestion). The browser calculation
     is only a suggestion — the Rabbi confirms the reading and date.
   * Child recordings are mounted by bolk-recordings.js and stay OFF.
   ========================================================================== */
(function () {
  'use strict';

  var STEPS = ['Learn the words', 'Learn the tune', 'Sing it through', 'Bimah-ready'];
  var ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function kidSession() {
    try { var s = JSON.parse(sessionStorage.getItem('bolkKid') || 'null'); return s && s.token && s.grant ? s : null; } catch (e) { return null; }
  }
  function sb() {
    if (window.BOLK && window.BOLK.client) return window.BOLK.client;
    if (!window.__bolkBmSb && window.supabase && window.supabase.createClient) {
      window.__bolkBmSb = window.supabase.createClient(
        'https://brtflcjxriwpdgrmiflm.supabase.co',
        'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO');
    }
    return window.__bolkBmSb || null;
  }

  var kid = kidSession();
  var progress = {};   /* aliyah -> {step, child_mark} */

  /* ---------- kid session: ladder progress sync ---------- */
  function loadKidProgress() {
    var c = sb();
    if (!c || !kid) return Promise.resolve();
    return c.rpc('kid_aliyah_pull', { p_token: kid.token, p_grant: kid.grant }).then(function (r) {
      if (r.error || !r.data) return;
      progress = {};
      r.data.forEach(function (x) { progress[x.aliyah] = { step: x.step, child_mark: x.child_mark }; });
      decorateLadder();
    }, function () {});
  }
  function pushKid(aliyah, step, mark) {
    var c = sb();
    if (!c || !kid) return;
    c.rpc('kid_aliyah_push', {
      p_token: kid.token, p_grant: kid.grant,
      p_aliyah: aliyah, p_step: step, p_mark: mark
    }).then(function (r) {
      if (r.error) return;
      var cur = progress[aliyah] || { step: 0, child_mark: null };
      progress[aliyah] = { step: Math.max(cur.step || 0, step || 0), child_mark: mark || cur.child_mark };
      decorateLadder();
    });
  }

  function decorateLadder() {
    var ladder = $('ladder');
    if (!ladder || !kid) return;
    var cards = ladder.querySelectorAll('.aliyah');
    for (var i = 0; i < cards.length; i++) {
      var n = i + 1;
      var card = cards[i];
      var p = progress[n] || { step: 0, child_mark: null };
      var step = Math.min(4, Math.max(0, Number(p.step) || 0));
      var old = card.querySelector('.bm-prog');
      if (old) old.remove();
      var box = document.createElement('div');
      box.className = 'bm-prog';
      box.style.cssText = 'margin-top:.6rem;padding-top:.55rem;border-top:1px dashed #d9be7f;font-size:.93rem';
      var dots = '';
      for (var d = 0; d < 4; d++) {
        dots += '<span title="' + esc(STEPS[d]) + '" style="display:inline-block;width:12px;height:12px;border-radius:50%;border:2px solid #b8860b;margin-right:3px;' + (d < step ? 'background:#b8860b' : '') + '"></span>';
      }
      box.innerHTML = '<div><strong>Your progress:</strong> ' + dots + ' <span>step ' + step + ' of 4' + (step > 0 ? ' — ' + esc(STEPS[step - 1]) : '') + '</span>'
        + (p.child_mark ? ' <span style="font-weight:800;color:' + (p.child_mark === 'passed' ? '#1f6a35' : '#9a3420') + '">· you marked: ' + esc(p.child_mark === 'passed' ? 'passed' : 'practice again') + '</span>' : '')
        + '</div><div style="margin-top:.35rem;display:flex;gap:.4rem;flex-wrap:wrap">'
        + (step < 4
            ? '<button type="button" class="bolk-btn small" data-bm-step="' + n + '" style="width:auto;display:inline-flex;margin-top:0">✓ I finished this step</button>'
            : '<span style="font-weight:800;color:#1f6a35">✓ Bimah-ready — all four steps done!</span>')
        + '<button type="button" class="bolk-btn ghost small" data-bm-again="' + n + '" style="width:auto;display:inline-flex;margin-top:0">↻ Practice again</button>'
        + '</div>';
      box.addEventListener('click', function (ev) {
        var t = ev.target.closest ? ev.target : null;
        if (!t) return;
        var st = t.closest('[data-bm-step]');
        if (st) {
          var al = Number(st.getAttribute('data-bm-step'));
          var next = Math.min(4, ((progress[al] || {}).step || 0) + 1);
          pushKid(al, next, 'passed');
          return;
        }
        var ag = t.closest('[data-bm-again]');
        if (ag) {
          var al2 = Number(ag.getAttribute('data-bm-again'));
          pushKid(al2, ((progress[al2] || {}).step || 0), 'again');
        }
      });
      card.appendChild(box);
    }
  }

  /* ---------- parent session: save the browser suggestion ---------- */
  var sugShown = false;
  function maybeSuggestionForm() {
    if (kid) return;
    if (sugShown) return;
    if (!window.BMScroll || !window.BMScroll.readResult) return;
    var r = null;
    try { r = window.BMScroll.readResult(); } catch (e) { r = null; }
    if (!r) return;
    var rev = $('reveal');
    if (!rev || rev.querySelector('.bm-track-save')) return;
    sugShown = true;
    var parsha = (r.names || []).join(' & ');
    var iso = '';
    try { var d = new Date(r.shabbatDate); if (!isNaN(d.getTime())) iso = d.toISOString().slice(0, 10); } catch (e) {}
    var box = document.createElement('div');
    box.className = 'bm-track-save';
    box.style.cssText = 'max-width:640px;margin:1rem auto 0;padding:1rem 1.1rem;background:#fffdf4;border:1.5px solid #e7dcc0;border-radius:14px;text-align:left';
    box.innerHTML = '<div style="font-weight:900;margin-bottom:.35rem">💾 Save this as your child\'s Bar Mitzvah track (a suggestion)</div>'
      + '<p style="font-size:.9rem;color:#7c6a4d;margin:.2rem 0 .5rem">The browser worked this out. Save it so the Rabbi you link can confirm or change the reading and the date.</p>'
      + '<label style="font-weight:800;font-size:.9rem;display:block">Child<select class="bm-save-child" style="width:100%;font:inherit;padding:.5rem .6rem;border:2px solid #e7dcc0;border-radius:10px;margin-top:.2rem"></select></label>'
      + '<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem">'
      + '<span style="flex:1;min-width:160px"><label style="font-weight:800;font-size:.9rem">Reading Parasha</label><input type="text" class="bm-save-parsha" value="' + esc(parsha) + '" style="width:100%;font:inherit;padding:.5rem .6rem;border:2px solid #e7dcc0;border-radius:10px;margin-top:.2rem"></span>'
      + '<span style="min-width:170px"><label style="font-weight:800;font-size:.9rem">Ceremony date</label><input type="date" class="bm-save-date" value="' + esc(iso) + '" style="width:100%;font:inherit;padding:.5rem .6rem;border:2px solid #e7dcc0;border-radius:10px;margin-top:.2rem"></span>'
      + '</div><p style="margin-top:.55rem"><button type="button" class="bolk-btn small bm-save-go" style="width:auto;display:inline-flex">Save suggestion</button> <span class="bolk-msg bm-save-msg" role="status"></span></p>';
    rev.appendChild(box);
    var c = sb();
    if (!c || !window.BOLK || !window.BOLK.myChildren) { box.remove(); sugShown = false; return; }
    window.BOLK.myChildren().then(function (kids) {
      var sel = box.querySelector('.bm-save-child');
      if (!kids.length) {
        sel.innerHTML = '<option value="">Add a child in your account first</option>';
      } else {
        sel.innerHTML = kids.map(function (k) { return '<option value="' + esc(k.id) + '">' + esc(k.name) + '</option>'; }).join('');
      }
    });
    var recHost = document.createElement('div');
    recHost.className = 'bm-rec-host';
    box.appendChild(recHost);
    var mountRec = function () {
      if (!window.BOLK_RECORDINGS) return;
      var sel2 = box.querySelector('.bm-save-child');
      if (sel2 && sel2.value) window.BOLK_RECORDINGS.mountForChild(recHost, sel2.value, {});
    };
    box.querySelector('.bm-save-child').addEventListener('change', mountRec);
    setTimeout(mountRec, 400);
    box.querySelector('.bm-save-go').addEventListener('click', function () {
      var btn = this;
      var msgEl = box.querySelector('.bm-save-msg');
      var childId = box.querySelector('.bm-save-child').value;
      var pq = box.querySelector('.bm-save-parsha').value.trim();
      var dq = box.querySelector('.bm-save-date').value;
      if (!childId) { msgEl.textContent = 'Add a child in your account first.'; msgEl.style.color = '#c0392b'; return; }
      if (!pq) { msgEl.textContent = 'Type the reading Parasha.'; msgEl.style.color = '#c0392b'; return; }
      btn.disabled = true;
      msgEl.textContent = 'Saving…'; msgEl.style.color = '#7c6a4d';
      c.rpc('bm_save_suggestion', { p_child: childId, p_reading_parsha: pq, p_ceremony_date: dq || null }).then(function (r) {
        btn.disabled = false;
        if (r.error) { msgEl.textContent = 'Could not save just now.'; msgEl.style.color = '#c0392b'; return; }
        msgEl.textContent = r.data && r.data.confirmed ? 'Saved. Your Rabbi will see the confirmed track.' : 'Saved as a suggestion. Your Rabbi confirms it.';
        msgEl.style.color = '#2f6b1f';
      }, function () { btn.disabled = false; msgEl.textContent = 'Could not save just now.'; msgEl.style.color = '#c0392b'; });
    });
  }

  /* Watch the ladder + reveal so the controls follow the finder result. */
  function watch() {
    var ladder = $('ladder');
    if (ladder && window.MutationObserver) {
      new MutationObserver(function () {
        if (kid) decorateLadder();
        sugShown = false;
        maybeSuggestionForm();
      }).observe(ladder, { childList: true });
    }
    var rev = $('reveal');
    if (rev && window.MutationObserver) {
      new MutationObserver(function () { sugShown = false; maybeSuggestionForm(); })
        .observe(rev, { attributes: true, childList: true, subtree: true });
    }
    if (kid) loadKidProgress();
    maybeSuggestionForm();
  }

  /* The recordings recorder is mounted by the parent-session suggestion form
     above through BOLK_RECORDINGS.mountForChild; it renders nothing while the
     feature is OFF (kill switch + database setting). */
  watch();
})();
