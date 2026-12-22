/* Book of Life Kids — THE AUDIO GOVERNOR (bolk-audio.js).
 *
 * SPEAKER REDESIGN (Route B port, Piece 2 — 2026-12-21). The old
 * model — a speaker button on every surface, each with its own
 * behavior — is DELETED. The model now:
 *
 *   ONE VOICE SWITCH on the teacher's card (any element carrying
 *   [data-bolk-voice-switch]) governs the whole classroom. The
 *   switch state lives HERE, in the governor, and nowhere else.
 *
 *   TOTAL SILENCE is enforced at a single choke point: every
 *   sounding path in this file (clipToggle, playClip, playChain,
 *   playSeq) checks voiceAllowed() before it makes a sound, and
 *   closing the gate stops whatever is playing. voiceAllowed() =
 *   the switch is ON and the Golden Key did not turn speakers off
 *   for this child (rooms.speakers === false wins over everything:
 *   no speakers drawn, no sound). There is no device speech (TTS)
 *   path in this file at all anymore — speakToggle is deleted;
 *   every voice is a recorded clip, in the active teacher's own
 *   library (voice purity is the callers' clip choice; the governor
 *   never substitutes another voice).
 *
 *   TAP-TO-HEAR: content itself is the tap target — a word, a row,
 *   a question — wired to clipToggle / playChain / playSeq with the
 *   tapped element as the button, so it wears .bolk-speaking while
 *   it sounds and tapping it again stops it. One voice at a time:
 *   starting anything stops whatever is playing.
 *
 *   DRAG-TO-HEAR: dragHear() lets a finger or mouse sweep across a
 *   strip of tappable items, leaving a .bolk-drag-glow trail; on
 *   lift, the swept span is handed back in reading order so the
 *   caller can play exactly those clips, in order.
 *
 * Menachem's say-clips play at 0.92×, pitch preserved — the voice
 * standard Serg accepted (2026-12-21). Letter and word clips play
 * at natural speed.
 */
(function () {
  if (window.BOLK_AUDIO) return;

  var current = null; /* {key, btn, stop} */

  function mark(btn, on) {
    if (!btn) return;
    try {
      btn.classList.toggle('bolk-speaking', !!on);
      if (on) btn.setAttribute('aria-pressed', 'true');
      else btn.removeAttribute('aria-pressed');
    } catch (e) {}
  }

  function stopCurrent() {
    if (!current) return;
    var c = current;
    current = null;
    mark(c.btn, false);
    try { c.stop(); } catch (e) {}
  }

  function claim(key, btn, stopFn) {
    stopCurrent();
    current = { key: key, btn: btn || null, stop: stopFn };
    mark(btn, true);
  }

  function release(key) {
    if (current && current.key === key) {
      var btn = current.btn;
      current = null;
      mark(btn, false);
    }
  }

  function isCurrent(key, btn) {
    return !!current && current.key === key && current.btn === (btn || null);
  }

  /* ================= THE VOICE GATE (the choke point) ============
     The teacher's voice switch is the default state; the Golden
     Key's speakers-off is a hard override read fresh from the kid
     session every time, so a parent's choice lands the moment the
     grant refreshes it. Default: ON (the under-5 lane's tap-to-hear
     is on by default, and so is every other lane's until a grown-up
     turns it off). The choice persists for the session. */
  var VOICE_KEY = 'bolkVoiceOn';
  var voiceOnState = true;
  try {
    var savedVoice = sessionStorage.getItem(VOICE_KEY);
    if (savedVoice !== null) voiceOnState = savedVoice === '1';
  } catch (e) {}

  function kidSpeakersOff() {
    try {
      var k = JSON.parse(sessionStorage.getItem('bolkKid') || 'null');
      return !!(k && k.rooms && k.rooms.speakers === false);
    } catch (e) { return false; }
  }
  function voiceAllowed() { return voiceOnState && !kidSpeakersOff(); }
  function voiceOn() { return voiceOnState; }

  function syncSwitches() {
    var off = kidSpeakersOff();
    document.querySelectorAll('[data-bolk-voice-switch]').forEach(function (el) {
      el.style.display = off ? 'none' : '';
      el.textContent = voiceOnState ? '🔊' : '🔇';
      el.setAttribute('aria-pressed', voiceOnState ? 'true' : 'false');
      el.setAttribute('aria-label', voiceOnState
        ? "Teacher's voice is on — tap to turn it off"
        : "Teacher's voice is off — tap to turn it on");
    });
  }
  function setVoice(on) {
    voiceOnState = !!on;
    try { sessionStorage.setItem(VOICE_KEY, voiceOnState ? '1' : '0'); } catch (e) {}
    if (!voiceAllowed()) stopCurrent();
    syncSwitches();
    try { window.dispatchEvent(new Event('bolk-voice-change')); } catch (e) {}
  }
  function bindSwitches() {
    document.querySelectorAll('[data-bolk-voice-switch]').forEach(function (el) {
      if (el._bolkSwitchBound) return;
      el._bolkSwitchBound = true;
      el.addEventListener('click', function () { setVoice(!voiceOnState); });
    });
    syncSwitches();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSwitches);
  else bindSwitches();

  /* ----- recorded clips: one shared player ----- */
  var clip = null;
  function clipPlayer() {
    if (!clip) {
      clip = new Audio();
      clip.addEventListener('ended', function () { release(clip._key); });
      clip.addEventListener('error', function () { release(clip._key); });
    }
    return clip;
  }
  function rateFor(url) { return /audio\/menachem\//.test(url || '') ? 0.92 : 1; }

  function clipToggle(btn, url) {
    var key = 'clip:' + url;
    if (isCurrent(key, btn)) { stopCurrent(); return; }
    if (!voiceAllowed()) return;
    var p = clipPlayer();
    claim(key, btn, function () {
      try { p.pause(); p.currentTime = 0; } catch (e) {}
    });
    p._key = key;
    try {
      p.playbackRate = rateFor(url);
      try { p.preservesPitch = true; } catch (e) {}
      p.src = url;
      var pr = p.play();
      if (pr && pr.catch) pr.catch(function () { release(key); });
    } catch (e) { release(key); }
  }

  /* A recorded clip with no button involved (the teacher speaking
     as he writes, a lesson opening). Same shared player, same
     one-voice rule, same gate. */
  function playClip(url) {
    if (!voiceAllowed()) return;
    var key = 'clip:' + url;
    var p = clipPlayer();
    claim(key, null, function () {
      try { p.pause(); p.currentTime = 0; } catch (e) {}
    });
    p._key = key;
    try {
      p.playbackRate = rateFor(url);
      try { p.preservesPitch = true; } catch (e) {}
      p.src = url;
      var pr = p.play();
      if (pr && pr.catch) pr.catch(function () { release(key); });
    } catch (e) { release(key); }
  }

  /* ----- chained clips under ONE toggle (playChain) -----
     A short sequence of recordings behind one tap target (a quiz
     question: the teacher's lead + the letter's own clip). Tap to
     play, tap the SAME target to stop mid-chain; starting anything
     else stops the chain. A clip that fails to load is skipped. */
  var chainClip = null;
  function playChain(btn, urls) {
    var key = 'chain';
    if (isCurrent(key, btn)) { stopCurrent(); return; }
    if (!urls || !urls.length) return;
    if (!voiceAllowed()) return;
    if (!chainClip) chainClip = new Audio();
    var p = chainClip;
    var i = 0, dead = false;
    claim(key, btn, function () {
      dead = true;
      try { p.pause(); p.currentTime = 0; } catch (e) {}
    });
    function step() {
      if (dead) return;
      if (i >= urls.length) { release(key); return; }
      var url = urls[i++];
      var settled = false;
      function fin() {
        if (settled) return;
        settled = true;
        p.removeEventListener('ended', fin);
        p.removeEventListener('error', fin);
        step();
      }
      p.addEventListener('ended', fin);
      p.addEventListener('error', fin);
      try {
        p.playbackRate = rateFor(url);
        try { p.preservesPitch = true; } catch (e) {}
        p.src = url;
        var pr = p.play();
        if (pr && pr.catch) pr.catch(fin);
      } catch (e) { fin(); }
    }
    step();
  }

  /* ----- gap-aware sequences (playSeq) -----
     steps: [{url, gapAfter, fallbackUrl}] — a recording, then
     gapAfter ms of quiet before the next step (the word-hearing
     rule's pause between a word and its meaning lives here). A
     step with url null is a pure quiet gap. If a step's clip
     fails and it carries a fallbackUrl, the fallback plays in its
     place (the soft-form rule: a missing soft recording falls
     back to the letter's base sound, never a silent hole).
     hooks:
       onStep(i)        — a step is starting (highlight it)
       onStepError(i)   — a step's clip (and any fallback) failed
       shouldContinue() — return false to halt before the next step
     Resolves true when the whole sequence finished, false when it
     was stopped, superseded, gated off, or halted. NOT a toggle —
     callers that want tap-again-to-stop check isCurrent(key, btn)
     first, exactly as clipToggle does internally. */
  var seqClip = null;
  function playSeq(key, btn, steps, hooks) {
    hooks = hooks || {};
    return new Promise(function (resolve) {
      if (!steps || !steps.length || !voiceAllowed()) { resolve(false); return; }
      if (!seqClip) seqClip = new Audio();
      var p = seqClip;
      var i = 0, dead = false, timer = null, settled = false;
      function settle(ok) {
        if (settled) return;
        settled = true;
        resolve(ok);
      }
      claim(key, btn || null, function () {
        dead = true;
        if (timer) { clearTimeout(timer); timer = null; }
        try { p.pause(); p.currentTime = 0; } catch (e) {}
        settle(false);
      });
      function step() {
        if (dead) { settle(false); return; }
        if (hooks.shouldContinue && !hooks.shouldContinue()) { release(key); settle(false); return; }
        if (i >= steps.length) { release(key); settle(true); return; }
        var idx = i++;
        var s = steps[idx];
        if (hooks.onStep) { try { hooks.onStep(idx); } catch (e) {} }
        if (!s.url) { /* a pure quiet gap */
          timer = setTimeout(function () { timer = null; step(); }, s.gapAfter || 0);
          return;
        }
        var triedFallback = false;
        function fin(ok) {
          p.removeEventListener('ended', onEnd);
          p.removeEventListener('error', onErr);
          if (!ok && !triedFallback && s.fallbackUrl) {
            triedFallback = true;
            attempt(s.fallbackUrl);
            return;
          }
          if (!ok && hooks.onStepError) { try { hooks.onStepError(idx); } catch (e) {} }
          if (dead) { settle(false); return; }
          var gapMs = s.gapAfter || 0;
          if (gapMs > 0) timer = setTimeout(function () { timer = null; step(); }, gapMs);
          else step();
        }
        var doneFlag = false;
        function onEnd() { if (doneFlag) return; doneFlag = true; fin(true); }
        function onErr() { if (doneFlag) return; doneFlag = true; fin(false); }
        function attempt(url) {
          doneFlag = false;
          p.addEventListener('ended', onEnd);
          p.addEventListener('error', onErr);
          try {
            p.playbackRate = rateFor(url);
            try { p.preservesPitch = true; } catch (e) {}
            p.src = url;
            var pr = p.play();
            if (pr && pr.catch) pr.catch(function () { onErr(); });
          } catch (e) { onErr(); }
        }
        attempt(s.url);
      }
      step();
    });
  }

  /* ----- drag-to-hear -----
     Sweep a finger or mouse across the items matching `selector`
     inside `container`: each swept item wears .bolk-drag-glow. On
     lift, a span of 2+ items is handed to onSpan in document order,
     and wasDrag(container) stays true briefly so the click that
     follows the lift doesn't ALSO fire a single-item tap. A plain
     tap (one item) is left entirely to the item's own click. */
  function dragHear(container, selector, onSpan) {
    if (!container || container._bolkDragBound) return;
    container._bolkDragBound = true;
    var sweeping = false, span = [];
    function items() { return Array.prototype.slice.call(container.querySelectorAll(selector)); }
    function addTo(el) {
      if (!el || span.indexOf(el) !== -1) return;
      if (items().indexOf(el) === -1) return;
      span.push(el);
      el.classList.add('bolk-drag-glow');
    }
    function targetOf(node) {
      var t = node && node.closest ? node.closest(selector) : null;
      return t && container.contains(t) ? t : null;
    }
    container.addEventListener('pointerdown', function (ev) {
      var t = targetOf(ev.target);
      if (!t) return;
      sweeping = true;
      span = [];
      addTo(t);
    });
    container.addEventListener('pointermove', function (ev) {
      if (!sweeping) return;
      var el = document.elementFromPoint ? document.elementFromPoint(ev.clientX, ev.clientY) : null;
      addTo(targetOf(el));
    });
    function end() {
      if (!sweeping) return;
      sweeping = false;
      var got = span.slice();
      span.forEach(function (el) { el.classList.remove('bolk-drag-glow'); });
      span = [];
      if (got.length >= 2) {
        container._bolkDragEnd = Date.now();
        var order = items();
        got.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
        if (onSpan) onSpan(got);
      }
    }
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);
  }
  function wasDrag(container) {
    return !!(container && container._bolkDragEnd && (Date.now() - container._bolkDragEnd) < 500);
  }

  window.BOLK_AUDIO = {
    claim: claim,
    release: release,
    isCurrent: isCurrent,
    stopCurrent: stopCurrent,
    stopAll: stopCurrent,
    clipToggle: clipToggle,
    playClip: playClip,
    playChain: playChain,
    playSeq: playSeq,
    dragHear: dragHear,
    wasDrag: wasDrag,
    voiceAllowed: voiceAllowed,
    voiceOn: voiceOn,
    kidSpeakersOff: kidSpeakersOff,
    setVoice: setVoice,
    syncSwitches: syncSwitches
  };

  /* Leaving the page silences everything. */
  window.addEventListener('pagehide', stopCurrent);
})();
