/* ============================================================================
   Book of Life Kids — bolk-rabbi.js — the Rabbi dashboard (Phase 1, 2026-12-24)
   Loaded only on rabbi.html. Standalone sign-in (Supabase Auth, publishable
   key). A signed-in user whose profile role is 'rabbi' lands on his students.

   Data comes ONLY from the scoped database functions (F10):
     rabbi_dashboard()          — linked students, scoped educational view,
                                  ordered by newest unheard recording first
     rabbi_my_code()            — his family code (names the Rabbi only)
     rabbi_issue_code()         — replace the code
     rabbi_revoke_code()        — revoke the code
     rabbi_respond_request()    — accept / decline a family's request
     bm_confirm()               — confirm/change the reading Parasha + date
     bm_set_readiness()         — readiness mark
     rabbi_mark_aliyah()        — explicit passed / again mark (never auto)
     rabbi_mark_listened()      — heard only; listening never marks passed
     rabbi_add_feedback()       — answer by typing or by voice
   Direct table reads are not used for student data. A rabbi reads no full
   child row.
   ========================================================================== */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';
  var SITE = 'https://bookoflifekids.com';
  if (!window.supabase || !window.supabase.createClient) return;
  var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  var ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'];
  var STEPS = ['Learn the words', 'Learn the tune', 'Sing it through', 'Bimah-ready'];
  var state = { user: null, profile: null, dash: null, code: null, voice: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function msg(id, text, kind) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function fmtDate(ts) {
    if (!ts) return '';
    try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return ''; }
  }
  function fmtDur(sec) {
    var s = Math.round(Number(sec) || 0);
    var m = Math.floor(s / 60);
    return m + ':' + String(s % 60).padStart(2, '0');
  }
  function show(id) {
    ['rabbi-login', 'rabbi-forbidden', 'rabbi-app'].forEach(function (x) {
      var el = $(x); if (el) el.classList.toggle('hidden', x !== id);
    });
  }

  /* ---------- auth ---------- */
  $('rabbi-login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    msg('rabbi-login-msg', 'Logging in…');
    sb.auth.signInWithPassword({
      email: $('rabbi-email').value.trim(),
      password: $('rabbi-password').value
    }).then(function (r) {
      if (r.error) { msg('rabbi-login-msg', 'That email and password do not match. Please try again.', 'err'); return; }
      msg('rabbi-login-msg', '');
      boot();
    }, function () { msg('rabbi-login-msg', 'Log in could not open just now. Please try again.', 'err'); });
  });
  function signOut() { sb.auth.signOut().then(function () { window.location.reload(); }); }
  $('rabbi-logout').addEventListener('click', signOut);
  $('rabbi-wrong-logout').addEventListener('click', signOut);

  function boot() {
    sb.auth.getSession().then(function (r) {
      var sess = r && r.data ? r.data.session : null;
      state.user = sess ? sess.user : null;
      if (!state.user) { show('rabbi-login'); return; }
      if (!state.user.email_confirmed_at) { show('rabbi-login'); msg('rabbi-login-msg', 'Please confirm your email first.', 'err'); return; }
      sb.from('profiles').select('id,role,display_name,email').eq('id', state.user.id).single().then(function (pr) {
        if (pr.error || !pr.data) { show('rabbi-login'); msg('rabbi-login-msg', 'We could not open your account just now.', 'err'); return; }
        state.profile = pr.data;
        if (pr.data.role !== 'rabbi') {
          $('rabbi-forbidden-who').textContent = 'You are signed in as ' + (pr.data.email || state.user.email || '') + '. Student progress is only on a rabbi account.';
          show('rabbi-forbidden');
          return;
        }
        $('rabbi-who').textContent = pr.data.display_name || 'Rabbi';
        show('rabbi-app');
        loadCode();
        loadDashboard();
      }, function () { show('rabbi-login'); msg('rabbi-login-msg', 'We could not open your account just now.', 'err'); });
    });
  }

  /* ---------- the family code ---------- */
  function codeLink(code) { return SITE + '/rabbi-link.html?code=' + encodeURIComponent(code); }
  function loadCode() {
    sb.rpc('rabbi_my_code').then(function (r) {
      if (r.error) { $('rabbi-code').innerHTML = '<p class="note">Your code could not load just now.</p>'; return; }
      state.code = r.data || {};
      renderCode();
    }, function () { $('rabbi-code').innerHTML = '<p class="note">Your code could not load just now.</p>'; });
  }
  function renderCode() {
    var box = $('rabbi-code');
    var d = state.code || {};
    if (!d.active || !d.code) {
      box.innerHTML = '<p class="note">Your code is off. No family can use it right now.</p>'
        + '<button type="button" class="btn" id="rabbi-code-new">Make a new code</button>';
      $('rabbi-code-new').addEventListener('click', replaceCode);
      return;
    }
    box.innerHTML = '<div class="codebox" id="rabbi-code-text">' + esc(d.code) + '</div>'
      + '<div class="qr" id="rabbi-qr" aria-label="QR code for your family link"></div>'
      + '<p class="note" style="text-align:center">Or share this link: <a href="' + esc(codeLink(d.code)) + '">' + esc(codeLink(d.code)) + '</a></p>'
      + '<div class="row" style="justify-content:center;margin-top:.5rem">'
      + '<button type="button" class="btn ghost small" id="rabbi-code-copy">📋 Copy code</button>'
      + '<button type="button" class="btn ghost small" id="rabbi-code-new">Replace code</button>'
      + '<button type="button" class="btn ghost small" id="rabbi-code-off">Revoke code</button></div>'
      + '<p class="note" style="text-align:center">Replacing or revoking the code stops the old code at once. Links already accepted stay until a family ends them.</p>';
    try {
      if (window.qrcode) {
        var qr = window.qrcode(0, 'M');
        qr.addData(codeLink(d.code)); qr.make();
        $('rabbi-qr').innerHTML = qr.createSvgTag({ cellSize: 5, margin: 6, scalable: true });
      }
    } catch (e) {}
    $('rabbi-code-copy').addEventListener('click', function () {
      var done = function () { msg('rabbi-msg', 'Code copied.', 'ok'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(d.code).then(done, done);
      else done();
    });
    $('rabbi-code-new').addEventListener('click', replaceCode);
    $('rabbi-code-off').addEventListener('click', function () {
      if (!window.confirm('Revoke your family code? No family can use it until you make a new one.')) return;
      sb.rpc('rabbi_revoke_code').then(function (r) {
        if (r.error) { msg('rabbi-msg', 'Could not revoke the code just now.', 'err'); return; }
        msg('rabbi-msg', 'Your code is revoked.', 'ok');
        loadCode();
      });
    });
  }
  function replaceCode() {
    sb.rpc('rabbi_issue_code').then(function (r) {
      if (r.error) { msg('rabbi-msg', 'Could not make a new code just now.', 'err'); return; }
      state.code = r.data || {};
      msg('rabbi-msg', 'A new code is live. The old code no longer works.', 'ok');
      renderCode();
    });
  }

  /* ---------- dashboard data ---------- */
  function loadDashboard() {
    sb.rpc('rabbi_dashboard').then(function (r) {
      if (r.error) {
        $('rabbi-students').innerHTML = '<div class="card"><p class="note">⚠️ Your students could not load just now. Please try again in a moment.</p></div>';
        return;
      }
      state.dash = r.data || { students: [], requests: [] };
      renderRequests();
      renderStudents();
    }, function () {
      $('rabbi-students').innerHTML = '<div class="card"><p class="note">⚠️ Your students could not load just now. Please try again in a moment.</p></div>';
    });
  }

  function renderRequests() {
    var box = $('rabbi-requests');
    var reqs = (state.dash && state.dash.requests) || [];
    var card = $('rabbi-requests-card');
    if (!reqs.length) { box.innerHTML = '<p class="note">No new requests right now.</p>'; return; }
    if (card) card.classList.add('req');
    box.innerHTML = reqs.map(function (q) {
      return '<div class="rec"><span class="meta"><strong>' + esc(q.child_name) + '</strong> · level ' + esc(q.lane)
        + ' <span class="note">· asked ' + esc(fmtDate(q.requested_at)) + '</span></span>'
        + '<button type="button" class="btn green small" data-req="' + esc(q.link_id) + '" data-accept="1">Accept</button>'
        + '<button type="button" class="btn ghost small" data-req="' + esc(q.link_id) + '" data-accept="0">Decline</button></div>';
    }).join('');
  }

  function renderStudents() {
    var box = $('rabbi-students');
    var students = (state.dash && state.dash.students) || [];
    if (!students.length) {
      box.innerHTML = '<div class="card"><h2>🎓 My students</h2><p class="note">No students linked yet. Share your family code above — when a family asks and you accept, the student appears here.</p></div>';
      return;
    }
    box.innerHTML = students.map(renderStudent).join('');
    renderRecordingLists();
  }

  function renderStudent(s) {
    var id = esc(s.child_id);
    var unheard = Number(s.unheard) || 0;
    var parsha = s.reading_parsha || '';
    var sug = s.suggested_reading_parsha || '';
    var date = s.ceremony_date || '';
    var sugDate = s.suggested_ceremony_date || '';
    var confirmed = !!s.confirmed_at;
    var days = s.days_until;
    var countdown = '';
    if (date && days != null) {
      countdown = days > 0 ? (days + ' day' + (days === 1 ? '' : 's') + ' to go')
        : days === 0 ? 'That is today! 🎉' : 'Already celebrated 🎉';
    }
    var h = '<div class="student" data-student="' + id + '">';
    h += '<div class="row spread"><h3>' + esc(s.name) + ' <span class="pill">level ' + esc(s.lane) + '</span></h3>'
      + (unheard > 0 ? '<span class="pill new">🔔 ' + unheard + ' new recording' + (unheard === 1 ? '' : 's') + '</span>' : '')
      + '</div>';

    /* The track: reading Parasha + ceremony date, confirmed by the Rabbi */
    h += '<div class="track">';
    if (confirmed && parsha) {
      h += '<p class="note" style="margin:.2rem 0"><strong>Reading:</strong> Parasha ' + esc(parsha)
        + (date ? ' · <strong>Ceremony:</strong> ' + esc(date) + (countdown ? ' (' + esc(countdown) + ')' : '') : '')
        + ' · <span class="pill passed">confirmed by you ' + esc(fmtDate(s.confirmed_at)) + '</span></p>';
    } else if (parsha || date) {
      h += '<p class="note" style="margin:.2rem 0">Reading (not yet confirmed by you): Parasha ' + esc(parsha || '—')
        + (date ? ' · Ceremony: ' + esc(date) + (countdown ? ' (' + esc(countdown) + ')' : '') : '') + '</p>';
    } else {
      h += '<p class="note" style="margin:.2rem 0">No Bar Mitzvah reading confirmed yet.</p>';
    }
    if (sug) {
      h += '<p class="note" style="margin:.2rem 0">Browser suggestion from the family (not a fact until you confirm): Parasha ' + esc(sug)
        + (sugDate ? ' · ' + esc(sugDate) : '') + '</p>';
    }
    h += '</div>';

    /* Confirm / change the track */
    h += '<details style="margin:.35rem 0"><summary style="cursor:pointer;font-weight:800;color:#6b4f26">✏️ Confirm or change the reading and date</summary>'
      + '<div class="row" style="align-items:flex-end;margin-top:.4rem">'
      + '<div style="flex:1;min-width:170px"><label>Reading Parasha</label><input type="text" data-track-parsha="' + id + '" value="' + esc(parsha || sug) + '" placeholder="e.g. Vayechi"></div>'
      + '<div style="min-width:170px"><label>Ceremony date</label><input type="date" data-track-date="' + id + '" value="' + esc(date || sugDate) + '"></div>'
      + '<button type="button" class="btn small" data-track-save="' + id + '">Confirm</button></div></details>';

    /* Readiness mark */
    var r = s.readiness || '';
    h += '<div class="row" style="margin:.45rem 0"><span style="font-weight:800">Readiness:</span>'
      + '<button type="button" class="btn ghost small' + (r === 'not_ready' ? ' green' : '') + '" data-ready="' + id + '" data-val="not_ready">Not yet</button>'
      + '<button type="button" class="btn ghost small' + (r === 'almost' ? ' green' : '') + '" data-ready="' + id + '" data-val="almost">Almost</button>'
      + '<button type="button" class="btn ghost small' + (r === 'ready' ? ' green' : '') + '" data-ready="' + id + '" data-val="ready">Bimah-ready</button></div>';

    /* The seven aliyot */
    var aliyot = s.aliyot || [];
    h += '<div class="aliyot">';
    for (var i = 0; i < 7; i++) {
      var a = aliyot[i] || { aliyah: i + 1, step: 0 };
      var step = Number(a.step) || 0;
      var dots = '';
      for (var d = 0; d < 4; d++) dots += '<span class="dot' + (d < step ? ' on' : '') + '" title="' + esc(STEPS[d]) + '"></span>';
      h += '<div class="aliyah-row"><span class="an">Aliyah ' + (i + 1) + ' · ' + ORDINALS[i] + '</span>'
        + '<span class="dots" title="Step ' + step + ' of 4 — ' + esc(STEPS[Math.min(3, Math.max(0, step - 1))] || 'not started') + '">' + dots + '</span>'
        + '<span>Child: ' + (a.child_mark ? '<span class="pill child">' + esc(a.child_mark === 'passed' ? 'passed' : 'again') + '</span>' : '<span class="note">—</span>') + '</span>'
        + '<span>You: ' + (a.rabbi_mark ? '<span class="pill ' + esc(a.rabbi_mark) + '">' + esc(a.rabbi_mark === 'passed' ? 'passed' : 'again') + '</span>' : '<span class="note">not marked</span>') + '</span>'
        + '<span class="row"><button type="button" class="btn green small" data-mark-child="' + id + '" data-aliyah="' + (i + 1) + '" data-mark="passed">✓ Passed</button>'
        + '<button type="button" class="btn ghost small" data-mark-child="' + id + '" data-aliyah="' + (i + 1) + '" data-mark="again">↻ Again</button></span>'
        + '</div>';
    }
    h += '</div><p class="note">Listening never marks an aliyah passed — only your ✓ Passed / ↻ Again tap does.</p>';

    /* Recordings (newest first) */
    h += '<div class="recs"><div style="font-weight:800;margin-top:.5rem">🎧 Recordings' + (unheard > 0 ? ' — newest unheard first' : '') + '</div>';
    var recs = s.recordings || [];
    if (!recs.length) h += '<p class="note">No recordings submitted yet.</p>';
    else {
      h += recs.map(function (rec) {
        return '<div class="rec" data-rec-row="' + esc(rec.id) + '">'
          + '<span class="meta">Aliyah ' + esc(rec.aliyah) + ' · ' + esc(fmtDur(rec.duration_seconds)) + ' · ' + esc(fmtDate(rec.submitted_at))
          + ' · <span class="note">deletes ' + esc(rec.delete_by) + '</span>'
          + (rec.listened ? ' <span class="pill">heard</span>' : ' <span class="pill new">new</span>') + '</span>'
          + '<button type="button" class="btn ghost small" data-listen="' + esc(rec.id) + '" data-path="' + esc(rec.storage_path) + '">▶ Listen</button>'
          + '</div>';
      }).join('');
    }
    h += '</div>';

    /* Feedback history + answer */
    h += '<div class="fb-wrap" style="margin-top:.6rem"><div style="font-weight:800">📝 Feedback history</div>';
    var fbs = s.feedback || [];
    if (!fbs.length) h += '<p class="note">No feedback yet.</p>';
    else {
      h += fbs.map(function (f) {
        return '<div class="fb"><span class="who">' + (f.by_me ? 'You' : 'Earlier note') + '</span>'
          + (f.aliyah ? ' · Aliyah ' + esc(f.aliyah) : '') + ' · ' + esc(fmtDate(f.created_at))
          + (f.kind === 'voice'
              ? ' <button type="button" class="btn ghost small" data-fb-listen="' + esc(f.id) + '" data-path="' + esc(f.storage_path) + '">▶ Voice note</button><span class="note"> ' + esc(fmtDur(f.duration_seconds)) + '</span>'
              : '<div style="white-space:pre-wrap">' + esc(f.body) + '</div>')
          + '</div>';
      }).join('');
    }
    h += '<div style="margin-top:.5rem"><label>Answer by typing</label>'
      + '<div class="row"><select data-fb-aliyah="' + id + '" aria-label="Aliyah (optional)" style="max-width:170px">'
      + '<option value="">General</option>'
      + ORDINALS.map(function (o, ix) { return '<option value="' + (ix + 1) + '">Aliyah ' + (ix + 1) + ' · ' + o + '</option>'; }).join('')
      + '</select><button type="button" class="btn ghost small" data-fb-voice="' + id + '">🎤 Answer by voice</button></div>'
      + '<textarea data-fb-text="' + id + '" rows="2" placeholder="Write a short note for this student…"></textarea>'
      + '<button type="button" class="btn small" data-fb-send="' + id + '">Send note</button>'
      + '<span class="msg" data-fb-msg="' + id + '" role="status"></span></div>';

    h += '</div></div>';
    return h;
  }

  function renderRecordingLists() {}

  /* ---------- actions ---------- */
  $('rabbi-requests').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-req]') : null;
    if (!b) return;
    b.disabled = true;
    sb.rpc('rabbi_respond_request', { p_link: b.getAttribute('data-req'), p_accept: b.getAttribute('data-accept') === '1' }).then(function (r) {
      if (r.error) { msg('rabbi-msg', 'Could not answer the request just now.', 'err'); b.disabled = false; return; }
      msg('rabbi-msg', b.getAttribute('data-accept') === '1' ? 'Student accepted.' : 'Request declined.', 'ok');
      loadDashboard();
    }, function () { msg('rabbi-msg', 'Could not answer the request just now.', 'err'); b.disabled = false; });
  });

  $('rabbi-students').addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target : null;
    if (!t) return;

    var track = t.closest('[data-track-save]');
    if (track) {
      var cid = track.getAttribute('data-track-save');
      var pIn = document.querySelector('[data-track-parsha="' + cid + '"]');
      var dIn = document.querySelector('[data-track-date="' + cid + '"]');
      var pq = pIn ? pIn.value.trim() : '';
      var dq = dIn ? dIn.value : '';
      if (!pq) { msg('rabbi-msg', 'Type the reading Parasha first.', 'err'); return; }
      track.disabled = true;
      sb.rpc('bm_confirm', { p_child: cid, p_reading_parsha: pq, p_ceremony_date: dq || null }).then(function (r) {
        if (r.error) { msg('rabbi-msg', 'Could not save the reading just now.', 'err'); track.disabled = false; return; }
        msg('rabbi-msg', 'Reading and date confirmed.', 'ok');
        loadDashboard();
      }, function () { msg('rabbi-msg', 'Could not save the reading just now.', 'err'); track.disabled = false; });
      return;
    }

    var ready = t.closest('[data-ready]');
    if (ready) {
      var rc = ready.getAttribute('data-ready');
      var rv = ready.getAttribute('data-val');
      sb.rpc('bm_set_readiness', { p_child: rc, p_readiness: rv }).then(function (r) {
        if (r.error) { msg('rabbi-msg', 'Could not save the readiness mark just now.', 'err'); return; }
        msg('rabbi-msg', 'Readiness mark saved.', 'ok');
        loadDashboard();
      });
      return;
    }

    var mark = t.closest('[data-mark-child]');
    if (mark) {
      mark.disabled = true;
      sb.rpc('rabbi_mark_aliyah', {
        p_child: mark.getAttribute('data-mark-child'),
        p_aliyah: Number(mark.getAttribute('data-aliyah')),
        p_mark: mark.getAttribute('data-mark')
      }).then(function (r) {
        if (r.error) { msg('rabbi-msg', 'Could not save the mark just now.', 'err'); mark.disabled = false; return; }
        msg('rabbi-msg', 'Mark saved.', 'ok');
        loadDashboard();
      }, function () { msg('rabbi-msg', 'Could not save the mark just now.', 'err'); mark.disabled = false; });
      return;
    }

    var listen = t.closest('[data-listen]');
    if (listen) {
      listenRecording(listen);
      return;
    }

    var fbl = t.closest('[data-fb-listen]');
    if (fbl) {
      playFeedbackVoice(fbl);
      return;
    }

    var fbs = t.closest('[data-fb-send]');
    if (fbs) {
      sendFeedbackText(fbs);
      return;
    }

    var fbv = t.closest('[data-fb-voice]');
    if (fbv) {
      recordFeedbackVoice(fbv);
    }
  });

  /* Listen to a child recording: private signed link, and mark it heard. */
  function listenRecording(btn) {
    var id = btn.getAttribute('data-listen');
    var path = btn.getAttribute('data-path');
    var row = document.querySelector('[data-rec-row="' + id + '"]');
    if (!path || !row) return;
    if (row.querySelector('audio')) return;
    btn.disabled = true;
    btn.textContent = 'Opening…';
    sb.storage.from('child-recordings').createSignedUrl(path, 600).then(function (r) {
      btn.disabled = false;
      btn.textContent = '▶ Listen';
      if (r.error || !r.data || !r.data.signedUrl) { msg('rabbi-msg', 'That recording could not open just now.', 'err'); return; }
      var au = document.createElement('audio');
      au.controls = true;
      au.src = r.data.signedUrl;
      au.preload = 'none';
      row.appendChild(au);
      /* Heard, not marked: listening never marks an aliyah passed. */
      au.addEventListener('play', function () {
        sb.rpc('rabbi_mark_listened', { p_recording: id }).then(function (m) {
          if (m.error) return;
          var pill = row.querySelector('.pill.new');
          if (pill) { pill.className = 'pill'; pill.textContent = 'heard'; }
        });
      });
    }, function () { btn.disabled = false; btn.textContent = '▶ Listen'; msg('rabbi-msg', 'That recording could not open just now.', 'err'); });
  }

  function playFeedbackVoice(btn) {
    var path = btn.getAttribute('data-path');
    var wrap = btn.parentNode;
    if (!path || wrap.querySelector('audio')) return;
    btn.disabled = true;
    sb.storage.from('rabbi-feedback').createSignedUrl(path, 600).then(function (r) {
      btn.disabled = false;
      if (r.error || !r.data || !r.data.signedUrl) { msg('rabbi-msg', 'That voice note could not open just now.', 'err'); return; }
      var au = document.createElement('audio');
      au.controls = true; au.src = r.data.signedUrl; au.preload = 'none';
      wrap.appendChild(au);
    });
  }

  function sendFeedbackText(btn) {
    var cid = btn.getAttribute('data-fb-send');
    var ta = document.querySelector('[data-fb-text="' + cid + '"]');
    var sel = document.querySelector('[data-fb-aliyah="' + cid + '"]');
    var body = ta ? ta.value.trim() : '';
    if (!body) { setFbMsg(cid, 'Write a short note first.', 'err'); return; }
    btn.disabled = true;
    sb.rpc('rabbi_add_feedback', {
      p_child: cid, p_aliyah: sel && sel.value ? Number(sel.value) : null,
      p_kind: 'text', p_body: body
    }).then(function (r) {
      btn.disabled = false;
      if (r.error) { setFbMsg(cid, 'The note could not be saved just now.', 'err'); return; }
      msg('rabbi-msg', 'Note sent.', 'ok');
      loadDashboard();
    }, function () { btn.disabled = false; setFbMsg(cid, 'The note could not be saved just now.', 'err'); });
  }
  function setFbMsg(cid, text, kind) {
    var el = document.querySelector('[data-fb-msg="' + cid + '"]');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  /* Voice answer: record up to 5 minutes, upload to the private bucket,
     then save the feedback row. A failure removes the uploaded file. */
  function recordFeedbackVoice(btn) {
    var cid = btn.getAttribute('data-fb-voice');
    var sel = document.querySelector('[data-fb-aliyah="' + cid + '"]');
    if (state.voice && state.voice.cid === cid) { state.voice.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      setFbMsg(cid, 'Voice answering is not available in this browser — type your note instead.', 'err');
      return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var chunks = [];
      var mr = new MediaRecorder(stream);
      var started = Date.now();
      var timer = null;
      var v = { cid: cid, mr: mr, stop: function () { try { mr.stop(); } catch (e) {} } };
      state.voice = v;
      btn.textContent = '⏹ Stop and send';
      mr.addEventListener('dataavailable', function (e) { if (e.data && e.data.size) chunks.push(e.data); });
      mr.addEventListener('stop', function () {
        clearTimeout(timer);
        stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
        state.voice = null;
        btn.textContent = '🎤 Answer by voice';
        var secs = Math.max(1, Math.round((Date.now() - started) / 1000));
        var blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        if (!chunks.length) { setFbMsg(cid, 'No audio was recorded. Please try again.', 'err'); return; }
        if (secs > 300) { setFbMsg(cid, 'A voice answer can be at most 5 minutes long.', 'err'); return; }
        var ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
        var name = state.user.id + '/' + cid + '/' + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)) + '.' + ext;
        setFbMsg(cid, 'Saving your voice note…');
        sb.storage.from('rabbi-feedback').upload(name, blob, { contentType: blob.type || 'audio/webm', upsert: false }).then(function (up) {
          if (up.error) { setFbMsg(cid, 'The voice note could not be uploaded just now.', 'err'); return; }
          sb.rpc('rabbi_add_feedback', {
            p_child: cid, p_aliyah: sel && sel.value ? Number(sel.value) : null,
            p_kind: 'voice', p_body: null, p_storage_path: name, p_duration: secs
          }).then(function (r) {
            if (r.error) {
              setFbMsg(cid, 'The voice note could not be saved just now.', 'err');
              sb.storage.from('rabbi-feedback').remove([name]);
              return;
            }
            msg('rabbi-msg', 'Voice note sent.', 'ok');
            loadDashboard();
          }, function () { setFbMsg(cid, 'The voice note could not be saved just now.', 'err'); sb.storage.from('rabbi-feedback').remove([name]); });
        }, function () { setFbMsg(cid, 'The voice note could not be uploaded just now.', 'err'); });
      });
      mr.start();
      timer = setTimeout(function () { if (state.voice && state.voice.cid === cid) { setFbMsg(cid, 'Reached the 5 minute limit — sending.'); v.stop(); } }, 300000);
    }, function () {
      setFbMsg(cid, 'The microphone is not available. Check permission or type your note instead.', 'err');
    });
  }

  boot();
})();
