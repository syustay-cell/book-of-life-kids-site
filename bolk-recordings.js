/* ============================================================================
   Book of Life Kids — bolk-recordings.js — child recordings machinery
   Phase 1, piece 7 (2026-12-24). BUILT BUT OFF.

   The feature stays DARK until the privacy page is live AND Serg has spoken
   with the Rabbi:
     * KILL_SWITCH below is false — nothing renders, nothing records.
     * The database setting child_recordings_enabled is false too, and the
       database refuses every insert while it is false.
     Both must be turned on deliberately to enable the feature.

   Rules (enforced in the database; repeated here):
     * a parent permission record is required before the first recording
       can exist (grant_recording_permission / revoke_recording_permission);
     * private bucket 'child-recordings' at {parent_id}/{child_id}/{aliyah}/{id}.ext;
     * 3-minute cap (recorder stops at 180 s; DB check duration <= 180);
     * newest 3 per aliyah (submit_child_recording prunes older rows and
       returns their paths so this client removes the files);
     * 90-day delete-by (DB stamps delete_by; reads hide expired rows);
     * parent can delete any recording at any time;
     * no AI: nothing is transcribed, graded or sent to any model here.
   ========================================================================== */
(function () {
  'use strict';

  var KILL_SWITCH = false;               /* OFF — leave false until approved */
  var MAX_SECONDS = 180;                 /* 3-minute cap */
  var BUCKET = 'child-recordings';
  var SUPABASE_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';

  function client() {
    if (window.BOLK && window.BOLK.client) return window.BOLK.client;
    if (!window.__bolkRecSb && window.supabase && window.supabase.createClient) {
      window.__bolkRecSb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    }
    return window.__bolkRecSb || null;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDur(sec) {
    var s = Math.round(Number(sec) || 0);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  /* True only when BOTH switches are on: the site kill switch and the
     database setting. Default: false. */
  function isEnabled() {
    if (!KILL_SWITCH) return Promise.resolve(false);
    var sb = client();
    if (!sb) return Promise.resolve(false);
    return sb.rpc('recordings_enabled').then(function (r) {
      return !r.error && r.data === true;
    }, function () { return false; });
  }

  /* Mount the recorder for one child inside `container`.
     opts.aliyah (1..7) preselects the aliyah. Nothing is rendered while the
     feature is off. */
  function mountForChild(container, childId, opts) {
    if (!container || !childId) return;
    opts = opts || {};
    isEnabled().then(function (on) {
      if (!on) return;
      var sb = client();
      if (!sb) return;
      container.innerHTML = '<div class="bolk-rec" data-rec-child="' + esc(childId) + '"></div>';
      var box = container.querySelector('.bolk-rec');
      render(box, sb, childId, opts);
    });
  }

  function render(box, sb, childId, opts) {
    sb.from('recording_permissions').select('agreed_at,revoked_at,agreement_version')
      .eq('child_id', childId).is('revoked_at', null).order('agreed_at', { ascending: false }).limit(1)
      .then(function (pr) {
        var perm = pr && pr.data && pr.data[0];
        box.innerHTML =
          '<div class="rec-perm">'
          + (perm
              ? '<p class="note">Parent permission recorded ' + esc(new Date(perm.agreed_at).toLocaleDateString()) + '. <button type="button" class="bolk-btn small" data-rec-revoke="1" style="width:auto;display:inline-flex;margin-left:.4rem">Withdraw permission</button></p>'
              : '<p class="note">A parent must give permission before the first recording can be saved.</p>'
                + '<button type="button" class="bolk-btn small" data-rec-grant="1" style="width:auto">Give permission for recordings</button>')
          + '</div>'
          + '<div class="rec-ctl" data-rec-ctl hidden></div>'
          + '<div class="rec-list"></div>';
        if (perm) { box.querySelector('[data-rec-ctl]').hidden = false; }
        box.addEventListener('click', function (ev) {
          var t = ev.target.closest ? ev.target : null;
          if (!t) return;
          if (t.closest('[data-rec-grant]')) {
            sb.rpc('grant_recording_permission', { p_child: childId }).then(function (r) {
              if (!r.error) render(box, sb, childId, opts);
            });
          } else if (t.closest('[data-rec-revoke]')) {
            sb.rpc('revoke_recording_permission', { p_child: childId }).then(function (r) {
              if (!r.error) render(box, sb, childId, opts);
            });
          }
        });
        if (!perm) return;
        buildControls(box, sb, childId, opts);
        loadList(box, sb, childId);
      });
  }

  function buildControls(box, sb, childId, opts) {
    var ctl = box.querySelector('[data-rec-ctl]');
    var ali = Number(opts.aliyah) || 0;
    var sel = '';
    for (var i = 1; i <= 7; i++) sel += '<option value="' + i + '"' + (i === ali ? ' selected' : '') + '>Aliyah ' + i + '</option>';
    ctl.innerHTML =
      '<div class="row" style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.5rem 0">'
      + '<label style="font-weight:800">Aliyah <select data-rec-aliyah style="width:auto;display:inline-block;font:inherit;padding:.35rem .5rem;border:2px solid #e7dcc0;border-radius:10px">' + sel + '</select></label>'
      + '<button type="button" class="bolk-btn small" data-rec-start style="width:auto;display:inline-flex">🎙 Record (max 3 min)</button>'
      + '<span class="bolk-msg" data-rec-msg role="status" style="margin:0"></span>'
      + '</div>'
      + '<div class="rec-preview" data-rec-preview hidden></div>';
    var rec = null;
    ctl.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target : null;
      if (!t) return;
      var start = t.closest('[data-rec-start]');
      if (start) {
        if (rec) { rec.stop(); return; }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
          setMsg(ctl, 'Recording is not available in this browser.', true);
          return;
        }
        navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          var chunks = [];
          var mr = new MediaRecorder(stream);
          var started = Date.now();
          var timer = null;
          rec = { mr: mr, stop: function () { try { mr.stop(); } catch (e) {} } };
          start.textContent = '⏹ Stop';
          mr.addEventListener('dataavailable', function (e) { if (e.data && e.data.size) chunks.push(e.data); });
          mr.addEventListener('stop', function () {
            clearTimeout(timer);
            stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
            rec = null;
            start.textContent = '🎙 Record (max 3 min)';
            var secs = Math.max(1, Math.round((Date.now() - started) / 1000));
            if (!chunks.length) { setMsg(ctl, 'Nothing was recorded. Please try again.', true); return; }
            if (secs > MAX_SECONDS) { setMsg(ctl, 'A recording can be at most 3 minutes long.', true); return; }
            showPreview(ctl, box, sb, childId, chunks, secs, mr.mimeType || 'audio/webm');
          });
          mr.start();
          setMsg(ctl, 'Recording… up to 3 minutes.', false);
          timer = setTimeout(function () { if (rec) rec.stop(); }, MAX_SECONDS * 1000);
        }, function () { setMsg(ctl, 'The microphone is not available. Check permission.', true); });
      }
    });
  }

  function setMsg(ctl, text, err) {
    var m = ctl.querySelector('[data-rec-msg]');
    if (!m) return;
    m.textContent = text || '';
    m.style.color = err ? '#c0392b' : '#4a6b1f';
  }

  function showPreview(ctl, box, sb, childId, chunks, secs, mime) {
    var pv = ctl.querySelector('[data-rec-preview]');
    var blob = new Blob(chunks, { type: mime });
    var url = URL.createObjectURL(blob);
    pv.hidden = false;
    pv.innerHTML = '<p class="note">Listen back: <audio controls src="' + url + '"></audio> (' + esc(fmtDur(secs)) + ')</p>'
      + '<button type="button" class="bolk-btn small" data-rec-submit style="width:auto;display:inline-flex">✓ Submit this recording</button> '
      + '<button type="button" class="bolk-btn ghost small" data-rec-discard style="width:auto;display:inline-flex">Discard</button>';
    pv.querySelector('[data-rec-discard]').addEventListener('click', function () {
      URL.revokeObjectURL(url); pv.hidden = true; pv.innerHTML = ''; setMsg(ctl, '', false);
    });
    pv.querySelector('[data-rec-submit]').addEventListener('click', function () {
      var btn = this; btn.disabled = true;
      var aliyah = Number(ctl.querySelector('[data-rec-aliyah]').value);
      sb.auth.getUser().then(function (u) {
        var uid0 = u && u.data && u.data.user ? u.data.user.id : '';
        if (!uid0) { btn.disabled = false; setMsg(ctl, 'Please sign in first.', true); return; }
        var ext = /mp4/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm';
        var name = uid0 + '/' + childId + '/' + aliyah + '/' + uuid() + '.' + ext;
        sb.storage.from(BUCKET).upload(name, blob, { contentType: mime, upsert: false }).then(function (up) {
          if (up.error) { btn.disabled = false; setMsg(ctl, 'The recording could not be uploaded just now.', true); return; }
          sb.rpc('submit_child_recording', {
            p_child: childId, p_aliyah: aliyah, p_step: 0,
            p_storage_path: name, p_mime: mime, p_duration: secs, p_size: blob.size
          }).then(function (r) {
            if (r.error) {
              btn.disabled = false; setMsg(ctl, 'The recording could not be saved just now.', true);
              sb.storage.from(BUCKET).remove([name]);
              return;
            }
            var purged = (r.data && r.data.purged) || [];
            if (purged.length) sb.storage.from(BUCKET).remove(purged);
            URL.revokeObjectURL(url); pv.hidden = true; pv.innerHTML = '';
            setMsg(ctl, 'Sent. The Rabbi will see it.', false);
            loadList(box, sb, childId);
          }, function () { btn.disabled = false; setMsg(ctl, 'The recording could not be saved just now.', true); sb.storage.from(BUCKET).remove([name]); });
        }, function () { btn.disabled = false; setMsg(ctl, 'The recording could not be uploaded just now.', true); });
      });
    });
  }

  function loadList(box, sb, childId) {
    var list = box.querySelector('.rec-list');
    if (!list) return;
    sb.from('child_recordings').select('id,aliyah,duration_seconds,storage_path,submitted_at,delete_by')
      .eq('child_id', childId).is('deleted_at', null).order('submitted_at', { ascending: false })
      .then(function (r) {
        var rows = (r && r.data) || [];
        if (!rows.length) { list.innerHTML = '<p class="note">No recordings yet.</p>'; return; }
        list.innerHTML = '<p class="note" style="margin-top:.5rem">Saved recordings (newest first):</p>' + rows.map(function (x) {
          return '<div class="bolk-row" data-rec="' + esc(x.id) + '"><span>Aliyah ' + esc(x.aliyah) + ' · ' + esc(fmtDur(x.duration_seconds)) + ' · deletes ' + esc(x.delete_by) + '</span>'
            + '<span><button type="button" class="bolk-btn small" data-rec-play="' + esc(x.id) + '" data-path="' + esc(x.storage_path) + '" style="width:auto;display:inline-flex;margin-top:0">▶</button> '
            + '<button type="button" class="bolk-btn ghost small" data-rec-del="' + esc(x.id) + '" style="width:auto;display:inline-flex;margin-top:0">Delete</button></span></div>';
        }).join('');
        list.onclick = function (ev) {
          var t = ev.target.closest ? ev.target : null;
          if (!t) return;
          var pl = t.closest('[data-rec-play]');
          if (pl) {
            sb.storage.from(BUCKET).createSignedUrl(pl.getAttribute('data-path'), 600).then(function (s) {
              if (s.error || !s.data) return;
              var au = new Audio(s.data.signedUrl); au.play();
            });
            return;
          }
          var del = t.closest('[data-rec-del]');
          if (del) {
            del.disabled = true;
            sb.rpc('delete_child_recording', { p_id: del.getAttribute('data-rec-del') }).then(function (x) {
              if (x.error) { del.disabled = false; return; }
              if (x.data && x.data.storage_path) sb.storage.from(BUCKET).remove([x.data.storage_path]);
              loadList(box, sb, childId);
            }, function () { del.disabled = false; });
          }
        };
      }, function () { list.innerHTML = ''; });
  }

  window.BOLK_RECORDINGS = {
    killSwitch: KILL_SWITCH,
    isEnabled: isEnabled,
    mountForChild: mountForChild
  };
})();
