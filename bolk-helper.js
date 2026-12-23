/* Book of Life Kids: THE HELPER ON THE PAGE (bolk-helper.js).
   One teacher per page (Menachem or Rebecca). He sits in his place at the top; when the child
   scrolls past, he comes along to the corner, just him, and goes home again
   when his place comes back into view.
     Two controls on the page, no others:
       the master switch at the top of the page   -> he is here, or he is not
       tapping him                                -> his voice off, or on
     A third, in the account box: his movement. Off means he is still here and
     still speaks, but he is a painting: no breath, no lips, no gliding.
   He speaks recorded clips only. A muted helper never stops a letter from
   sounding when a child taps it: those play through their own player.      */
(function () {
  function create(o) {
    var NAME = o.rig.name, HELPER_RATE = o.rig.rate || 1, CUES = o.rig.cues || {}, TALL = 1.25, slot = o.slot, el = document.createElement('div');
    el.className = 'helper'; el.innerHTML = '<div class="h-in"><canvas width="8" height="8" aria-hidden="true"></canvas><button type="button" class="h-tap" aria-pressed="false"></button><span class="h-mute" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.4L12 18.6V5.4L7.4 9.5z"/><path d="M15.4 9.6l5 5m0-5l-5 5"/></svg></span></div>';
    document.body.appendChild(el);
    var inn = el.firstChild, cv = inn.firstChild, tap = cv.nextSibling;
    var A = new Audio(), L = new Audio(), S = { on: true, muted: false, docked: false, side: 'right', half: false, played: false, line: null, cut: null }, listeners = [], ci = 0, tick = 0;
    [A, L].forEach(function (a) { a.preload = 'auto'; a.preservesPitch = a.webkitPreservesPitch = true; });
    var t = null;
    try { t = window.BOLK_TEACHER.create(cv, { tex: o.tex, rig: o.rig, mouth: o.mouth }); } catch (e) { t = null; }
    if (!t) picture(); else t.loaded.catch(picture);
    function picture() { t = null; var i = new Image(); i.src = o.tex + 'still.webp'; i.alt = ''; i.className = 'h-still'; if (cv.parentNode) cv.replaceWith(i); }
    var calm = matchMedia('(prefers-reduced-motion: reduce)').matches; if (t && calm) t.set({ calm: true, still: true });

    function still(v) { S.still = v; if (t) t.set({ still: v }); say(v ? 'still' : 'moving'); }
    function say(ev) { listeners.forEach(function (f) { f(ev, S); }); }
    function label() {
      tap.setAttribute('aria-pressed', S.muted ? 'true' : 'false');
      tap.setAttribute('aria-label', S.muted ? NAME + ' is muted. Tap to bring the voice back.' : NAME + '. Tap to mute.');
      el.classList.toggle('muted', S.muted);
    }
    /* ---- his voice ---- */
    function speak(k, force) {
      if (!S.on) return false;
      S.cut = null; S.line = k; ci = 0;
      if (S.muted) { S.cut = k; S.line = null; if (t) t.gesture('nod'); say('blocked'); return false; }
      L.pause();
      if (A.key !== k) { A.src = o.clips + k + '.mp3'; A.key = k; } else A.currentTime = 0;
      A.playbackRate = A.defaultPlaybackRate = (/^\d\d-/.test(k) ? 1 : HELPER_RATE) * (S.half ? .5 : 1);
      var p = A.play(); if (t) t.voice({ get paused() { return A.paused && !A.waiting; }, get ended() { return A.ended; }, get currentTime() { return A.waiting ? 0 : A.currentTime; }, get playbackRate() { return A.playbackRate; } }, k); A.waiting = true;
      if (p) p.then(function () { S.played = true; A.waiting = false; }, function () { A.waiting = false; if (S.line === k && A.paused && !S.muted) { S.cut = k; S.line = null; if (t) t.hush(); say('needs-tap'); } });
      say('line'); return true;
    }
    /* ---- on the site: the governor owns every sound. He listens to it, and asks it to speak. ---- */
    var G = o.governor || null, lastUrl = null;
    function keyOf(url) { var i = (url || '').indexOf(o.folder); return i < 0 ? null : url.slice(i + o.folder.length).replace(/\.mp3.*$/, ''); }
    if (G) {
      addEventListener('bolk-voice', function (e) {
        var d = e.detail; if (!d.on) { S.line = null; if (t) t.hush(); return; }
        var k = keyOf(d.url), own = !!G.teacherSpeaking(); if (!k || !S.on || S.hiddenByTeacher) return;
        if (own) { S.played = true; S.line = k; S.cut = null; lastUrl = d.url; ci = 0; A = d.el; }
        if (t && !S.muted) t.voice(d.el, k);
      });
    }
    function gMute(m) { var u = G.teacherSpeaking(); G.setHelperMuted(m); if (m) S.cut = u; else if (S.cut) { var c = S.cut; S.cut = null; G.playTeacher(c); } }
    function silence() { if (G) { S.line = null; if (t) t.hush(); return null; } var k = S.line; A.pause(); if (t) t.hush(); S.line = null; say('stopped'); return k; }
    A.addEventListener('ended', function () { S.line = null; if (t) t.hush(); say('ended'); });
    A.addEventListener('playing', function () { A.waiting = false; });
    /* a letter the child taps: always sounds. He mouths it with them, unless he is muted. */
    function letter(k) {
      silence(); L.src = o.clips + k + '.mp3'; L.playbackRate = S.half ? .5 : 1; var p = L.play(); if (p) p.catch(function () { });
      if (t && S.on && !S.muted) t.voice({ get paused() { return L.paused && L.currentTime > 0; }, get ended() { return L.ended; }, get currentTime() { return L.currentTime; }, get playbackRate() { return L.playbackRate; } }, k);
    }
    function mute(m) {
      if (S.muted === m) return; S.muted = m;
      if (G) gMute(m); else if (m) S.cut = silence(); if (t) { t.set({ muted: m }); t.touch(); if (!m) t.gesture('lantern'); }
      label(); say(m ? 'muted' : 'unmuted');
      if (!G && !m && S.cut) speak(S.cut);
    }
    tap.addEventListener('click', function () {
      if (!S.played && !S.muted && !S.line) { S.played = true; if (G) { var c = S.cut || o.folder + 'greeting.mp3'; S.cut = null; G.playTeacher(c); } else speak(S.cut || 'greeting'); return; }     /* phones only allow sound after a touch: his first tap is hello */
      mute(!S.muted);
    });
    /* ---- the master switch ---- */
    function power(on) {
      if (S.on === on) return; S.on = on; if (G) G.setHelper(on);
      if (!on) { silence(); S.cut = null; el.classList.add('away'); setTimeout(function () { if (!S.on) { el.hidden = true; if (t) t.set({ seen: false }); } }, calm ? 0 : 420); }
      else { el.hidden = false; if (t) t.set({ seen: true }); place(true); void el.offsetWidth; el.classList.remove('away'); if (S.muted) { S.muted = false; if (G) G.setHelperMuted(false); if (t) t.set({ muted: false }); label(); } setTimeout(function () { if (!S.on || S.hiddenByTeacher) return; if (G) G.playTeacher(o.folder + 'greeting.mp3'); else speak('greeting'); }, calm ? 0 : 260); }
      say(on ? 'on' : 'off');
    }
    /* ---- he comes along ---- */
    var big = 0, small = 0, settle = 0;
    function dockBox() { var W = document.documentElement.clientWidth, H = window.innerHeight; small = Math.round(Math.max(118, Math.min(168, W * .34, H * .23))); var x = S.side === 'right' ? W - small - 4 : 4, lift = 0;
      if (o.clear) document.querySelectorAll(o.clear).forEach(function (b) { var r = b.getBoundingClientRect(); if (r.left < x + small && r.right > x) lift = Math.max(lift, H - b.offsetTop + 4); });   /* he stands on top of whatever is already in his corner */
      return { x: x, y: H - small * TALL + 4 - lift, s: small }; }
    function place(now) {
      var r = slot.getBoundingClientRect(), D = dockBox(); big = r.width;
      el.style.width = big + 'px'; el.style.height = big * TALL + 'px';
      if (S.docked) { el.style.position = 'fixed'; el.style.left = el.style.top = '0'; el.style.transform = 'translate3d(' + D.x + 'px,' + D.y + 'px,0) scale(' + D.s / big + ')'; }
      else { el.style.position = 'absolute'; el.style.left = r.left + scrollX + 'px'; el.style.top = r.top + scrollY + 'px'; el.style.transform = 'none'; }
      if (now) sharp();
    }
    function sharp() { if (t) t.size(Math.min(1100, (S.docked ? small : big) * Math.min(window.devicePixelRatio || 1, 2.5))); }
    function move() {                                            /* measure, jump, then ease back from where he was */
      var a = inn.getBoundingClientRect(); place(); inn.style.transition = 'none'; inn.style.transform = 'none'; var b = inn.getBoundingClientRect(), k = b.width / big;
      if (!calm && !S.still && a.width) {
        inn.style.transform = 'translate(' + (a.left - b.left) / k + 'px,' + (a.top - b.top) / k + 'px) scale(' + a.width / b.width + ')'; void inn.offsetWidth;
        inn.style.transition = 'transform .62s cubic-bezier(.3,1.18,.45,1)'; inn.style.transform = 'none'; if (!S.docked) sharp();
      }
      clearTimeout(settle); settle = setTimeout(function () { inn.style.transition = ''; sharp(); }, calm || S.still ? 0 : 660);
    }
    function follow() {
      var r = slot.getBoundingClientRect(), seen = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, o.top || 0)) / r.height, d = S.docked ? seen < .72 : seen < .42;
      if (d !== S.docked) { S.docked = d; if (!d) S.side = 'right'; el.classList.toggle('docked', d); if (S.on) move(); else place(true); say('moved'); }
    }
    addEventListener('scroll', function () { if (!tick) tick = requestAnimationFrame(function () { tick = 0; follow(); }); }, { passive: true });
    function resized() { if (S.hiddenByTeacher) return; place(true); follow(); }
    addEventListener('resize', resized); if (window.ResizeObserver) new ResizeObserver(function () { if (!S.docked) place(true); }).observe(document.body);
    if (o.clear && window.MutationObserver) new MutationObserver(function (m) { if (S.docked && S.on && !S.hiddenByTeacher && m.some(function (c) { return [].concat([].slice.call(c.addedNodes), [].slice.call(c.removedNodes)).some(function (n) { return n.matches && n.matches(o.clear); }); })) move(); }).observe(document.body, { childList: true });
    /* he gets out of the way of a drawing hand, and watches what the child touches */
    addEventListener('pointermove', function (e) {
      if (!e.buttons || !S.docked || !S.on || !e.target.closest || !e.target.closest('[data-draw]')) return; watch(e);
      var D = dockBox(); if (e.clientX > D.x - 22 && e.clientX < D.x + D.s + 22 && e.clientY > D.y - 22) { S.side = S.side === 'right' ? 'left' : 'right'; move(); }
    }, { passive: true });
    addEventListener('pointerdown', function (e) { if (!el.contains(e.target)) watch(e); }, { passive: true });
    function watch(e) { if (!t) return; var r = inn.getBoundingClientRect(), x = e.clientX - (r.left + r.width * .52), y = e.clientY - (r.top + r.height * .3), n = Math.hypot(x, y) || 1, f = Math.min(1, n / 160); t.look(x / n * f, y / n * f); }
    /* hands follow the recording */
    (function loop() { requestAnimationFrame(loop); if (!S.line || !t) return; var c = CUES[S.line.replace(/-(?=[a-z]+$)(?!name|sound|word).*$/, '').replace('_back', '')] || [], n = A.currentTime; while (ci < c.length && n >= c[ci][0]) t.gesture(c[ci++][1]); say('time'); })();
    if (o.master) { o.master.addEventListener('click', function () { power(!S.on); }); listeners.push(function (e) { if (e === 'on' || e === 'off') o.master.setAttribute('aria-checked', S.on ? 'true' : 'false'); }); }
    if (G) { still(!G.helperMoves()); addEventListener('bolk-helper-change', function () { if (S.still !== !G.helperMoves()) still(!G.helperMoves()); }); if (G.helperMuted()) { S.muted = true; if (t) t.set({ muted: true }); } if (!G.helperOn()) { S.on = false; el.hidden = true; el.classList.add('away'); if (t) t.set({ seen: false }); if (o.master) o.master.setAttribute('aria-checked', 'false'); } }
    label(); place(true); follow(); if (t) t.loaded.then(function () { place(true); el.classList.add('ready'); }, function () { el.classList.add('ready'); }); else el.classList.add('ready');
    return {
      state: S, audio: A, letterAudio: L, teacher: function () { return t; }, el: el, speak: speak, letter: letter, power: power, mute: mute, on: function (f) { listeners.push(f); },
      missed: function (url) { if (S.muted) S.cut = url; },                                   /* a line that came while he was muted: he says it when he is back */
      show: function (v) { S.hiddenByTeacher = !v; if (G && S.muted !== G.helperMuted()) { S.muted = G.helperMuted(); if (t) t.set({ muted: S.muted }); label(); } el.style.display = v ? '' : 'none'; if (t) t.set({ seen: v && S.on }); if (v) { place(true); follow(); } },
      still: still,
      half: function (h) { S.half = h; if (S.line) A.playbackRate = (/^\d\d-/.test(S.line) ? 1 : HELPER_RATE) * (h ? .5 : 1); }, calm: function (c) { calm = c; if (t) t.set({ calm: c }); }, isCalm: function () { return calm; }
    };
  }
  window.BOLK_HELPER = { create: create };
})();
