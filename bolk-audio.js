/* Book of Life Kids — THE AUDIO GOVERNOR (bolk-audio.js, 2026-12-21).
 *
 * Serg's rule: every speaker button is a play/stop TOGGLE. Tap to
 * play; tap the SAME button while it plays and it stops at once.
 * One voice at a time across the whole site: starting any speaker
 * stops whatever is playing. A playing button wears .bolk-speaking
 * so a child can SEE which one to tap to stop it. Audio must never
 * play unstoppably, and buttons never disable themselves against
 * the child.
 *
 * Every audio path routes through here: Menachem's read-aloud
 * (speakToggle — the BOLK_speak swap-point), recorded clips
 * (clipToggle — one shared player), and chained lessons (words.js
 * claims the floor with its own stop function). Hebrew and Torah
 * audio is ALWAYS the real recorded clips via clipToggle/chains —
 * speakToggle exists only for English UI labels, as before.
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
  /* Menachem's say-clips play at 0.92×, pitch preserved — the voice
     standard Serg accepted (2026-12-21), identical to the Muse-side
     Classroom. Letter and word clips play at natural speed. */
  function rateFor(url) { return /audio\/menachem\//.test(url || '') ? 0.92 : 1; }
  function clipToggle(btn, url) {
    var key = 'clip:' + url;
    if (isCurrent(key, btn)) { stopCurrent(); return; }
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

  /* ----- read-aloud labels (English UI text only) ----- */
  function speakToggle(btn, text) {
    var key = 'speak';
    if (current && current.key === key && current.btn === (btn || null)) {
      stopCurrent();
      return;
    }
    stopCurrent();
    if (!('speechSynthesis' in window) || !text) return;
    try {
      var u = new SpeechSynthesisUtterance(String(text));
      u.rate = 0.95;
      claim(key, btn, function () {
        try { speechSynthesis.cancel(); } catch (e) {}
      });
      u.onend = function () { release(key); };
      u.onerror = function () { release(key); };
      speechSynthesis.speak(u);
    } catch (e) { release(key); }
  }

  /* Menachem speaks as he writes: play a recorded clip through the
     governor with no button involved. Same shared player, same
     one-voice rule — anything else starting stops him, and his line
     starting stops anything else. */
  function playClip(url) {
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

  /* ----- chained clips: a short sequence under ONE toggle -----
     For spoken lines built from more than one recording (a question
     lead + a letter's name, say). Same law as everything else here:
     tap the button to play, tap the SAME button to stop mid-chain,
     starting anything else stops the chain. A clip that fails to
     load is skipped, never a silent hole that hangs the chain. It
     has its own player because the shared player's ended handler
     releases per single clip. */
  var chainClip = null;
  function playChain(btn, urls) {
    var key = 'chain';
    if (isCurrent(key, btn)) { stopCurrent(); return; }
    if (!urls || !urls.length) return;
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

  window.BOLK_AUDIO = {
    claim: claim,
    release: release,
    isCurrent: isCurrent,
    stopCurrent: stopCurrent,
    stopAll: stopCurrent,
    clipToggle: clipToggle,
    playClip: playClip,
    playChain: playChain,
    speakToggle: speakToggle
  };

  /* Leaving the page silences everything. */
  window.addEventListener('pagehide', stopCurrent);
})();
