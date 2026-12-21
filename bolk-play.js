/* Book of Life Kids — shared GAME KIT (bolk-play.js, 2026-12-21).
 * Games modernization, step 1 of the adopted sequence: one kit every
 * game uses for feel — sounds, effects, and the hint hand — so all 19
 * games feel like one modern place instead of 19 separate pages.
 *
 *   BOLK_PLAY.tick()          soft tap sound (WebAudio, no assets)
 *   BOLK_PLAY.pop()           door-open / placement pop
 *   BOLK_PLAY.win()           little victory arpeggio
 *   BOLK_PLAY.celebrate(el)   win sound + a burst of gold sparkles
 *   BOLK_PLAY.shake(el)       gentle "not quite" shake (never a red X)
 *   BOLK_PLAY.hintHand(card)  a friendly hand points at the first
 *                             thing to touch; leaves on first touch
 *   BOLK_PLAY.say(url)        play a recorded clip (Moses / Menachem)
 *                             through one shared player
 *
 * Sounds are synthesized (no files to load, nothing to break); spoken
 * Hebrew always comes from the real recordings via say().
 */
(function () {
  "use strict";
  if (window.BOLK_PLAY) return;

  var css = ''
    + '@keyframes bolkSparkle{0%{transform:translate(0,0) scale(1);opacity:1}100%{transform:translate(var(--sx),var(--sy)) scale(.3);opacity:0}}'
    + '.bolk-spark{position:absolute;pointer-events:none;color:#d9a92f;font-size:1.1rem;animation:bolkSparkle .8s ease-out forwards;z-index:60}'
    + '@keyframes bolkShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}'
    + '.bolk-shake{animation:bolkShake .3s ease-in-out}'
    + '@keyframes bolkHandBob{0%,100%{transform:translate(-50%,0)}50%{transform:translate(-50%,-12px)}}'
    + '.bolk-hand{position:absolute;z-index:70;font-size:2rem;pointer-events:none;animation:bolkHandBob .7s ease-in-out infinite;filter:drop-shadow(0 4px 6px rgba(58,42,24,.35))}';
  var st = document.createElement('style');
  st.id = 'bolk-play-style'; st.textContent = css;
  document.head.appendChild(st);

  var AC = null;
  function ctx() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, t0, dur, type, vol, slideTo) {
    var ac = ctx(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, ac.currentTime + t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + t0 + dur);
    g.gain.setValueAtTime(0.0001, ac.currentTime + t0);
    g.gain.exponentialRampToValueAtTime(vol, ac.currentTime + t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t0 + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(ac.currentTime + t0); o.stop(ac.currentTime + t0 + dur + 0.05);
  }
  function tick() { tone(620, 0, 0.06, 'sine', 0.035); }
  function pop() { tone(300, 0, 0.12, 'sine', 0.07, 540); }
  function win() {
    tone(523.25, 0, 0.14, 'triangle', 0.08);
    tone(659.25, 0.09, 0.14, 'triangle', 0.08);
    tone(783.99, 0.18, 0.16, 'triangle', 0.08);
    tone(1046.5, 0.27, 0.24, 'triangle', 0.09);
  }
  function sparkle(el) {
    if (!el || !el.getBoundingClientRect) return;
    var host = el;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var r = el.getBoundingClientRect();
    for (var i = 0; i < 12; i++) {
      var s = document.createElement('span');
      s.className = 'bolk-spark'; s.textContent = '✦';
      var ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.4;
      var dist = 46 + Math.random() * 42;
      s.style.setProperty('--sx', Math.cos(ang) * dist + 'px');
      s.style.setProperty('--sy', Math.sin(ang) * dist + 'px');
      s.style.left = (r.width / 2 - 8) + 'px';
      s.style.top = (r.height / 2 - 10) + 'px';
      host.appendChild(s);
      (function (n) { setTimeout(function () { n.remove(); }, 850); })(s);
    }
  }
  function celebrate(el) { win(); sparkle(el); }
  function shake(el) {
    if (!el) return;
    el.classList.remove('bolk-shake');
    void el.offsetWidth;
    el.classList.add('bolk-shake');
    setTimeout(function () { el.classList.remove('bolk-shake'); }, 320);
  }

  var handEl = null, handTimer = null;
  function clearHand() {
    if (handEl) { handEl.remove(); handEl = null; }
    if (handTimer) { clearTimeout(handTimer); handTimer = null; }
  }
  function hintHand(card) {
    clearHand();
    if (!card) return;
    var target = card.querySelector(
      '.mem-card,.jig-tile,.ws-cell,.mz-cell,.sc-tile,.tile,button:not(.cta),[data-piece],[draggable="true"]');
    if (!target) return;
    var host = card;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var cr = card.getBoundingClientRect(), tr = target.getBoundingClientRect();
    handEl = document.createElement('div');
    handEl.className = 'bolk-hand'; handEl.textContent = '👆';
    handEl.style.left = (tr.left - cr.left + tr.width / 2) + 'px';
    handEl.style.top = (tr.top - cr.top + tr.height - 6) + 'px';
    host.appendChild(handEl);
    var dismiss = function () {
      clearHand();
      card.removeEventListener('pointerdown', dismiss);
    };
    card.addEventListener('pointerdown', dismiss);
    handTimer = setTimeout(dismiss, 7000);
  }

  var player = null;
  function say(url) {
    if (!url) return;
    /* Through the governor when present (2026-12-21): one voice at a
       time site-wide, and asking for the same clip again stops it —
       every speaker is a play/stop toggle. */
    if (window.BOLK_AUDIO) { window.BOLK_AUDIO.clipToggle(null, url); return; }
    if (!player) player = new Audio();
    try { player.pause(); player.src = url; player.play(); } catch (e) {}
  }

  window.BOLK_PLAY = {
    tick: tick, pop: pop, win: win,
    celebrate: celebrate, sparkle: sparkle, shake: shake,
    hintHand: hintHand, clearHand: clearHand, say: say
  };
})();
