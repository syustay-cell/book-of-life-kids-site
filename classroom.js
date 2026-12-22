/* Book of Life Kids — website Classroom engine.
   Ports the Classroom space's lesson system (client/src/lesson.tsx +
   server/src/actions.ts rules) to a static page:
   - 22 letters, 5 activities each (Meet / Hear / Trace / Color / Play)
   - 1 star per completed activity, 110 stars for the whole alphabet
   - the space's 11 milestone badges, with the space's own earning rules
   - Hear plays the Moses-voice clips (audio/classroom/*.mp3) — the device
     speech voice is never used anywhere on this page.
   Progress lives in ONE per-child ledger (localStorage stand-in until the
   account wiring lands), keyed by the child's identity: name + birthdate —
   the same match key the website account's children and the Classroom
   space's children bind to.
   PRIVACY GATE (2026-12-21): child data exists ONLY inside a verified
   session (a signed-in account or a Golden Key). A signed-out visitor
   gets an empty, memory-only classroom: no names, no roster, no
   progress — and any ledger a previous session left on this device is
   wiped on sight. The old migration seed (ledger-seed.js) is deleted:
   real child data never ships in a site file again. */
"use strict";
(function () {
  var DATA = window.BOLK_CLASSROOM_DATA;
  var LETTERS = DATA.letters, ACTIVITIES = DATA.activities, BADGES = DATA.badges;
  var ACT_KEYS = ACTIVITIES.map(function (a) { return a.key; });
  var LS_KEY = "bolkClassroomSite.v2";
  var CLIP_BASE = "audio/classroom/";

  function keyOf(name, birthDate) { return (name || "").trim().toLowerCase() + "|" + (birthDate || ""); }

  function bolkSessionActive() {
    try { if (sessionStorage.getItem("bolkKid")) return true; } catch (e) {}
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf("sb-") === 0 && k.indexOf("-auth-token") > 0) {
          var v = JSON.parse(localStorage.getItem(k) || "null");
          if (v && v.access_token && (!v.expires_at || v.expires_at * 1000 > Date.now())) return true;
        }
      }
    } catch (e) {}
    return false;
  }
  var GUEST_LOCK = !bolkSessionActive();
  window.BOLK_GUEST_LOCK = GUEST_LOCK;
  var store = {};
  if (GUEST_LOCK) {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    store = { profiles: {} };
  } else {
    try { store = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch (e) { store = {}; }
    if (!store.profiles) store.profiles = {};
  }
  var identity = null; // {name, birthDate, key}
  if (store.lastKey && store.profiles[store.lastKey]) {
    var lr = store.profiles[store.lastKey];
    identity = { name: lr.name, birthDate: lr.birthDate, key: store.lastKey };
  }
  /* A guest gets a memory-only stand-in profile (2026-12-21): with no
     profile at all, completeActivity exited at its first line and the
     guest funnel's spend() check was never reached — no completion
     could register and the preview pop-up could never fire (found by
     two live drives). The stand-in lets a guest's completions land
     in-session (the picker still shows the login gate, save() still
     writes nothing, and the ledger push is skipped below), so the
     preview tastes real and the hours gate can actually speak. */
  if (GUEST_LOCK) {
    identity = { name: "Guest friend", birthDate: "", key: "__guest__" };
    store.profiles["__guest__"] = { name: "Guest friend", birthDate: "", done: {} };
  }


  function save() {
    if (GUEST_LOCK) return; /* a guest's classroom writes nothing, anywhere */
    store.lastKey = identity ? identity.key : "";
    try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) {}
  }
  save();
  function prof() {
    if (!identity) return null;
    if (!store.profiles[identity.key]) store.profiles[identity.key] = { name: identity.name, birthDate: identity.birthDate, done: {} };
    return store.profiles[identity.key];
  }
  function doneSet(order) {
    var p = prof();
    return new Set(p && p.done[order] ? p.done[order] : []);
  }
  function allRows() {
    var p = prof(), rows = [];
    if (!p) return rows;
    Object.keys(p.done).forEach(function (ord) {
      p.done[ord].forEach(function (act) { rows.push({ letterOrder: Number(ord), activity: act }); });
    });
    return rows;
  }
  /* Badge rules — the Classroom server's own tests (actions.ts BADGE_DEFS). */
  var BADGE_TESTS = {
    "first-steps": function (r) { return r.length >= 1; },
    "letter-master": function (r) {
      var c = {};
      r.forEach(function (x) { c[x.letterOrder] = (c[x.letterOrder] || 0) + 1; });
      return Object.keys(c).some(function (k) { return c[k] >= 5; });
    },
    "halfway": function (r) { return new Set(r.map(function (x) { return x.letterOrder; })).size >= 11; },
    "all-letters": function (r) { return new Set(r.map(function (x) { return x.letterOrder; })).size >= 22; },
    "alphabet-champion": function (r) { return r.length >= 110; },
    "tracer": function (r) { return r.filter(function (x) { return x.activity === "trace"; }).length >= 5; },
    "artist": function (r) { return r.filter(function (x) { return x.activity === "color"; }).length >= 5; },
    "player": function (r) { return r.filter(function (x) { return x.activity === "game"; }).length >= 5; },
    "star-25": function (r) { return r.length >= 25; },
    "star-50": function (r) { return r.length >= 50; },
    "star-100": function (r) { return r.length >= 100; }
  };
  function earnedBadges() {
    var rows = allRows();
    return Object.keys(BADGE_TESTS).filter(function (k) { return BADGE_TESTS[k](rows); });
  }
  function completeActivity(order, act) {
    var p = prof();
    if (!p) { showPickerNudge(); return []; }
    var before = new Set(earnedBadges());
    if (!p.done[order]) p.done[order] = [];
    var wasNew = p.done[order].indexOf(act) === -1;
    /* Guest preview funnel (2026-12-21): a new completion checks the
       guest's preview window (HOURS, Serg's ruling); past the window
       the star is not awarded and the pop-up explains why. */
    if (wasNew && window.BOLK_GUEST && !window.BOLK_GUEST.spend()) return [];
    if (wasNew) {
      p.done[order].push(act);
      /* Date every star from tonight forward (2026-12-20): the period
         cards (this week's / this month's stars) sum from these. */
      if (!p.doneDates) p.doneDates = {};
      p.doneDates[order + '|' + act] = new Date().toISOString().slice(0, 10);
      /* Record it in the shared ledger too (2026-12-21): the parent
         side reads the server copy, so a star earned here shows there. */
      if (!GUEST_LOCK && window.BOLK && window.BOLK.classroomPush && identity) {
        try { window.BOLK.classroomPush(identity.key, [{ item: 'L:' + order + ':' + act, done_on: p.doneDates[order + '|' + act] }]); } catch (e) {}
      }
    }
    save();
    var fresh = earnedBadges().filter(function (k) { return !before.has(k); });
    renderSummary(); renderPath();
    Menachem.reactComplete(order, act, wasNew, fresh);
    return fresh;
  }

  /* ---------- the switcher (2026-12-21): one tap on a chip switches
     the active profile immediately. The old name/birthdate form, its
     confirm button and the saved-learners dropdown are DELETED —
     Serg's no-parallel-tracks rule: one switcher, one track. ------- */
  var curEl = document.getElementById("curProfile");
  function showPickerNudge() {
    if (GUEST_LOCK) {
      curEl.textContent = "🔑 Log in (top corner) to save stars under your child — guests can look around, but nothing is saved.";
      return;
    }
    curEl.textContent = "Tap a name above to choose who's learning — the stars are saved under the right profile.";
    var pk = document.querySelector(".picker");
    if (pk) { pk.scrollIntoView({ behavior: "smooth", block: "center" }); }
  }
  function setIdentity(name, birthDate, keyOverride) {
    identity = { name: name, birthDate: birthDate, key: keyOverride || keyOf(name, birthDate) };
    prof(); save();
    renderPicker(); renderSummary(); renderPath(); closeLesson();
    if (window.BOLK_setYeshivaProfile) window.BOLK_setYeshivaProfile(name, birthDate);
    if (window.BOLK_onProfileChange) window.BOLK_onProfileChange();
    syncWhenReady(0);
  }
  var chipsEl = null;
  function renderChips() {
    var pk = document.querySelector(".picker");
    if (!pk) return;
    if (!chipsEl) {
      chipsEl = document.createElement("div");
      chipsEl.className = "picker-chips";
      chipsEl.setAttribute("aria-label", "Who is learning — tap to switch");
      pk.insertBefore(chipsEl, pk.firstChild);
    }
    var parentRec = store.profiles["parent"];
    var parentName = parentRec ? (parentRec.name || "").trim().toLowerCase() : "";
    var keys = Object.keys(store.profiles).filter(function (k) {
      if (k === "parent" || !parentName) return true;
      return (store.profiles[k].name || "").trim().toLowerCase() !== parentName;
    });
    keys.sort(function (a, b) { return a === "parent" ? -1 : (b === "parent" ? 1 : 0); });
    if (!keys.length) { chipsEl.innerHTML = ""; return; }
    chipsEl.innerHTML = '<span class="pc-label">Who’s learning?</span>' + keys.map(function (k) {
      var r = store.profiles[k];
      var nm = (r.name || "?").trim();
      var on = identity && identity.key === k;
      return '<button type="button" class="pchip' + (on ? " on" : "") + '" data-pchip="' + k + '">'
        + '<span class="pchip-av">' + nm.charAt(0).toUpperCase() + '</span>'
        + (k === "parent" ? "⭐ " : "") + nm.split(/\s+/)[0] + (k === "parent" ? " (you)" : "") + '</button>';
    }).join("");
    chipsEl.querySelectorAll("[data-pchip]").forEach(function (b) {
      b.addEventListener("click", function () { window.BOLK_setActiveProfile(b.getAttribute("data-pchip")); });
    });
  }
  function renderPicker() {
    if (GUEST_LOCK) {
      curEl.textContent = "🔑 This classroom keeps each child's own progress — log in (top corner) to open your child's classroom. You can look around the letters freely.";
      var pk = curEl.closest ? curEl.closest(".picker") : null;
      if (pk) pk.querySelectorAll("button, .standin").forEach(function (el) { el.style.display = "none"; });
      return;
    }
    curEl.textContent = identity ? ("Learning as: " + identity.name) : "";
    renderChips();
  }
  window.BOLK_getProfile = function () { return identity ? { name: identity.name, birthDate: identity.birthDate, lane: (store.profiles[identity.key] || {}).lane || '' } : null; };
  /* One switcher, everywhere (Serg, 2026-12-21): the parent is a
     first-class profile (key 'parent'); tapping any profile — his own
     or a child's — makes it the active one for the whole session on
     this device, and every star follows the active profile. */
  window.BOLK_setActiveProfile = function (key, name, birthDate) {
    if (!key) return false;
    if (!store.profiles[key]) store.profiles[key] = { name: name || "", birthDate: birthDate || "", done: {} };
    var rec = store.profiles[key];
    setIdentity(rec.name || name || "", rec.birthDate != null ? rec.birthDate : (birthDate || ""), key);
    return true;
  };

  /* ---------- The Teachers (Route B port, Piece 1 — 2026-12-21).
     Two teachers, one engine: Menachem and Rebecca. The parent picks
     per child (panel + add-child); the pick rides the profile store
     (rec.teacher, bound from children.teacher). VOICE PURITY: every
     helper clip resolves from the ACTIVE child's teacher library —
     audio/<teacher>/ — so a Rebecca child never hears a Menachem
     clip, and the frame carries her name and letter. Default:
     Menachem, until the parent picks. The corrected letter/word
     clips are shared under both teachers (one lesson set). */
  var TEACHERS = { menachem: { name: "Menachem", initial: "מ" }, rebecca: { name: "Rebecca", initial: "ר" } };
  function teacherKey() {
    var p = prof(); var t = p && p.teacher;
    if (!t && window.BOLK && window.BOLK.activeChild) { var ac = window.BOLK.activeChild(); if (ac && ac.teacher) t = ac.teacher; }
    return TEACHERS[t] ? t : "menachem";
  }
  function teacher() { return TEACHERS[teacherKey()]; }

  /* ---------- Menachem the Helper — ALIVE (2026-12-21, Serg's spec).
     ONE Menachem: this engine REPLACES the static greeter that stood
     here earlier the same day (deleted, no fallback). He plugs into
     what already exists — the progress ledger is his memory (no
     separate store), the speaker governor is his voice channel, the
     profile switcher tells him who is learning.
     Voice rule: recorded clips ONLY (MENACHEM_CLIPS, recorded by the
     Content lane into audio/menachem/). A line with no clip yet is
     text-only — Menachem never uses device TTS. Speaker choice: the
     Golden Key rooms map in kid sessions; on in parent sessions. --- */
  /* His recorded lines (Content lane, 2026-12-21): 7 keys x generic +
     named versions. Resolution: named first (mia, aurora, joshua, avi,
     thalia; the parent profile hears the 'parent' versions), generic
     fallback. A line whose clip is missing stays text-only. */
  var MENACHEM_NAMES = { mia: 1, aurora: 1, joshua: 1, avi: 1, thalia: 1 };
  function clipFor(key) {
    if (!key) return null;
    var tok = null;
    if (identity && identity.key === "parent") tok = "parent";
    else if (identity) {
      var fn = (identity.name || "").split(/\s+/)[0].toLowerCase();
      if (MENACHEM_NAMES[fn]) tok = fn;
    }
    return "audio/" + teacherKey() + "/" + key + (tok ? "-" + tok : "") + ".mp3";
  }
  var Menachem = (function () {
    var greetedKey = "__none__", stallTimer = null, currentClip = null;
    /* SPEAKER REDESIGN (Piece 2, 2026-12-21): his voice state is no
       longer a private flag here. The ONE voice switch on his card
       (the governor's gate, bolk-audio.js) governs the whole
       classroom: switch OFF = total silence — his auto-speech, the
       quiz, the Hear rows and the Words classroom all check the
       same gate, so the old defect (muted on top, talking below)
       cannot exist. The Golden Key's speakers-off overrides all. */
    function voiceAllowed() {
      return !window.BOLK_AUDIO || window.BOLK_AUDIO.voiceAllowed();
    }
    function kidSpeakersOff() {
      return !!window.BOLK_AUDIO && window.BOLK_AUDIO.kidSpeakersOff();
    }
    var PAST = { meet: "met", hear: "listened to", trace: "traced", color: "colored", game: "played the game with" };
    var LABEL = {}; ACTIVITIES.forEach(function (a) { LABEL[a.key] = a.label; });
    function $(id) { return document.getElementById(id); }
    function letterByOrder(o) { for (var i = 0; i < LETTERS.length; i++) if (LETTERS[i].order === o) return LETTERS[i]; return null; }
    function memory() {
      var rec = prof();
      var mastered = [], inProgress = null, lastText = "", lastDate = "";
      LETTERS.forEach(function (L) {
        var c = ACT_KEYS.filter(function (k) { return doneSet(L.order).has(k); }).length;
        if (c === ACT_KEYS.length) mastered.push(L);
        else if (c > 0 && !inProgress) inProgress = L;
      });
      if (rec && rec.doneDates) Object.keys(rec.doneDates).forEach(function (k) {
        if (rec.doneDates[k] >= lastDate) {
          lastDate = rec.doneDates[k];
          var parts = k.split("|");
          var L = letterByOrder(parseInt(parts[0], 10));
          if (L) lastText = (LABEL[parts[1]] || parts[1]) + " with " + L.name;
        }
      });
      var missing = {};
      LETTERS.forEach(function (L) {
        var ds = doneSet(L.order);
        var any = ACT_KEYS.some(function (k) { return ds.has(k); });
        if (any) ACT_KEYS.forEach(function (k) { if (!ds.has(k)) missing[k] = (missing[k] || 0) + 1; });
      });
      var tricky = null, mx = 0;
      Object.keys(missing).forEach(function (k) { if (missing[k] > mx) { mx = missing[k]; tricky = k; } });
      return { mastered: mastered, inProgress: inProgress, lastText: lastText, tricky: tricky };
    }
    function say(text, clipKey) {
      var line = $("menachemLine"); if (!line) return;
      var nm = document.querySelector(".menachem-name"); if (nm) nm.textContent = teacher().name + " the Helper";
      var av = document.querySelector(".menachem-av"); if (av) av.textContent = teacher().initial;
      line.textContent = text;
      currentClip = clipFor(clipKey);
      /* The voice switch on his card is drawn and synced by the
         governor; here he only speaks — and only when the gate is
         open. */
      if (currentClip && voiceAllowed() && window.BOLK_AUDIO) {
        try { window.BOLK_AUDIO.playClip(currentClip); } catch (e) {}
      }
      armStall();
    }
    function armStall() {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(function () {
        if (!identity || !currentOrder) return;
        say("Keep going — you're doing great. I'm right here with you.", "nudge");
      }, 50000);
    }
    function greetIfNeeded() {
      var key = GUEST_LOCK ? "__guest__" : (identity ? identity.key : "__none__");
      if (key === greetedKey) return;
      greetedKey = key;
      if (GUEST_LOCK) { say("Shalom! I'm " + teacher().name + ", the Helper. Log in, and I'll walk with your child through the Aleph-Bet, letter by letter.", "greeting"); return; }
      if (!identity) { say("Shalom! I'm " + teacher().name + ", the Helper. Tap a name above to choose who's learning, and we'll start together.", "greeting"); return; }
      var first = (identity.name || "").split(/\s+/)[0];
      var m = memory();
      if (!m.mastered.length && !m.inProgress && !m.lastText) {
        say("Shalom, " + first + "! I'm " + teacher().name + ", your Helper. Let's meet the letter Aleph together — tap it below and we'll begin.", "greeting");
        return;
      }
      var t = "Shalom, " + first + "! Welcome back.";
      if (m.lastText) t += " Last time you finished " + m.lastText + ".";
      if (m.inProgress) {
        var ds2 = doneSet(m.inProgress.order);
        var nextAct = ACT_KEYS.find(function (k) { return !ds2.has(k); });
        t += " " + m.inProgress.name + " is waiting for you — " + (LABEL[nextAct] || "the next step") + " is next.";
      } else if (m.mastered.length === LETTERS.length) {
        t += " You've walked the whole Aleph-Bet path — beautiful work!";
      }
      if (m.tricky) t += " And " + (LABEL[m.tricky] || "that part") + " can be tricky — we'll take it slow, together.";
      say(t, "greeting_back");
    }
    function reactComplete(order, act, wasNew, freshBadges) {
      if (!identity) return;
      var first = (identity.name || "").split(/\s+/)[0];
      var L = letterByOrder(order); if (!L) return;
      if (!wasNew) { say("Fresh from zero, " + first + " — and your stars stay right where they belong. Nice work.", "praise"); updateRedo(); return; }
      var d = doneSet(order);
      var letterDone = ACT_KEYS.every(function (k) { return d.has(k); });
      if (letterDone) {
        var nx = letterByOrder(order + 1);
        say("⭐ " + L.name + " is yours, " + first + " — every star! " + (nx ? ("Next up: " + nx.name + ". Tap it when you're ready.") : "That was the last letter — the whole Aleph-Bet!"), "celebrate");
      } else {
        var nextAct = ACT_KEYS.find(function (k) { return !d.has(k); });
        say("You did it, " + first + "! You " + (PAST[act] || "finished") + " " + L.name + "." + (nextAct ? (" Next, let's do " + (LABEL[nextAct] || "the next step") + ".") : ""), "praise");
      }
      if (freshBadges && freshBadges.length) say($("menachemLine").textContent + " And you earned a new badge!", "celebrate");
      updateRedo();
    }
    function reactWord(data) {
      if (!identity || !data) return;
      var first = (identity.name || "").split(/\s+/)[0];
      if (data.correct === false) {
        say("Don't worry about it, " + first + " — that one was tricky. You'll get back to it. Take a breath and try again when you're ready.", "comfort");
      } else if (data.correct === true) {
        say("Yes! You read " + (data.word ? "“" + data.word + "” " : "") + "beautifully, " + first + ".", "praise");
      }
    }
    var lastRemark = "";
    function onLessonRender() {
      updateRedo();
      armStall();
      if (!identity || !currentOrder) return;
      var m = memory();
      var rk = currentOrder + ":" + currentTab;
      if (m.tricky && currentTab === m.tricky && rk !== lastRemark && !doneSet(currentOrder).has(currentTab)) {
        lastRemark = rk;
        var first = (identity.name || "").split(/\s+/)[0];
        say("This is the part that was tricky last time — take your time, " + first + ". I'm right here with you.", "comfort");
      }
    }
    function updateRedo() {
      var row = $("menachemRedo"); if (!row) return;
      var show = !!(identity && currentOrder && doneSet(currentOrder).has(currentTab) && !(redoOrder === currentOrder && redoTab === currentTab));
      row.style.display = show ? "" : "none";
      if (show) {
        var tx = $("menachemRedoText");
        if (tx) tx.textContent = "Want to play " + (LABEL[currentTab] || "this") + " fresh from zero? Your stars stay earned.";
      }
    }
    function init() {
      /* The voice switch (#menachemSpeak) is bound by the governor
         itself ([data-bolk-voice-switch]) — no handler here. */
      var rb = $("menachemRedoBtn");
      if (rb) rb.addEventListener("click", function () {
        if (!currentOrder) return;
        redoOrder = currentOrder; redoTab = currentTab;
        renderLesson();
        say("Fresh page! Let's go from the top — I'm with you.", "redo");
      });
      var card = $("menachemCard");
      if (card) card.addEventListener("click", function () { armStall(); });
    }
    /* The letter quiz speaks its questions (Serg, 2026-12-21): in
       Menachem's voice, through the governor's chain player — his
       question lead, then the letter's own recorded name / sound /
       word clip. The governor's gate governs it like everything
       else: switch off or Golden Key speakers-off = it never
       speaks. A lead that is not recorded yet is skipped by the
       chain — the letter clip still speaks. */
    function quizSpeakersOff() { return kidSpeakersOff(); }
    function quizAsk(round, btn) {
      if (!round || !round.speak || !round.speak.length) return;
      if (!voiceAllowed()) return;
      if (window.BOLK_AUDIO) { try { window.BOLK_AUDIO.playChain(btn || null, round.speak); } catch (e) {} }
    }
    /* His in-the-round voice (engine behavior, ported 2026-12-21):
       a right pick earns his praise, a miss earns his comfort, and
       the second miss in a row lights his lantern on the answer —
       he never answers it for her. */
    function quizReact(kind, answerName) {
      if (kind === "praise") say("🎉 Yes — that's " + answerName + "! Beautiful work.", "praise");
      else if (kind === "lantern") say("Look — I'm lighting the right one for you. You tap it!", "nudge");
      else say("Keep going — you'll find it. I'm right here with you.", "comfort");
    }
    return { say: say, greetIfNeeded: greetIfNeeded, reactComplete: reactComplete, reactWord: reactWord, onLessonRender: onLessonRender, updateRedo: updateRedo, init: init, quizAsk: quizAsk, quizSpeakersOff: quizSpeakersOff, quizReact: quizReact };
  })();
  window.BOLK_menachem = function (kind, data) { if (kind === "word") Menachem.reactWord(data); };

  /* ---------- server sync: the shared ledger of record (2026-12-21) ----------
     Serg's rule: progress is recorded ONCE and every side shows the
     same truth. The local store is this device's working cache; the
     record itself lives in Supabase (classroom_progress). On identity:
     pull the server copy, merge (union; earliest date wins), then push
     whatever this device has that the server lacks — so progress made
     in any browser (a Golden Key opened from Messages, a parent
     session in Safari) converges to one truth the parent panel reads.
     Kid sessions ride the Golden Key RPCs via the bolk-kid shim;
     parent sessions ride the account RPCs. BOLK loads after this
     script, so the first sync waits for it. Signed-out: local only. */
  var syncBusy = false;
  function syncClassroom() {
    if (!identity || syncBusy) return;
    if (!window.BOLK || !window.BOLK.classroomPullAll || !window.BOLK.classroomPush) return;
    syncBusy = true;
    var done = function () { syncBusy = false; };
    window.BOLK.classroomPullAll().then(function (rows) {
      var p = prof(); if (!p) return;
      if (!p.doneDates) p.doneDates = {};
      var serverHas = {};
      (rows || []).forEach(function (r) {
        if (r.child_key !== identity.key) return;
        serverHas[r.item] = r.done_on;
        if (/^S:/.test(r.item)) {
          /* Worksheet completions (Piece 3) ride the same ledger:
             merge them into the profile's sheet map, earliest date
             wins — the same rule the L: items follow below. */
          if (!p.sheets) p.sheets = {};
          if (!p.sheets[r.item] || (r.done_on && r.done_on < p.sheets[r.item])) p.sheets[r.item] = r.done_on;
          return;
        }
        if (/^T:/.test(r.item)) {
          /* Trophy snaps (Piece 5) ride the same ledger as KEYS:
             the row records that a trophy picture was earned that
             day; the picture itself lives on the device (p.snaps).
             Earliest date wins, like everything else here. */
          if (!p.snapDates) p.snapDates = {};
          if (!p.snapDates[r.item] || (r.done_on && r.done_on < p.snapDates[r.item])) p.snapDates[r.item] = r.done_on;
          return;
        }
        var m = /^L:(\d+):(.+)$/.exec(r.item);
        if (!m) return;
        var ord = m[1], act = m[2];
        if (!p.done[ord]) p.done[ord] = [];
        if (p.done[ord].indexOf(act) === -1) p.done[ord].push(act);
        var dk = ord + '|' + act;
        if (!p.doneDates[dk] || (r.done_on && r.done_on < p.doneDates[dk])) p.doneDates[dk] = r.done_on;
      });
      save(); renderSummary(); renderPath();
      if (currentOrder) renderSheets(letterByOrder(currentOrder), true);
      var push = [];
      Object.keys(p.done).forEach(function (ord) {
        (p.done[ord] || []).forEach(function (act) {
          var item = 'L:' + ord + ':' + act;
          if (!serverHas[item]) push.push({ item: item, done_on: p.doneDates[ord + '|' + act] || new Date().toISOString().slice(0, 10) });
        });
      });
      if (p.sheets) Object.keys(p.sheets).forEach(function (item) {
        if (!serverHas[item]) push.push({ item: item, done_on: p.sheets[item] });
      });
      if (p.snapDates) Object.keys(p.snapDates).forEach(function (item) {
        if (!serverHas[item]) push.push({ item: item, done_on: p.snapDates[item] });
      });
      if (push.length) { try { window.BOLK.classroomPush(identity.key, push); } catch (e) {} }
    }).then(done, done);
  }
  function syncWhenReady(tries) {
    if (window.BOLK && window.BOLK.classroomPullAll) { syncClassroom(); return; }
    if ((tries || 0) < 12) setTimeout(function () { syncWhenReady((tries || 0) + 1); }, 700);
  }
  /* Golden Key kid mode: the key already says who is learning. Resolve
     the classroom identity from the child's key (same name|birthdate
     key the server uses) so the picker can be hidden entirely. */
  window.BOLK_setProfileByKey = function (key) {
    var rec = store.profiles[key];
    if (!rec) {
      /* Fresh device: the key itself carries name|birthdate — open her
         ledger page under that same key so her stars have a home. */
      var cut = (key || "").lastIndexOf("|");
      if (cut <= 0) return false;
      rec = { name: key.slice(0, cut), birthDate: key.slice(cut + 1), done: {} };
      store.profiles[key] = rec;
    }
    setIdentity(rec.name, rec.birthDate);
    return true;
  };
  window.BOLK_refreshSummary = renderSummary;

  /* ---------- summary ---------- */
  function renderSummary() {
    Menachem.greetIfNeeded();
    var rows = allRows();
    /* Word stars (Words classroom, words.js) join the same per-child total. */
    var stars = rows.length + (window.BOLK_wordStarCount ? window.BOLK_wordStarCount() : 0);
    var mastered = 0;
    LETTERS.forEach(function (L) { if (doneSet(L.order).size >= 5) mastered++; });
    document.getElementById("sumStars").textContent = stars + " ⭐";
    document.getElementById("sumLetters").textContent = mastered + " of 22 letters mastered";
    var earned = new Set(earnedBadges());
    var html = "";
    Object.keys(BADGES).forEach(function (k) {
      var b = BADGES[k], has = earned.has(k);
      html += '<span class="badgechip' + (has ? "" : " locked") + '" title="' + b.blurb + '">' + b.icon + " " + b.name + (has ? "" : " · not yet") + "</span>";
    });
    if (window.BOLK_wordBadgeInfo) {
      window.BOLK_wordBadgeInfo().forEach(function (wb) {
        html += '<span class="badgechip' + (wb.earned ? "" : " locked") + '" title="' + wb.blurb + '">' + wb.icon + " " + wb.name + (wb.earned ? "" : " · not yet") + "</span>";
      });
    }
    document.getElementById("badgeRow").innerHTML = html;
    renderCertificates();
  }

  /* ---------- The 90-Day Pace (Route B port, Piece 4 — 2026-12-21) ----------
     Serg's ruling: letters open on a WEEKLY pace across 90 DAYS —
     "in 90 days they'll know their alphabet" — and the classroom
     SHOWS how many letters open this week. Progression is EARNED
     through the work, never a quick button: more worksheets on the
     current letter come before the next letter opens.
     THE UNITS: 27 — the 22 letters plus the 5 end-of-word shapes
     (Kaf/Mem/Nun/Pe/Tzadi Sofit), which are taught inside their
     letter's own lesson (Meet shows the Sofit, Hear carries its
     clips), so a unit of the pace is finished when its letter's
     five steps are done. Units open two a week across 13 weeks
     (the last week carries three), which is the 90 days with room
     to breathe.
     THE ONE GATE RULE: a letter opens when its week has arrived
     AND the letter before it is finished — all five of its steps
     done, or at least 14 of today's 21 worksheets done. A letter
     the child has already started (any step done) is never locked
     back up. There is no second gating system: renderPath draws
     open/coming from letterState(), and openLesson() refuses
     through the very same function.
     THE CLOCK: day 1 is the date of the child's first ledger item
     (an L: step date in doneDates, or an S: worksheet date in
     sheets) — derived from the ONE ledger, no new store, no new
     table. Week = ceil(day / 7), capped at week 13; day caps at
     90. Guests ride the stand-in profile: no dates survive a
     visit, so a guest always stands at week 1, day 1 — week 1
     open, everything else Coming.
     The Parent Mirror reads this same state through
     window.BOLK_pace(childKey) — it keeps no pace of its own. */
  var PACE_DAYS = 90, PACE_WEEKS = 13, PACE_SHEETS_TO_OPEN = 14;
  var UNITS = [];
  LETTERS.forEach(function (L) {
    UNITS.push({ kind: "letter", order: L.order, name: L.name });
    if (L.finalGlyph) UNITS.push({ kind: "final", order: L.order, name: (L.final && L.final.name) || (L.name + " Sofit") });
  });
  function unitWeek(idx) { return Math.min(PACE_WEEKS, Math.floor(idx / 2) + 1); }
  function letterWeek(order) {
    for (var i = 0; i < UNITS.length; i++) if (UNITS[i].kind === "letter" && UNITS[i].order === order) return unitWeek(i);
    return 1;
  }
  function thisWeekNames(week) {
    var names = [];
    UNITS.forEach(function (u, i) { if (u.kind === "letter" && unitWeek(i) === week) names.push(u.name); });
    return names;
  }
  function recStepCount(rec, order) { return rec && rec.done && rec.done[order] ? rec.done[order].length : 0; }
  function recSheetsToday(rec, order) {
    if (!rec || !rec.sheets) return 0;
    var day = sheetToday(), n = 0;
    Object.keys(rec.sheets).forEach(function (item) {
      var m = /^S:(\d+):(\d{4}-\d{2}-\d{2}):(\d):(\d+)$/.exec(item);
      if (m && Number(m[1]) === order && m[2] === day && Number(m[3]) <= SHEET_SETS) n++;
    });
    return n;
  }
  function recStartDate(rec) {
    if (!rec) return null;
    var start = null;
    if (rec.doneDates) Object.keys(rec.doneDates).forEach(function (k) { var d = rec.doneDates[k]; if (d && (!start || d < start)) start = d; });
    if (rec.sheets) Object.keys(rec.sheets).forEach(function (k) { var d = rec.sheets[k]; if (d && (!start || d < start)) start = d; });
    return start;
  }
  function paceFor(rec) {
    var start = recStartDate(rec);
    var day = 1;
    if (start) {
      day = Math.floor((new Date(sheetToday() + "T12:00:00") - new Date(start + "T12:00:00")) / 86400000) + 1;
      if (day < 1) day = 1;
      if (day > PACE_DAYS) day = PACE_DAYS;
    }
    if (GUEST_LOCK) day = 1; /* a guest's clock never survives the visit */
    return { start: start, day: day, week: Math.min(PACE_WEEKS, Math.floor((day - 1) / 7) + 1) };
  }
  function weekOpensText(pace, week) {
    var base = pace.start || sheetToday();
    var d = new Date(base + "T12:00:00");
    d.setDate(d.getDate() + (week - 1) * 7);
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  }
  function prevFinished(rec, order) {
    if (order <= 1) return true;
    return recStepCount(rec, order - 1) >= ACT_KEYS.length || recSheetsToday(rec, order - 1) >= PACE_SHEETS_TO_OPEN;
  }
  function letterState(rec, order, pace) {
    var steps = recStepCount(rec, order);
    if (steps >= ACT_KEYS.length) return { state: "mastered" };
    if (steps > 0) return { state: "open" };
    var wk = letterWeek(order);
    if (wk > pace.week) return { state: "coming", reason: "week", week: wk, opens: weekOpensText(pace, wk) };
    if (!prevFinished(rec, order)) return { state: "coming", reason: "prev", prev: letterByOrder(order - 1) };
    return { state: "open" };
  }
  function unitsDone(rec) {
    var n = 0;
    LETTERS.forEach(function (L) { if (recStepCount(rec, L.order) >= ACT_KEYS.length) n += L.finalGlyph ? 2 : 1; });
    return n;
  }
  /* The pace state, exposed for the Parent Mirror (and any other
     reader) — computed from the named child's own ledger record,
     or the active child's when no key is given. */
  window.BOLK_pace = function (childKey) {
    var rec = null;
    if (!childKey || (identity && childKey === identity.key)) rec = prof();
    else if (store.profiles[childKey]) rec = store.profiles[childKey];
    if (!rec && !identity) return null;
    if (!rec) rec = prof();
    var pace = paceFor(rec);
    var open = [], nextComing = null;
    LETTERS.forEach(function (L) {
      var st = letterState(rec, L.order, pace);
      if (st.state !== "coming") open.push(L.order);
      else if (!nextComing) nextComing = { order: L.order, name: L.name, reason: st.reason, week: st.week || null, opens: st.opens || null, after: st.prev ? st.prev.name : null };
    });
    return {
      childKey: childKey || (identity ? identity.key : null),
      startDate: pace.start, day: pace.day, daysTotal: PACE_DAYS,
      week: pace.week, weeksTotal: PACE_WEEKS,
      thisWeek: thisWeekNames(pace.week),
      unitsDone: unitsDone(rec), unitsTotal: UNITS.length,
      openOrders: open, nextComing: nextComing
    };
  };
  /* Tapping a Coming letter: the teacher's warm word about what
     we're finishing first — display text only, no clip, so it is
     true even before the line is ever recorded. */
  function lockedLine(L, st) {
    var first = identity && !GUEST_LOCK ? (identity.name || "").split(/\s+/)[0] : "";
    var hi = first ? ", " + first : "";
    if (st.reason === "week") {
      var prev = L.order > 1 ? letterByOrder(L.order - 1) : null;
      Menachem.say(teacher().name + " here" + hi + " — " + L.name + " is still resting. It opens the week of " + st.opens + ", when its turn comes." + (prev ? " While we wait, let's make " + prev.name + " strong and shiny!" : " Let's start at the very beginning, together."));
    } else {
      Menachem.say("We're finishing " + st.prev.name + " first" + hi + " — all five of its stars, or 14 of today's worksheets — and the moment it's done, " + L.name + " opens. One strong letter at a time; that's how the whole Aleph-Bet gets learned.");
    }
  }
  var paceEl = document.getElementById("paceStrip");
  function renderPace() {
    if (!paceEl) return;
    var rec = prof();
    var pace = paceFor(rec);
    var done = unitsDone(rec);
    var pct = Math.round((done / UNITS.length) * 100);
    var names = thisWeekNames(pace.week);
    var nextTxt = "";
    for (var i = 0; i < LETTERS.length; i++) {
      var st = letterState(rec, LETTERS[i].order, pace);
      if (st.state === "coming") {
        nextTxt = st.reason === "week"
          ? LETTERS[i].name + " opens the week of " + st.opens
          : LETTERS[i].name + " opens when " + st.prev.name + " is finished";
        break;
      }
    }
    paceEl.innerHTML =
      '<div class="pace-line"><span class="pace-when">🗓️ Week ' + pace.week + " of " + PACE_WEEKS + "</span>" +
      (names.length ? '<span class="pace-this">This week: ' + names.join(", ") + "</span>" : "") +
      '<span class="pace-day">Day ' + pace.day + " of " + PACE_DAYS + "</span></div>" +
      '<div class="pace-bar" role="img" aria-label="' + done + " of " + UNITS.length + ' letters and end-shapes finished"><div class="pace-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="pace-sub">' + done + " of " + UNITS.length + " letters &amp; end-shapes finished · the whole Aleph-Bet in 90 days" +
      (nextTxt ? " · Next: " + nextTxt : " · every letter is open — beautiful!") + "</div>";
    paceEl.style.display = "";
  }

  /* ---------- letter path ---------- */
  var pathEl = document.getElementById("letterPath");
  function renderPath() {
    renderPace();
    var rec = prof();
    var pace = paceFor(rec);
    pathEl.innerHTML = "";
    LETTERS.forEach(function (L) {
      var done = doneSet(L.order);
      var st = letterState(rec, L.order, pace);
      var btn = document.createElement("button");
      btn.type = "button";
      if (st.state === "coming") {
        /* A resting letter: a soft Coming card, never an error or
           a dead end — it says when its week comes (or what we're
           finishing first), and a tap earns the teacher's line. */
        btn.className = "tile coming";
        btn.setAttribute("aria-label", "Letter " + L.name + " — coming. " + (st.reason === "week" ? "Opens the week of " + st.opens + "." : "Opens when " + st.prev.name + " is finished."));
        btn.innerHTML = '<span class="glyph hebrew" lang="he">' + L.glyph + "</span>" +
          '<span class="tname">' + L.name + (L.finalGlyph ? ' <span class="final hebrew" lang="he">' + L.finalGlyph + "</span>" : "") + "</span>" +
          '<span class="coming-note">🔒 Coming<br>' + (st.reason === "week" ? "Opens the week of " + st.opens : "After " + st.prev.name + " is finished") + "</span>";
        btn.addEventListener("click", function () { lockedLine(L, st); });
        pathEl.appendChild(btn);
        return;
      }
      btn.className = "tile" + (done.size >= 5 ? " mastered" : "");
      btn.setAttribute("aria-label", "Letter " + L.name + ", " + done.size + " of 5 activities done");
      var dots = "";
      ACT_KEYS.forEach(function (k) { dots += done.has(k) ? "★" : "☆"; });
      btn.innerHTML = '<span class="glyph hebrew" lang="he">' + L.glyph + "</span>" +
        '<span class="tname">' + L.name + (L.finalGlyph ? ' <span class="final hebrew" lang="he">' + L.finalGlyph + "</span>" : "") + "</span>" +
        '<span class="dots" aria-hidden="true">' + dots + "</span>";
      btn.addEventListener("click", function () { openLesson(L.order); });
      pathEl.appendChild(btn);
    });
  }

  /* ---------- lesson ---------- */
  var lessonCard = document.getElementById("lessonCard");
  var currentOrder = null, currentTab = "meet", newBadges = [];
  /* Menachem's redo: a fresh attempt at an already-starred activity.
     The star stays earned in the ledger; only the panel re-opens as
     if unfinished, on the SAME tab the child chose to redo. */
  var redoOrder = null, redoTab = null;

  function letterByOrder(o) { return LETTERS[o - 1]; }
  function closeLesson() {
    currentOrder = null;
    lessonCard.style.display = "none";
    if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll();
  }
  function openLesson(order) {
    /* The pace gate lives here too — the same letterState() the
       grid draws from — so the prev/next arrows cannot walk into
       a resting letter either. One gate, one render path. */
    var rec = prof();
    var st = letterState(rec, order, paceFor(rec));
    if (st.state === "coming") { lockedLine(letterByOrder(order), st); return; }
    currentOrder = order;
    var done = doneSet(order);
    currentTab = ACT_KEYS.find(function (k) { return !done.has(k); }) || "meet";
    newBadges = [];
    lessonCard.style.display = "";
    renderLesson();
    /* The teacher reads the flow (Piece 2): opening a letter, he
       says its name — when the voice switch is on. The governor's
       gate decides; switch off, nothing sounds. */
    var L0 = letterByOrder(order);
    if (L0 && window.BOLK_AUDIO && window.BOLK_AUDIO.voiceAllowed()) {
      try { window.BOLK_AUDIO.playClip(CLIP_BASE + L0.clips.name); } catch (e) {}
    }
    lessonCard.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  document.getElementById("backToPath").addEventListener("click", function () {
    closeLesson();
    document.getElementById("pathSection").scrollIntoView({ behavior: "smooth" });
  });
  document.getElementById("prevLetter").addEventListener("click", function () { if (currentOrder > 1) openLesson(currentOrder - 1); });
  document.getElementById("nextLetter").addEventListener("click", function () { if (currentOrder < 22) openLesson(currentOrder + 1); });

  function finish(act) {
    newBadges = completeActivity(currentOrder, act);
    if (redoOrder === currentOrder && redoTab === act) { redoOrder = null; redoTab = null; }
    renderLesson();
  }
  function completeBtn(label, disabled) {
    return '<button type="button" class="btn accent completebtn" data-complete="1"' + (disabled ? " disabled" : "") + ">" + label + "</button>";
  }
  function doneBanner(label) {
    return '<p class="donebanner" role="status">⭐ ' + label + "</p>";
  }

  function renderLesson() {
    var L = letterByOrder(currentOrder);
    var done = doneSet(currentOrder);
    document.getElementById("lessonGlyph").textContent = L.glyph;
    document.getElementById("lessonGlyph").style.backgroundColor = L.color;
    document.getElementById("lessonMeta").textContent = "Letter " + L.order + " of 22";
    document.getElementById("lessonName").textContent = L.name;
    document.getElementById("lessonSound").textContent = L.sound;
    document.getElementById("lessonStars").textContent = ACT_KEYS.map(function (k) { return done.has(k) ? "★" : "☆"; }).join("");
    document.getElementById("prevLetter").disabled = currentOrder <= 1;
    document.getElementById("nextLetter").disabled = currentOrder >= 22;
    document.getElementById("prevLetter").textContent = currentOrder > 1 ? "← " + letterByOrder(currentOrder - 1).name : "←";
    document.getElementById("nextLetter").textContent = currentOrder < 22 ? letterByOrder(currentOrder + 1).name + " →" : "→";
    document.getElementById("masteredNote").textContent = done.size >= 5 ? "Letter mastered! ⭐⭐⭐⭐⭐" : "";
    var nb = document.getElementById("newBadge");
    if (newBadges.length) {
      nb.style.display = "";
      nb.textContent = "🎉 New badge" + (newBadges.length > 1 ? "s" : "") + " earned: " + newBadges.map(function (k) { return BADGES[k].icon + " " + BADGES[k].name; }).join(", ") + "!";
    } else nb.style.display = "none";

    var tabs = document.getElementById("lessonTabs");
    tabs.innerHTML = "";
    ACTIVITIES.forEach(function (a) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = currentTab === a.key ? "on" : "";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", currentTab === a.key ? "true" : "false");
      b.innerHTML = '<span class="ic" aria-hidden="true">' + a.icon + "</span>" + a.label + (done.has(a.key) ? " ⭐" : "");
      b.addEventListener("click", function () { currentTab = a.key; if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll(); if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll(); renderLesson(); });
      tabs.appendChild(b);
    });

    var panel = document.getElementById("lessonPanel");
    var tabDone = done.has(currentTab) && !(redoOrder === currentOrder && redoTab === currentTab);
    if (currentTab === "meet") panel.innerHTML = meetHTML(L, tabDone);
    else if (currentTab === "hear") { panel.innerHTML = hearHTML(L, tabDone); wireHear(L); }
    else if (currentTab === "trace") { panel.innerHTML = traceHTML(L, tabDone); wireTrace(L); }
    else if (currentTab === "color") { panel.innerHTML = colorHTML(L, tabDone); wireColor(L); }
    else if (currentTab === "game") { panel.innerHTML = gameHTML(L); wireGame(L, tabDone); }
    var cb = panel.querySelector("[data-complete]");
    if (cb) cb.addEventListener("click", function () { finish(currentTab); });
    if (currentTab === "meet") wireMeetTap(L, panel);
    maybeRenderSheets(L);
    Menachem.onLessonRender();
  }

  /* Meet tap-to-hear (Piece 2): no speaker buttons — tap the big
     letter to hear its name, tap the word card to hear the word,
     each in the recorded clips, each a play/stop toggle that glows
     while it sounds. */
  function wireMeetTap(L, panel) {
    var gh = panel.querySelector(".glyph-huge");
    if (gh) {
      gh.classList.add("taphear");
      gh.setAttribute("role", "button");
      gh.setAttribute("tabindex", "0");
      gh.setAttribute("aria-label", "Hear the letter " + L.name);
      gh.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(gh, CLIP_BASE + L.clips.name); });
      gh.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.BOLK_AUDIO.clipToggle(gh, CLIP_BASE + L.clips.name); } });
    }
    var wc = panel.querySelector(".wordcardbox");
    if (wc) {
      wc.classList.add("taphear");
      wc.setAttribute("role", "button");
      wc.setAttribute("tabindex", "0");
      wc.setAttribute("aria-label", "Hear the word " + L.wordTranslit);
      wc.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(wc, CLIP_BASE + L.clips.word); });
      wc.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.BOLK_AUDIO.clipToggle(wc, CLIP_BASE + L.clips.word); } });
    }
  }

  /* ----- Meet (the space's MeetPanel, word for word) ----- */
  function meetHTML(L, done) {
    var h = '<div class="panel"><div class="glyph-huge hebrew" lang="he" style="color:' + L.color + '">' + L.glyph + "</div>" +
      '<p style="font-size:1.5rem;font-weight:900">Meet ' + L.name + "!</p>" +
      '<p style="color:var(--dim);max-width:520px;margin:.3rem auto 0">' + L.name + " is letter number " + L.order + " in the Aleph-Bet. " + L.sound + ".</p>";
    if (L.finalGlyph) {
      h += '<p style="margin-top:.8rem;color:var(--dim)">At the end of a word, ' + L.name + ' changes its shape: <span class="hebrew" lang="he" style="font-size:2.4rem;color:var(--ink)">' + L.finalGlyph + '</span> <span style="font-size:.9rem">(this is called ' + L.name + " Sofit)</span></p>";
    }
    h += '<div class="wordcardbox"><p style="font-size:.88rem;font-weight:700;color:var(--dim)">A word that starts with ' + L.name + '</p>' +
      '<p class="word-he hebrew" lang="he" dir="rtl">' + L.word + "</p>" +
      '<p style="font-size:1.25rem;font-weight:800">' + L.wordTranslit + "</p>" +
      '<p style="color:var(--dim)">means “' + L.wordMeaning + '”</p></div>' +
      '<p style="margin-top:1rem;font-size:1.12rem;font-weight:700">🎵 ' + L.rhyme + "</p>";
    h += done ? doneBanner("You met " + L.name + "!") : completeBtn("We met " + L.name + "! ✓", false);
    return h + "</div>";
  }

  /* ----- Hear (recorded clips only; the row IS the tap-to-hear
     target — no speaker button on it. Tap a row to hear it, tap it
     again to stop; sweep across rows to hear a span in order.) --- */
  function hearRow(kind, label, sub, glyph, file) {
    return '<button type="button" class="hear-btn taphear" data-hear="' + kind + '" data-file="' + file + '">' +
      '<span><span class="lbl">' + label + '</span><span class="sub">' + sub + "</span></span>" +
      '<span class="hglyph hebrew" lang="he">' + glyph + '</span></button>';
  }
  function hearHTML(L, done) {
    var h = '<div class="panel"><p style="font-size:1.5rem;font-weight:900">Hear ' + L.name + ' 🔊</p>' +
      '<p style="color:var(--dim);max-width:520px;margin:.3rem auto 0">Tap the buttons and listen. Say each one out loud along with the voice!</p><div class="hear-list">' +
      hearRow("name", "The letter's name", L.name, L.glyph, L.clips.name) +
      hearRow("sound", "The letter's sound", L.clips.soundLabel + " — " + L.sound, L.clips.soundText, L.clips.sound) +
      /* The soft form gets its own speaker (Content lane's call,
         2026-12-21): the lesson text teaches "soft without its dot",
         so the soft sound is hearable right here, not only in words. */
      (L.clips.soft ? hearRow("soft", "Its soft sound", L.clips.softLabel + " — " + (L.sound.split(";")[1] || "").trim(), L.clips.softText, L.clips.soft) : "") +
      hearRow("word", L.wordTranslit + " — " + L.wordMeaning, "A word that starts with " + L.name, L.word, L.clips.word);
    if (L.final) {
      h += hearRow("finalName", L.final.name + " — the end-of-word shape", "Its name", L.final.glyph, L.final.nameClip) +
        hearRow("finalSound", L.final.name + "'s sound", L.final.soundLabel, L.final.soundText, L.final.soundClip);
    }
    h += '</div><p id="hearStatus" style="margin-top:.8rem;font-size:.92rem;color:var(--dim)" role="status">Listen to at least two sounds to earn the star.</p>';
    h += done ? doneBanner("You heard " + L.name + "!") : completeBtn("I listened! ✓", true);
    return h + "</div>";
  }
  function wireHear(L) {
    var heard = new Set();
    var panel = document.getElementById("lessonPanel");
    var status = document.getElementById("hearStatus");
    var cb = panel.querySelector("[data-complete]");
    var list = panel.querySelector(".hear-list");
    panel.querySelectorAll("[data-hear]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (window.BOLK_AUDIO.wasDrag(list)) return; /* that lift was a sweep, not a tap */
        /* Play/stop toggle (Serg's rule, 2026-12-21): the same tap
           that starts a sound stops it; the governor keeps one voice
           at a time and glows the playing row. */
        window.BOLK_AUDIO.clipToggle(btn, CLIP_BASE + btn.getAttribute("data-file"));
        btn.classList.add("played");
        heard.add(btn.getAttribute("data-hear"));
        status.textContent = "You listened to " + heard.size + " sound" + (heard.size > 1 ? "s" : "") + "!";
        if (cb && heard.size >= 2) cb.disabled = false;
      });
    });
    /* Drag-to-hear: sweep across rows and the swept rows play in
       order, as one chain under the governor. */
    if (list && window.BOLK_AUDIO.dragHear) {
      window.BOLK_AUDIO.dragHear(list, "[data-hear]", function (rows) {
        var urls = rows.map(function (r) { return CLIP_BASE + r.getAttribute("data-file"); });
        window.BOLK_AUDIO.playChain(null, urls);
        rows.forEach(function (r) {
          r.classList.add("played");
          heard.add(r.getAttribute("data-hear"));
        });
        status.textContent = "You listened to " + heard.size + " sound" + (heard.size > 1 ? "s" : "") + "!";
        if (cb && heard.size >= 2) cb.disabled = false;
      });
    }
  }

  /* ----- Trace (workbook standard — Piece 5: dotted guide, sticky
     ink, light-up, Reset [Letter] in the header, trophy snap) ----- */
  function traceHTML(L, done) {
    var h = '<div class="panel"><div class="trace-head"><p class="trace-title">Trace ' + L.name + ' ✏️</p>' +
      '<button type="button" class="btn ghost trace-reset" id="traceReset">↺ Reset ' + L.name + '</button></div>' +
      '<p style="color:var(--dim);max-width:520px;margin:.3rem auto 0">' + L.shapeTip + ' Trace right over the big letter with a finger or mouse.</p>' +
      '<div class="trace-wrap" id="traceWrap"><div class="trace-ghost hebrew" lang="he" aria-hidden="true">' + L.glyph + '</div>' +
      '<canvas id="traceCanvas" role="img" aria-label="Tracing area for the letter ' + L.name + '"></canvas></div>' +
      '<div class="trace-row"><p class="hint" id="traceHint" role="status">Keep tracing over the whole letter…</p></div>' +
      '<div class="snap-zone" id="snapZone"></div>';
    h += done ? doneBanner("You traced " + L.name + "!") : completeBtn("I traced it! ✓", true);
    return h + "</div>";
  }
  /* ----- THE ink engine (Route B port, Piece 5 — 2026-12-22) -----
     ONE tracer for the lesson Trace step AND every worksheet trace:
     both render paths run on this engine; there is no second tracer
     anywhere (the worksheet's old private copy of the ink code is
     deleted, and so is the lesson's). Workbook standard, per the
     frozen spec:
       - the guide is the ACTUAL letter (or word), full size — the
         glyph is rasterized at the ghost's own font, then its ink
         box is scaled to fill the canvas (80% of the stage), and
         the result is sampled into DOTS: the dotted letter IS the
         letter, big, in the letter's own place; the child traces
         ON it, never beside a smaller ghost. The solid pale ghost
         retires the moment the engine runs (it stays in the DOM
         only as the font source).
       - ink sticks ONLY on the dots: a stroke away from the letter
         lays nothing down and counts for nothing.
       - the letter LIGHTS UP only when the dots are covered —
         missed dots must be connected first. `need` is the coverage
         asked for; the lesson asks 0.98 (the last 2% is raster
         noise at the letter's thinnest edges), the worksheet sets
         ask their own escalating share (SHEET_TRACE).
     The old model — free ink anywhere, completion by raw stroke
     length — is deleted outright.
     opts: { wrap, canvas, ghost, glyph, width (CSS px — the
             tolerance basis: dot spacing and hit/paint reach,
             tuned per context; it no longer draws anything),
             inkWidth (CSS px — the DRAWN line: one thin pencil,
             4, at every level by owner ruling), color (the ink:
             one graphite at every level), need, litColor,
             onReady(ready), onProgress(frac, left) }
     Returns { reset, frac, isReady, canvas, guide }. */

  /* ----- The guide path (Trace Perfection Pass, 2026-12-22) -----
     traceTraversal(pts) takes a letter's dots in NORMALIZED
     coordinates (0..1 across the canvas, so the same letter at any
     size walks the same path) and returns the order a guide light
     should visit them: { order: [point indices], seg: [segment
     number per path step], unit: the set's own dot spacing }.
     Rules:
       - a segment starts at the topmost remaining dot (Hebrew
         letters begin at the top); ties within half a spacing
         break right-to-left.
       - the walk then steps to the nearest remaining dot,
         preferring steps that keep the recent direction (a step
         that continues straight costs less than its raw length;
         a step that doubles back costs more), and only looking
         at candidates near the nearest one — so the light flows
         along a stroke instead of zig-zagging across it.
       - when the nearest remaining dot is far — more than twice
         the set's own spacing — that is a genuine break between
         strokes: a new segment begins, again at the topmost
         remaining dot.
     This path is a TEACHING GUIDE — simply how the light leads a
     child's finger around the letter. It is not, and no copy may
     call it, a letter's correct or traditional stroke order. */
  function traceTraversal(pts) {
    var n = pts.length;
    if (!n) return { order: [], seg: [], unit: 0 };
    /* The set's own spacing: the median nearest-neighbour distance. */
    var nns = [], i, j;
    for (i = 0; i < n; i++) {
      var best = Infinity;
      for (j = 0; j < n; j++) {
        if (j === i) continue;
        var dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y, dd = dx * dx + dy * dy;
        if (dd < best) best = dd;
      }
      if (isFinite(best)) nns.push(Math.sqrt(best));
    }
    nns.sort(function (a, b) { return a - b; });
    var unit = nns.length ? nns[Math.floor(nns.length / 2)] : 0.05;
    if (!(unit > 0)) unit = 0.05;
    var breakDist = unit * 2.0;
    var remaining = [];
    for (i = 0; i < n; i++) remaining.push(i);
    function topmost() {
      var minY = Infinity, k, pick = -1;
      for (k = 0; k < remaining.length; k++) if (pts[remaining[k]].y < minY) minY = pts[remaining[k]].y;
      for (k = 0; k < remaining.length; k++) {
        var idx = remaining[k];
        if (pts[idx].y <= minY + unit * 0.5 && (pick < 0 || pts[idx].x > pts[pick].x)) pick = idx;
      }
      return pick;
    }
    var order = [], seg = [], segNo = 0;
    while (remaining.length) {
      var cur = topmost();
      var dirx = 0, diry = 0, haveDir = false;
      while (true) {
        order.push(cur); seg.push(segNo);
        remaining.splice(remaining.indexOf(cur), 1);
        if (!remaining.length) break;
        /* Nearest remaining dot, by raw distance. */
        var bi = -1, bd = Infinity, k2, c, ex, ey, ed;
        for (k2 = 0; k2 < remaining.length; k2++) {
          c = remaining[k2];
          ex = pts[c].x - pts[cur].x; ey = pts[c].y - pts[cur].y;
          ed = Math.sqrt(ex * ex + ey * ey);
          if (ed < bd) { bd = ed; bi = c; }
        }
        if (bd > breakDist) { segNo++; break; }
        /* Among the near candidates, the one that best continues
           the walk's direction wins; ties break topmost, then
           rightmost — the same rule that starts a segment. */
        var reach = Math.max(bd * 1.6, bd + unit * 0.75);
        var pickC = bi, pickScore = Infinity;
        for (k2 = 0; k2 < remaining.length; k2++) {
          c = remaining[k2];
          ex = pts[c].x - pts[cur].x; ey = pts[c].y - pts[cur].y;
          ed = Math.sqrt(ex * ex + ey * ey);
          if (ed > reach) continue;
          var score = ed;
          if (haveDir && ed > 0) score = ed * (1 - 0.3 * ((ex * dirx + ey * diry) / ed));
          if (score < pickScore - 1e-9 ||
            (Math.abs(score - pickScore) <= 1e-9 &&
              (pts[c].y < pts[pickC].y - 1e-9 ||
                (Math.abs(pts[c].y - pts[pickC].y) <= 1e-9 && pts[c].x > pts[pickC].x)))) {
            pickScore = score; pickC = c;
          }
        }
        var nx = pts[pickC].x - pts[cur].x, ny = pts[pickC].y - pts[cur].y;
        var nl = Math.sqrt(nx * nx + ny * ny);
        if (nl > 0) { dirx = nx / nl; diry = ny / nl; haveDir = true; }
        cur = pickC;
      }
    }
    return { order: order, seg: seg, unit: unit };
  }

  function makeTracer(o) {
    var canvas = o.canvas, wrap = o.wrap, ghost = o.ghost;
    var ctx = canvas.getContext("2d");
    var guide = document.createElement("canvas");
    guide.className = "trace-guide";
    guide.setAttribute("aria-hidden", "true");
    canvas.parentNode.insertBefore(guide, canvas);
    var gtx = guide.getContext("2d");
    var drawing = false, last = null, ready = false;
    var dots = [], paint = null, PW = 0, CELL = 4;
    var spacing = 14, hitR = 16, paintR = 16, W = 0, dpr = 1;
    /* The grid step the dots were actually sampled on: starts at
       `spacing` and is refined by build() whenever a letter would
       otherwise come out with too few dots (the dot floor). */
    var dotStep = 14;
    /* The drawn ink (owner ruling, 2026-12-22): ONE thin pencil at
       every level — 4 CSS px of graphite, lesson and worksheets
       alike, never a marker. The sets escalate by coverage
       threshold (o.need) and choices, never by ink width. */
    var inkW = o.inkWidth || 4;
    /* Guide-path state (Perfection Pass): `path` is the traversal
       over the current dots (indices into dots, in visit order);
       each dot carries ord/seg/segStart from it. The bead, the
       start marker, the chevrons and the fingertip sparkles all
       render on the guide canvas in drawDots' own pass — no DOM
       overlays, so nothing can drift from the canvas on resize. */
    var path = [], sparkles = [], rafId = 0, guideDirty = false;
    /* Measured display ratio + coverage memory (defect fixes,
       2026-12-22): `k` is device px per CSS px MEASURED off the
       ink canvas's own displayed size (build() measures it,
       point() re-measures it per event) — geometry never assumes
       it equals window.devicePixelRatio. `hitPts` remembers the
       covered dots in normalized coordinates, so a rebuild
       restores coverage by identity. `buildPending` defers a
       rebuild that arrives mid-drag until the pointer lifts. */
    var k = 1, hitPts = [], buildPending = false;
    var motionOK = !(typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    function dotsLeft() { var n = 0; for (var i = 0; i < dots.length; i++) if (!dots[i].hit) n++; return n; }
    function frac() { return dots.length ? (dots.length - dotsLeft()) / dots.length : 0; }
    function computePath() {
      path = [];
      if (!dots.length || !W) return;
      var pts = [];
      for (var i = 0; i < dots.length; i++) pts.push({ x: dots[i].x / W, y: dots[i].y / W });
      var trav = traceTraversal(pts);
      path = trav.order;
      for (var k = 0; k < path.length; k++) {
        var d = dots[path[k]];
        d.ord = k;
        d.seg = trav.seg[k];
        d.segStart = k === 0 || trav.seg[k] !== trav.seg[k - 1];
      }
    }
    /* The path position of the next dot the light is leading to
       (round-5 fix, 2026-12-22). The strict rule — the first
       uncovered dot in traversal order — parked the light for
       whole strokes on the real letters: the traversal is a
       nearest-neighbour walk that serpentines across a stroke's
       width and hops between segments, so a faithful stroke
       (which follows the arm, not the walk's exact dot order)
       can pass a hair wide of one early dot, and that one missed
       dot held the bead while the child covered a third of the
       letter — coverage climbing, light apparently dead. The
       light now leads from the child's own work:
         - nothing (or almost nothing) covered: the walk's first
           uncovered dot, as before — the start ritual is intact
           and a stray tap or two never relocates the light;
         - otherwise the light stands at the first uncovered dot
           at or after the covered frontier of the segment the
           child has done the most work in (their active
           segment), flowing into later segments as those fill;
         - when everything from there on is covered, it comes
           back to the earliest uncovered dot, so in the endgame
           the light points at every remaining hole in turn.
       The bead is guidance only: a missed dot is NEVER marked
       covered by this — it still counts in frac() and in the
       completion threshold exactly as traced. */
    function beadPos() {
      var first = -1, i, d;
      for (i = 0; i < path.length; i++) if (!dots[path[i]].hit) { first = i; break; }
      if (first < 0) return -1;
      var coveredTotal = 0, segCovered = {}, segFrontier = {};
      for (i = 0; i < path.length; i++) {
        d = dots[path[i]];
        if (!d.hit) continue;
        coveredTotal++;
        segCovered[d.seg] = (segCovered[d.seg] || 0) + 1;
        segFrontier[d.seg] = i;
      }
      if (coveredTotal < 3) return first;
      var activeSeg = null, best = -1;
      for (var sg in segCovered) if (segCovered[sg] > best) { best = segCovered[sg]; activeSeg = +sg; }
      for (i = segFrontier[activeSeg]; i < path.length; i++) if (!dots[path[i]].hit) return i;
      return first;
    }
    function spawnSparkles(x, y, n) {
      var now = performance.now();
      for (var i = 0; i < n && sparkles.length < 60; i++) {
        var a = Math.random() * 6.2832;
        var v = spacing * (0.0012 + Math.random() * 0.0028);
        sparkles.push({
          x: x, y: y,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v - spacing * 0.0009,
          born: now + Math.random() * 70,
          r: spacing * (0.09 + Math.random() * 0.09),
          gold: i % 2 === 0
        });
      }
    }
    function drawMarks(now) {
      if (!path.length) return;
      var bp = beadPos();
      if (bp < 0) return;
      var ph = motionOK ? Math.sin(now / 360) : 0;
      /* Per-segment coverage, for the chevron fade. */
      var total = {}, hit = {}, i, d;
      for (i = 0; i < path.length; i++) {
        d = dots[path[i]];
        total[d.seg] = (total[d.seg] || 0) + 1;
        if (d.hit) hit[d.seg] = (hit[d.seg] || 0) + 1;
      }
      /* Direction chevrons — small and quiet (the classy-and-small
         law), one every sixth dot along the path, pointing the way
         the light travels; a finished segment's arrows rest. */
      gtx.lineCap = "round"; gtx.lineJoin = "round";
      for (i = 2; i < path.length; i += 6) {
        if (i === bp) continue;
        d = dots[path[i]];
        var ang = null, nb;
        if (i + 1 < path.length && dots[path[i + 1]].seg === d.seg) {
          nb = dots[path[i + 1]]; ang = Math.atan2(nb.y - d.y, nb.x - d.x);
        } else if (i > 0 && dots[path[i - 1]].seg === d.seg) {
          nb = dots[path[i - 1]]; ang = Math.atan2(d.y - nb.y, d.x - nb.x);
        }
        if (ang === null) continue;
        var s = spacing * 0.36, back = 2.6;
        gtx.strokeStyle = hit[d.seg] === total[d.seg] ? "rgba(107,79,38,.13)" : "rgba(107,79,38,.42)";
        gtx.lineWidth = Math.max(1.1 * k, spacing * 0.085);
        gtx.beginPath();
        gtx.moveTo(d.x + Math.cos(ang + back) * s, d.y + Math.sin(ang + back) * s);
        gtx.lineTo(d.x + Math.cos(ang) * s * 0.6, d.y + Math.sin(ang) * s * 0.6);
        gtx.lineTo(d.x + Math.cos(ang - back) * s, d.y + Math.sin(ang - back) * s);
        gtx.stroke();
      }
      /* The light itself. On the first dot of the stretch being
         led it wears the start marker — a gold ring with a green
         heart; everywhere else it is a soft green bead with a
         cream glint. Both breathe gently; under reduced motion
         both sit still. */
      var bd = dots[path[bp]], pulse = 1 + 0.13 * ph;
      if (bd.segStart) {
        gtx.beginPath();
        gtx.strokeStyle = "#b8860b";
        gtx.lineWidth = Math.max(1.4 * k, spacing * 0.11);
        gtx.arc(bd.x, bd.y, spacing * 0.52 * pulse, 0, 6.2832);
        gtx.stroke();
        gtx.beginPath();
        gtx.fillStyle = "#2e9e5b";
        gtx.arc(bd.x, bd.y, spacing * 0.30, 0, 6.2832);
        gtx.fill();
        gtx.beginPath();
        gtx.fillStyle = "#f7ecd2";
        gtx.arc(bd.x, bd.y, spacing * 0.12, 0, 6.2832);
        gtx.fill();
      } else {
        gtx.beginPath();
        gtx.fillStyle = "rgba(46,158,91,.28)";
        gtx.arc(bd.x, bd.y, spacing * 0.58 * pulse, 0, 6.2832);
        gtx.fill();
        gtx.beginPath();
        gtx.shadowColor = "rgba(46,158,91,.8)"; gtx.shadowBlur = 10 * k;
        gtx.fillStyle = "#2e9e5b";
        gtx.arc(bd.x, bd.y, spacing * 0.30 * pulse, 0, 6.2832);
        gtx.fill();
        gtx.shadowBlur = 0;
        gtx.beginPath();
        gtx.fillStyle = "#f7ecd2";
        gtx.arc(bd.x - spacing * 0.09, bd.y - spacing * 0.09, spacing * 0.10, 0, 6.2832);
        gtx.fill();
      }
    }
    function drawSparkles(now) {
      for (var i = 0; i < sparkles.length; i++) {
        var sp = sparkles[i], age = now - sp.born;
        if (age < 0 || age > 420) continue;
        var x = sp.x + sp.vx * age, y = sp.y + sp.vy * age;
        var r = sp.r * (0.55 + 0.45 * Math.sin(3.1416 * age / 420));
        var fade = (0.9 * (1 - age / 420)).toFixed(3);
        gtx.beginPath();
        gtx.fillStyle = sp.gold ? "rgba(184,134,11," + fade + ")" : "rgba(233,199,103," + fade + ")";
        gtx.moveTo(x, y - r);
        gtx.quadraticCurveTo(x, y, x + r, y);
        gtx.quadraticCurveTo(x, y, x, y + r);
        gtx.quadraticCurveTo(x, y, x - r, y);
        gtx.quadraticCurveTo(x, y, x, y - r);
        gtx.fill();
      }
    }
    function drawDots(now) {
      if (!gtx || !W) return;
      now = now || 0;
      gtx.clearRect(0, 0, guide.width, guide.height);
      var dotR = Math.min(spacing, dotStep);
      for (var i = 0; i < dots.length; i++) {
        var d = dots[i];
        /* Covered or not, a dot draws at THIS radius in THIS
           fill (pencil fix, 2026-12-22): hit dots are never
           redrawn bigger or darker — the thin pencil line on
           the ink canvas is the only trace mark, and the only
           time dots grow is the completion light-up below. */
        gtx.beginPath();
        if (ready) {
          gtx.shadowColor = o.litColor; gtx.shadowBlur = 9 * k;
          gtx.fillStyle = o.litColor;
          gtx.arc(d.x, d.y, dotR * 0.36, 0, 6.2832);
        } else {
          gtx.shadowBlur = 0;
          gtx.fillStyle = "rgba(176,141,87,.75)";
          gtx.arc(d.x, d.y, dotR * 0.30, 0, 6.2832);
        }
        gtx.fill();
      }
      gtx.shadowBlur = 0;
      /* The guide layer (bead, chevrons, sparkles) is decoration
         riding on the dotted letter: if it ever throws, the dots
         above still stand and the tracer keeps working. */
      if (!ready) { try { drawMarks(now); } catch (e) { } }
      try { drawSparkles(now); } catch (e) { sparkles = []; }
    }
    /* One quiet animation loop per tracer, alive only while it
       has something to do: the bead's breathing (motion permitting)
       or sparkles still fading. It stops itself when the canvas
       leaves the page or the tab hides; the next touch restarts
       it through refreshGuide. */
    function tick(now) {
      rafId = 0;
      if (!document.contains(canvas) || document.hidden) return;
      for (var i = sparkles.length - 1; i >= 0; i--) {
        if (now - sparkles[i].born > 420) sparkles.splice(i, 1);
      }
      drawDots(now);
      if (sparkles.length || (motionOK && !ready && dots.length)) rafId = requestAnimationFrame(tick);
    }
    function ensureAnim() {
      if (!rafId && typeof requestAnimationFrame !== "undefined" && (motionOK || sparkles.length)) {
        rafId = requestAnimationFrame(tick);
      }
    }
    function refreshGuide() {
      drawDots(typeof performance !== "undefined" ? performance.now() : 0);
      ensureAnim();
    }
    function setReady(r) {
      if (r === ready) return;
      ready = r;
      wrap.classList.toggle("trace-lit", r);
      drawDots();
      if (o.onReady) o.onReady(r);
    }
    function build() {
      if (!ctx) return;
      /* A rebuild resizes the canvases and re-derives the dots;
         doing one mid-drag would move the letter under the
         child's finger. A rebuild that arrives during a drag
         (a resize, the webfont landing) waits for the lift. */
      if (drawing) { buildPending = true; return; }
      var rect = wrap.getBoundingClientRect();
      if (!rect.width) return;
      dpr = window.devicePixelRatio || 1;
      var NW = Math.max(2, Math.round(rect.width * dpr));
      /* A resize keeps the child's ink: lift it, rescale it onto the
         new canvas; which dots it covers is restored from
         hitPts, by identity (see the restore below). */
      var old = null;
      if (canvas.width > 0 && canvas.height > 0) {
        old = document.createElement("canvas");
        old.width = canvas.width; old.height = canvas.height;
        old.getContext("2d").drawImage(canvas, 0, 0);
      }
      W = NW;
      canvas.width = W; canvas.height = W;
      guide.width = W; guide.height = W;
      /* THE MEASURED RATIO (defect fix, 2026-12-22): device px
         per CSS px, measured off the ink canvas's OWN displayed
         size — never assumed to be window.devicePixelRatio. The
         old code converted everything (pointer positions, stamp
         radius, tolerances) with dpr and measured only the wrap.
         Wherever the canvas is actually displayed at a different
         size than that assumption — a stylesheet, a zoom, an
         emulator — every stamp is magnified on screen by the
         ratio error (the "thick line"), and every stamp lands
         displaced from the dot under the child's finger by an
         offset that grows across the canvas, so the dot the
         guide light sits on is never the dot being stamped (the
         light "never advances"). Measuring the canvas itself
         makes the pencil exactly inkWidth CSS px wide on screen
         and puts the ink exactly under the finger, at any
         density, under any display scaling. */
      var crect = canvas.getBoundingClientRect();
      k = crect.width > 0 ? W / crect.width : dpr;
      spacing = Math.max(9 * k, Math.min(20 * k, o.width * k * 0.9));
      hitR = o.width * k * 0.5 + spacing * 0.62;
      paintR = o.width * k * 0.5 + spacing * 0.8;
      /* Rasterize the glyph at the ghost's own computed font, then
         center the mask by the glyph's own ink box — so the dots sit
         exactly where the letter sits.
         SCALE LAW (defect fix, 2026-12-22): the canvas is sized in
         DEVICE pixels (W = CSS width × dpr) but the ghost's computed
         font-size is in CSS pixels, so the raster font must be
         multiplied by the same factor (W / rect.width). Drawing at
         the raw CSS size shrank the glyph as the display density
         rose while the sampling grid grew with dpr — at dpr 3 the
         grid found THREE dots for Aleph on the live site (2–5 in
         harness reproduction at dpr 2–3, vs 23 at dpr 1). With the
         factor applied, a letter rasterizes at the same relative
         size at every density. */
      var cs = window.getComputedStyle(ghost);
      var pxPerCss = rect.width ? W / rect.width : dpr;
      var fsDev = (parseFloat(cs.fontSize) || 0) * pxPerCss;
      function raster(fontStr) {
        var c = document.createElement("canvas"); c.width = W; c.height = W;
        var x2 = c.getContext("2d");
        x2.font = fontStr;
        x2.textAlign = "center"; x2.textBaseline = "middle";
        x2.fillStyle = "#000";
        x2.fillText(o.glyph, W / 2, W / 2);
        var data = x2.getImageData(0, 0, W, W).data;
        var aX = W, aY = W, bX = -1, bY = -1, xx, yy;
        for (yy = 0; yy < W; yy += 2) for (xx = 0; xx < W; xx += 2) {
          if (data[(yy * W + xx) * 4 + 3] > 110) {
            if (xx < aX) aX = xx; if (xx > bX) bX = xx;
            if (yy < aY) aY = yy; if (yy > bY) bY = yy;
          }
        }
        return { canvas: c, minX: aX, minY: aY, maxX: bX, maxY: bY };
      }
      var fontStr = fsDev > 0
        ? (cs.fontWeight || "400") + " " + fsDev + "px " + cs.fontFamily
        : "400 " + Math.round(W * 0.52) + "px serif";
      var rz = raster(fontStr);
      /* If the glyph came out empty or implausibly small for its em
         — a rejected font string leaves the canvas sitting on its
         tiny default font — rasterize once more with a plain serif
         at the intended size rather than tracing a sliver. */
      if (rz.maxX < 0 || (fsDev > 0 && rz.maxX - rz.minX < fsDev * 0.08 && rz.maxY - rz.minY < fsDev * 0.10)) {
        rz = raster("400 " + Math.round(fsDev > 0 ? fsDev : W * 0.52) + "px serif");
      }
      var minX = rz.minX, minY = rz.minY, maxX = rz.maxX, maxY = rz.maxY;
      var mask = document.createElement("canvas"); mask.width = W; mask.height = W;
      var kx = mask.getContext("2d");
      if (maxX >= 0) {
        /* SIZE FROM THE CANVAS (defect fix, 2026-12-22): the mask
           used to be a pure translation of the raster — the letter
           kept the ghost's own fixed font size (12.5rem, whatever
           the canvas), so on the real stage the dotted letter
           filled barely a third of its canvas. The workbook
           letter is BIG, sized FROM the canvas: the glyph's own
           ink box is scaled so its larger dimension fills 80% of
           the canvas (the canvas is square, so of its smaller
           dimension too) and centred. The two sizings compose:
           the raster above is made at the density-correct size
           for this display (the SCALE LAW), and this step decides
           how much of the stage the letter takes. Dot density
           (spacing, and the floor below as a safety net) is
           unchanged — a bigger letter simply earns more dots. */
        var bw = Math.max(1, maxX - minX + 1), bh = Math.max(1, maxY - minY + 1);
        var fScale = (W * 0.80) / Math.max(bw, bh);
        var dw2 = bw * fScale, dh2 = bh * fScale;
        kx.drawImage(rz.canvas, minX, minY, bw, bh, (W - dw2) / 2, (W - dh2) / 2, dw2, dh2);
      }
      var kd = kx.getImageData(0, 0, W, W).data;
      function opaque(px, py) {
        if (px < 0 || py < 0 || px >= W || py >= W) return false;
        return kd[(py * W + px) * 4 + 3] > 110;
      }
      /* Sample the mask into dots, starting on the `spacing` grid.
         DOT FLOOR (same fix): a traceable letter needs dozens of
         dots. If a letter ever samples below the floor, refine the
         step and sample again — no letter may silently shrink to a
         handful of dots again, whatever changes around it. */
      function sampleDots(step) {
        var out = [], gx, gy, half = Math.round(step / 2);
        for (gy = step / 2; gy < W; gy += step) for (gx = step / 2; gx < W; gx += step) {
          var cx = Math.round(gx), cy = Math.round(gy), ok = 0;
          if (!opaque(cx, cy)) continue;
          if (opaque(cx + half, cy)) ok++;
          if (opaque(cx - half, cy)) ok++;
          if (opaque(cx, cy + half)) ok++;
          if (opaque(cx, cy - half)) ok++;
          if (ok >= 1) out.push({ x: cx, y: cy, hit: false });
        }
        return out;
      }
      dotStep = spacing;
      dots = sampleDots(dotStep);
      var refine = 0;
      while (dots.length < 60 && dotStep > spacing / 6 && refine < 5) {
        dotStep = dotStep / 1.6; refine++;
        dots = sampleDots(dotStep);
      }
      /* Ink may stick only within reach of a dot — nowhere else. */
      PW = Math.ceil(W / CELL);
      paint = new Uint8Array(PW * PW);
      var cellR = Math.ceil(paintR / CELL);
      dots.forEach(function (d) {
        var ccx = Math.floor(d.x / CELL), ccy = Math.floor(d.y / CELL);
        for (var yy = ccy - cellR; yy <= ccy + cellR; yy++) for (var xx = ccx - cellR; xx <= ccx + cellR; xx++) {
          if (xx < 0 || yy < 0 || xx >= PW || yy >= PW) continue;
          var ddx = xx * CELL + CELL / 2 - d.x, ddy = yy * CELL + CELL / 2 - d.y;
          if (ddx * ddx + ddy * ddy <= paintR * paintR) paint[yy * PW + xx] = 1;
        }
      });
      if (old) ctx.drawImage(old, 0, 0, W, W);
      /* Coverage survives a rebuild by IDENTITY, not by reading
         the ink back (defect fix, 2026-12-22): hitPts remembers
         the covered dots in normalized coordinates, and a
         rebuilt dot is covered iff a remembered dot stood where
         it stands — within most of a dot spacing, since a
         rebuilt raster may sit a hair differently (above all
         when the webfont lands and the letter is redrawn by a
         different hand). The old read-back is DELETED: "any ink
         pixel within hitR of the dot" marked dots the child
         never traced, so every rebuild silently inflated
         coverage and jumped the guide light forward over
         un-traced dots — the bead's memory was rewritten by
         resizes and font loads. hitPts is then re-seeded from
         the dots as they now stand, so the memory always
         describes the current raster. */
      if (hitPts.length) {
        var tol = spacing * 0.85, tol2 = tol * tol;
        dots.forEach(function (d) {
          if (d.hit) return;
          for (var hi = 0; hi < hitPts.length; hi++) {
            var hx = hitPts[hi].x * W - d.x, hy = hitPts[hi].y * W - d.y;
            if (hx * hx + hy * hy <= tol2) { d.hit = true; break; }
          }
        });
      }
      hitPts = [];
      dots.forEach(function (d) { if (d.hit) hitPts.push({ x: d.x / W, y: d.y / W }); });
      /* The guide path is computed from NORMALIZED coordinates,
         after coverage has been restored onto the rebuilt dots
         from hitPts — so a resize keeps the same ink, the same
         coverage, and the same walk around the letter. */
      /* The guide path is decoration on the dots: if it ever
         fails, the dotted letter still stands (drawMarks simply
         finds no path and draws nothing). */
      try { computePath(); } catch (e) { path = []; }
      ghost.classList.add("dotted");
      drawDots();
      setReady(frac() >= o.need);
      ensureAnim();
      if (o.onProgress) o.onProgress(frac(), dotsLeft());
    }
    function paintable(px, py) {
      var cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
      if (!paint || cx < 0 || cy < 0 || cx >= PW || cy >= PW) return false;
      return paint[cy * PW + cx] === 1;
    }
    function stamp(px, py) {
      /* One filled dot of pencil per stamp, chained by the
         pointermove handler at one-radius steps — a single thin
         line, no stroke pass and no highlight pass on top of it.
         The step IS the look (pencil fix, 2026-12-22): chained at
         quarter-width steps, each point of the line was stamped
         four-plus times and the translucent graphite stacked
         source-over into an opaque near-black band — a marker
         stroke wearing a pencil's width. At one-radius steps the
         circles still overlap into an unbroken line, but a point
         is stamped about twice, so the gray stays a gray. The radius is
         inkW/2 in MEASURED device px (k per CSS px), so the line
         measures exactly inkW CSS px on screen at any density
         and under any display scaling. Every newly covered dot
         is remembered in hitPts, in normalized coordinates, so
         coverage survives rebuilds by identity. */
      ctx.fillStyle = o.color;
      ctx.beginPath(); ctx.arc(px, py, inkW * k / 2, 0, 6.2832); ctx.fill();
      var fresh = 0;
      for (var i = 0; i < dots.length; i++) {
        var d = dots[i];
        if (d.hit) continue;
        var dx = d.x - px, dy = d.y - py;
        if (dx * dx + dy * dy <= hitR * hitR) {
          d.hit = true; fresh++;
          if (W) hitPts.push({ x: d.x / W, y: d.y / W });
        }
      }
      /* Sparkles celebrate only NEW dots, and only ever decorate —
         they never touch the coverage math. The guide redraw is
         left to the pointer handler, once per event, so a fast
         stroke doesn't repaint the guide for every stamp. */
      if (fresh > 0) {
        if (motionOK) spawnSparkles(px, py, Math.min(2 + fresh, 5));
        guideDirty = true;
      }
    }
    function point(e) {
      /* Pointer → canvas device px by the MEASURED ratio (the
         canvas's own backing size over its own displayed size),
         re-measured on every event: the stamp lands exactly
         under the finger even if the display scaling changed
         since build(). */
      var rect = canvas.getBoundingClientRect();
      if (rect.width > 0) k = canvas.width / rect.width;
      return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
    }
    canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      drawing = true; last = point(e);
      if (paintable(last.x, last.y)) { stamp(last.x, last.y); if (frac() >= o.need) setReady(true); }
      if (guideDirty) { guideDirty = false; refreshGuide(); } else ensureAnim();
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drawing || !last) return;
      var p = point(e);
      var dx = p.x - last.x, dy = p.y - last.y;
      var dist = Math.hypot(dx, dy);
      var steps = Math.max(1, Math.ceil(dist / Math.max(2, inkW * k / 2)));
      for (var i = 1; i <= steps; i++) {
        var px = last.x + dx * i / steps, py = last.y + dy * i / steps;
        if (paintable(px, py)) stamp(px, py);
      }
      last = p;
      if (frac() >= o.need) setReady(true);
      if (guideDirty) { guideDirty = false; refreshGuide(); }
    });
    function end() {
      if (drawing && o.onProgress) o.onProgress(frac(), dotsLeft());
      drawing = false; last = null;
      /* A rebuild deferred during the drag runs now, with the
         pointer up: coverage rides through it on hitPts. */
      if (buildPending) { buildPending = false; build(); }
    }
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(function () { build(); }) : null;
    if (ro) ro.observe(wrap);
    build();
    /* If the page's fonts were still loading when the first build
       rasterized the glyph, rebuild once they land — build() lifts
       and rescales the child's ink, so the redo is invisible in
       use. (A build that ran at zero width stays deferred to the
       ResizeObserver above, which fires when the wrap gains size.) */
    if (typeof document !== "undefined" && document.fonts && document.fonts.ready && document.fonts.status !== "loaded") {
      document.fonts.ready.then(function () { build(); });
    }
    return {
      canvas: canvas,
      guide: guide,
      frac: frac,
      isReady: function () { return ready; },
      reset: function () {
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
        dots.forEach(function (d) { d.hit = false; });
        hitPts = [];
        /* The guide resets with the ink: no sparkles left hanging,
           and the light walks back to the start marker (drawDots
           finds it through beadPos, now the path's first dot). */
        sparkles = [];
        guideDirty = false;
        setReady(false);
        drawDots();
        ensureAnim();
        if (o.onProgress) o.onProgress(0, dots.length);
      }
    };
  }
  function wireTrace(L) {
    var wrap = document.getElementById("traceWrap");
    var canvas = document.getElementById("traceCanvas");
    var hint = document.getElementById("traceHint");
    var panel = document.getElementById("lessonPanel");
    var cb = panel.querySelector("[data-complete]");
    var tracer = null;
    /* The lesson trace: tolerance basis 16 (dot spacing and hit
       reach, as tuned in Piece 5). The INK is the owner's thin
       pencil — 4 CSS px graphite, here and in every worksheet
       (ruling, 2026-12-22): never a marker again. The light-up in
       the letter's own color (litColor) is separate and stays. */
    tracer = makeTracer({
      wrap: wrap, canvas: canvas, ghost: wrap.querySelector(".trace-ghost"),
      glyph: L.glyph, width: 16, inkWidth: 4, color: "rgba(122,117,111,0.75)", need: 0.98, litColor: L.color,
      onReady: function (r) {
        if (r) {
          hint.textContent = "Beautiful tracing! 🌟 " + L.name + " lit up!";
          if (cb) cb.disabled = false;
          if (tracer) takeSnap(L, tracer);
        } else if (cb && !doneSet(L.order).has("trace")) cb.disabled = true;
      },
      onProgress: function (f, left) {
        if (f > 0.45 && f < 0.98) {
          hint.textContent = "So close! " + left + (left === 1 ? " dot is" : " dots are") +
            " still waiting — connect them all and " + L.name + " lights up.";
        }
      }
    });
    /* Reset [Letter] lives in the panel's header box (the frozen
       spec) — it clears the ink and the dots, nothing else: the
       star stays earned and the trophy picture keeps its own
       separate Reset. The old "Start over" button under the canvas
       is deleted; this is the one reset. */
    document.getElementById("traceReset").addEventListener("click", function () {
      tracer.reset();
      hint.textContent = "Keep tracing over the whole letter…";
      if (cb && !doneSet(L.order).has("trace")) cb.disabled = true;
    });
    renderSnap(L);
  }

  /* ----- Trophy snaps (Piece 5) -----
     When a lesson trace lights up, the finished work is
     photographed into a frame: the lit dotted letter under the
     child's own ink, a gold badge in the corner, the letter's name
     and today's date in the band. Two homes, one truth:
       - the LEDGER gets the key  T:<order>:<YYYY-MM-DD>  through
         the same classroomPush discipline as L: and S: — the
         Parent Mirror and the certificates piece read the key
         (the ledger holds keys, never pictures);
       - the IMAGE stays on this device in the profile record
         (p.snaps[key], a JPEG data URL) — the saved-picture store
         the certificates piece turns into letter certificates.
     "Reset picture" clears ONLY the image: the trace, the star
     and the day's trophy key all stay. Guests keep their snap for
     the session only, like everything else in their classroom. */
  function snapKey(order) { return "T:" + order + ":" + new Date().toISOString().slice(0, 10); }
  function snapPretty(dateStr) {
    return new Date(dateStr + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  }
  function takeSnap(L, tracer) {
    var p = prof(); if (!p) return;
    var ink = tracer.canvas, guide = tracer.guide;
    if (!ink || !ink.width) return;
    var key = snapKey(L.order);
    var dateStr = key.slice(key.lastIndexOf(":") + 1);
    var W = ink.width, FH = Math.round(W * 0.24);
    var out = document.createElement("canvas");
    out.width = W; out.height = W + FH;
    var x = out.getContext("2d");
    if (!x) return;
    x.fillStyle = "#fff7e0"; x.fillRect(0, 0, W, W + FH);
    if (guide) x.drawImage(guide, 0, 0);
    x.drawImage(ink, 0, 0);
    /* the gold badge in the frame's corner */
    var br = W * 0.062, bx = W - br - W * 0.035, by = br + W * 0.035;
    x.beginPath(); x.arc(bx, by, br, 0, 6.2832);
    x.fillStyle = "#b8860b"; x.fill();
    x.fillStyle = "#fff7e0";
    x.font = "900 " + Math.round(br * 1.15) + "px sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText("★", bx, by + br * 0.06);
    /* the date band */
    x.fillStyle = "#f7ecd2"; x.fillRect(0, W, W, FH);
    x.strokeStyle = "#b8860b"; x.lineWidth = Math.max(2, W * 0.006);
    x.beginPath(); x.moveTo(0, W); x.lineTo(W, W); x.stroke();
    x.fillStyle = "#6b4f26";
    x.font = "800 " + Math.round(FH * 0.34) + "px Nunito, sans-serif";
    x.fillText("🏆 " + L.name + " · " + snapPretty(dateStr), W / 2, W + FH / 2);
    /* the frame itself */
    x.strokeStyle = "#b8860b"; x.lineWidth = Math.max(3, W * 0.016);
    x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, W - x.lineWidth, W + FH - x.lineWidth);
    var url;
    try { url = out.toDataURL("image/jpeg", 0.85); } catch (e) { return; }
    if (!p.snaps) p.snaps = {};
    var isNew = !p.snaps[key];
    p.snaps[key] = url;
    if (!p.snapDates) p.snapDates = {};
    p.snapDates[key] = dateStr;
    save();
    if (isNew && !GUEST_LOCK && window.BOLK && window.BOLK.classroomPush && identity) {
      try { window.BOLK.classroomPush(identity.key, [{ item: key, done_on: dateStr }]); } catch (e) {}
    }
    renderSnap(L);
    renderCertificates();
  }
  function renderSnap(L) {
    var zone = document.getElementById("snapZone");
    if (!zone) return;
    var p = prof();
    var key = snapKey(L.order);
    var url = p && p.snaps ? p.snaps[key] : null;
    if (!url) { zone.innerHTML = ""; return; }
    var dateStr = key.slice(key.lastIndexOf(":") + 1);
    /* Piece 6: the saved picture IS her letter certificate now — the
       plain snap-frame card that stood here is REPLACED by the
       certificate component (certHTML, below), not layered over it.
       "Reset picture" keeps its exact Piece 5 meaning: it clears
       ONLY the image; the trace, the star and the day's T: key stay. */
    var c = { key: key, order: L.order, date: dateStr, url: url, letter: L };
    zone.innerHTML = certHTML(c, "") +
      '<p class="snap-tap">Tap the certificate to see it big — and print it. 🖨️</p>' +
      '<button type="button" class="btn ghost snap-reset" id="snapReset">Reset picture</button>';
    var certEl = zone.querySelector(".bolk-cert");
    if (certEl) certEl.addEventListener("click", function () { openCert(c); });
    document.getElementById("snapReset").addEventListener("click", function () {
      var pp = prof();
      if (pp && pp.snaps) { delete pp.snaps[key]; save(); }
      renderSnap(L);
      renderCertificates();
    });
  }

  /* ----- Letter Certificates + the Growth Gallery (Piece 6 —
     2026-12-22, Serg's GO 2026-12-21 ~17:03) -----
     A child's saved picture (Piece 5's trophy snap) IS her letter
     certificate. One component, three homes, one source of truth:
       - the Trace panel, the moment a trace lights up (renderSnap
         above renders this same certificate — the old snap-frame
         card format is deleted, replaced in the same change);
       - the Growth Gallery section on this page (renderCertificates):
         the child's certificates in a folder per letter — this is
         the classroom's "Things [Name] Made" surface;
       - the kid room's Growth door (kid.html carries the same
         component for her own room).
     Pictures come ONLY from p.snaps, keyed by the same
     T:<order>:<YYYY-MM-DD> keys the ledger carries — the ledger
     holds the keys, this device holds the pictures, exactly as
     Piece 5 designed it. The name on the certificate is the active
     profile's name, as stored (first + last when given). The Jewish
     date of birth is that profile's birthDate run through the site's
     own Hebrew-calendar conversion — Intl with the hebrew calendar,
     noon-anchored, the same code path as bolk-auth.js's hebrewText.
     A profile with no birthDate gets the name alone: a date is
     never invented. KIDS MODE design (lighter kids-book colors,
     polished) — the band, seal and paper live in bolk-modern.css. */
  function certEsc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function certLetter(order) {
    for (var i = 0; i < LETTERS.length; i++) if (LETTERS[i].order === order) return LETTERS[i];
    return null;
  }
  function jewishDobText() {
    var bd = identity && identity.birthDate;
    if (!bd || !/^\d{4}-\d{2}-\d{2}$/.test(bd)) return "";
    try {
      var d = new Date(bd + "T12:00:00");
      if (isNaN(d.getTime())) return "";
      return new Intl.DateTimeFormat("en-u-ca-hebrew", { day: "numeric", month: "long", year: "numeric" }).format(d);
    } catch (e) { return ""; }
  }
  function certList() {
    var p = prof(), out = [];
    if (!p || !p.snaps) return out;
    Object.keys(p.snaps).forEach(function (key) {
      var m = /^T:(\d+):(\d{4}-\d{2}-\d{2})$/.exec(key);
      if (!m || !p.snaps[key]) return;
      var L = certLetter(Number(m[1]));
      if (!L) return;
      out.push({ key: key, order: Number(m[1]), date: m[2], url: p.snaps[key], letter: L });
    });
    out.sort(function (a, b) { return a.order - b.order || (a.date < b.date ? 1 : -1); });
    return out;
  }
  function certHTML(c, cls) {
    var dob = jewishDobText();
    return '<article class="bolk-cert' + (cls ? " " + cls : "") + '">' +
      '<span class="bc-bh" lang="he" aria-hidden="true">ב״ה</span>' +
      '<div class="bc-band"><span class="bc-brand">Book of Life Kids</span><span class="bc-kind">Letter Certificate</span></div>' +
      '<div class="bc-art"><img src="' + c.url + '" alt="The finished trace of ' + certEsc(c.letter.name) + '">' +
      '<span class="bc-seal" aria-hidden="true"><span class="bc-seal-in"><span class="bc-seal-star">✡</span><small>TORAH</small></span></span></div>' +
      '<div class="bc-foot"><div class="bc-name">' + certEsc(identity ? identity.name : "") + '</div>' +
      (dob ? '<div class="bc-dob">Born on ' + certEsc(dob) + '</div>' : "") +
      '</div>' +
      '<span class="bc-done">Done · ' + snapPretty(c.date) + '</span>' +
      '</article>';
  }

  /* The enlarged view: tap a certificate and it opens big and
     fitted; the Print button prints THAT node — the print rules in
     bolk-modern.css show the open certificate and nothing else, on
     exactly one page. What enlarges is what prints. */
  var certModal = null;
  function ensureCertModal() {
    if (certModal) return certModal;
    var m = document.createElement("div");
    m.id = "certModal";
    m.className = "cert-modal";
    m.hidden = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-label", "Letter certificate");
    m.innerHTML = '<div class="cert-modal-box"><div class="cert-modal-stage"></div>' +
      '<div class="cert-modal-bar"><button type="button" class="btn cert-print-btn">🖨️ Print this certificate</button>' +
      '<button type="button" class="btn ghost cert-close-btn">Close</button></div></div>';
    document.body.appendChild(m);
    m.addEventListener("click", function (ev) { if (ev.target === m) closeCert(); });
    m.querySelector(".cert-close-btn").addEventListener("click", closeCert);
    m.querySelector(".cert-print-btn").addEventListener("click", function () { window.print(); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && certModal && !certModal.hidden) closeCert();
    });
    certModal = m;
    return m;
  }
  function openCert(c) {
    var m = ensureCertModal();
    m.querySelector(".cert-modal-stage").innerHTML = certHTML(c, "big");
    m.hidden = false;
    document.body.classList.add("cert-open");
    var b = m.querySelector(".cert-close-btn");
    if (b) b.focus();
  }
  function closeCert() {
    if (!certModal) return;
    certModal.hidden = true;
    document.body.classList.remove("cert-open");
  }

  /* The Growth Gallery on the classroom page: her certificates in
     a folder per letter, in letter order, newest first inside each
     folder. Re-renders with the summary (identity switches, sync
     merges, new snaps) so it can never drift from the ledger. */
  function renderCertificates() {
    var mount = document.getElementById("certGallery");
    if (!mount) return;
    var title = document.getElementById("certTitle");
    var first = identity && identity.name ? identity.name.trim().split(/\s+/)[0] : "";
    if (title) title.textContent = first ? ("Things " + first + " Made") : "Things You Made";
    var list = certList();
    if (!list.length) {
      mount.innerHTML = '<p class="cert-empty">No certificates yet. When a finished trace lights up in a lesson, its picture becomes a letter certificate — and it lives right here. 🌟</p>';
      return;
    }
    var byOrder = {};
    list.forEach(function (c) { (byOrder[c.order] = byOrder[c.order] || []).push(c); });
    var html = "";
    Object.keys(byOrder).map(Number).sort(function (a, b) { return a - b; }).forEach(function (ord) {
      var L = certLetter(ord), items = byOrder[ord];
      html += '<div class="cert-folder"><div class="cert-folder-head">' +
        '<span class="cert-folder-glyph hebrew" lang="he" aria-hidden="true">' + L.glyph + '</span>' +
        '<span class="cert-folder-name">' + certEsc(L.name) + '</span>' +
        '<span class="cert-folder-count">' + items.length + (items.length === 1 ? " certificate" : " certificates") + '</span></div>' +
        '<div class="cert-folder-row">';
      items.forEach(function (c) {
        html += '<button type="button" class="cert-thumb" data-cert-open="' + c.key + '" aria-label="Open the ' + certEsc(L.name) + ' certificate from ' + snapPretty(c.date) + '">' + certHTML(c, "mini") + '</button>';
      });
      html += '</div></div>';
    });
    mount.innerHTML = html;
    mount.querySelectorAll("[data-cert-open]").forEach(function (b) {
      b.addEventListener("click", function () {
        var key = b.getAttribute("data-cert-open"), hit = null;
        certList().forEach(function (c) { if (c.key === key) hit = c; });
        if (hit) openCert(hit);
      });
    });
  }

  /* ----- Color (the space's ColorPanel, ported) ----- */
  var CRAYONS = ["#ef4444", "#f97316", "#f59e0b", "#22c55e", "#0ea5e9", "#a855f7", "#ec4899", "#3f2d1e"];
  function colorHTML(L, done) {
    var h = '<div class="panel"><p style="font-size:1.5rem;font-weight:900">Color ' + L.name + ' 🎨</p>' +
      '<p style="color:var(--dim);max-width:520px;margin:.3rem auto 0">Pick a crayon, then tap the letter, the word card, or the sky to fill it with color!</p><div class="crayons" role="group" aria-label="Crayon colors">';
    CRAYONS.forEach(function (c, i) {
      h += '<button type="button" class="crayon' + (i === 0 ? " sel" : "") + '" data-crayon="' + c + '" aria-label="Crayon ' + c + '" style="background-color:' + c + '"></button>';
    });
    h += '</div><div class="color-stage" id="colorStage" style="background-color:#e0f2fe">' +
      '<button type="button" class="skybtn" id="colorSky">Tap to color the sky</button>' +
      '<button type="button" class="letterbtn" id="colorLetter" aria-label="Color the letter ' + L.name + '"><span class="hebrew" lang="he" id="colorGlyph" style="color:#d8c9a8">' + L.glyph + "</span></button>" +
      '<button type="button" class="wordbtn" id="colorWord"><span class="whe hebrew" lang="he" dir="rtl">' + L.word + '</span><span class="wt">' + L.wordTranslit + " · " + L.wordMeaning + "</span></button></div>" +
      '<p id="colorHint" style="margin-top:.6rem;font-size:.92rem;color:var(--dim)">Color the big letter to earn the star.</p>';
    h += done ? doneBanner("You colored " + L.name + "!") : completeBtn("My coloring is done! ✓", true);
    return h + "</div>";
  }
  function wireColor(L) {
    var crayon = CRAYONS[0];
    var panel = document.getElementById("lessonPanel");
    var cb = panel.querySelector("[data-complete]");
    panel.querySelectorAll("[data-crayon]").forEach(function (b) {
      b.addEventListener("click", function () {
        crayon = b.getAttribute("data-crayon");
        panel.querySelectorAll("[data-crayon]").forEach(function (x) { x.classList.remove("sel"); });
        b.classList.add("sel");
      });
    });
    document.getElementById("colorSky").addEventListener("click", function () {
      document.getElementById("colorStage").style.backgroundColor = crayon;
    });
    document.getElementById("colorWord").addEventListener("click", function () {
      document.getElementById("colorWord").style.backgroundColor = crayon;
    });
    document.getElementById("colorLetter").addEventListener("click", function () {
      document.getElementById("colorGlyph").style.color = crayon;
      if (cb) cb.disabled = false;
      document.getElementById("colorHint").textContent = "Beautiful! Tap the button below to collect your star.";
    });
  }

  /* ----- Play (the letter quiz — Serg's rules, 2026-12-21) -----
     Five rounds, DIFFERENT every play: the question types rotate
     (a shuffled draw from the pool below), the targets move between
     this letter and its neighbors, and the answer buttons shuffle.
     Every question SPEAKS in Menachem's voice (his lead clip + the
     letter's own recorded clip, chained by the governor) for kids
     who cannot read yet — under the same speaker law as the rest of
     the site. The Content lane's engine runs the identical pool and
     rotation, so the space and the site never drift apart. */
  function buildRounds(L) {
    function wrap(n) { return ((n - 1 + 22) % 22) + 1; }
    function shuffle(a) {
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    }
    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
    function mk(type, prompt, targetOrder, speak, showGlyph) {
      var target = letterByOrder(targetOrder);
      var pool = shuffle([1, 2, 3, 4, 5, 6, 7, 8].filter(function (o) { return wrap(targetOrder + o) !== targetOrder; }));
      var opts = [target];
      for (var i = 0; i < pool.length && opts.length < 3; i++) {
        var c = letterByOrder(wrap(targetOrder + pool[i]));
        if (opts.indexOf(c) === -1) opts.push(c);
      }
      return { type: type, prompt: prompt, options: shuffle(opts), answerName: target.name, speak: speak, showGlyph: !!showGlyph };
    }
    function lead(key) { return "audio/" + teacherKey() + "/" + key + ".mp3"; }
    function clip(L2, kind) { return CLIP_BASE + L2.clips[kind]; }
    var next = letterByOrder(wrap(L.order + 1)), prev = letterByOrder(wrap(L.order - 1));
    var near = [L, next, prev];
    var makers = [
      function () { var t = pick(near); return mk("tap", "Tap the letter " + t.name + "!", t.order, [lead("quiz_tap"), clip(t, "name")], false); },
      function () { return mk("which", "Which letter is this?", L.order, [lead("quiz_which")], true); },
      function () { return mk("after", "What comes right after " + L.name + "?", next.order, [lead("quiz_after"), clip(L, "name")], false); },
      function () { return mk("before", "What comes right before " + L.name + "?", prev.order, [lead("quiz_before"), clip(L, "name")], false); },
      function () { var t = pick(near); return mk("sound", "Tap the letter that says “" + t.clips.soundLabel + "”!", t.order, [lead("quiz_says"), clip(t, "sound")], false); },
      function () { var t = pick(near); return mk("word", "Which letter does " + t.wordTranslit + " start with?", t.order, [lead("quiz_starts"), clip(t, "word")], false); }
    ];
    /* The signature question (name the glyph) always plays; the other
       four rounds are a shuffled draw from the rest of the pool, and
       the five take the stage in shuffled order. */
    var rest = shuffle(makers.slice());
    var which = rest.splice(rest.findIndex(function (f) { return f === makers[1]; }), 1)[0];
    var rounds = [which()].concat(rest.slice(0, 4).map(function (f) { return f(); }));
    return shuffle(rounds);
  }
  function gameHTML(L) {
    return '<div class="panel"><div id="gameBody"></div></div>';
  }
  function wireGame(L, alreadyDone) {
    var body = document.getElementById("gameBody");
    var rounds = buildRounds(L);
    var idx = 0, score = 0, autoAsked = -1;
    /* Engine round flow (ported 2026-12-21): a round stays open
       until the right tile is tapped. A miss earns Menachem's
       comfort and that tile steps aside; a second miss in a row
       lights his lantern on the answer tile — he never taps it for
       her. The point is for a first-try right answer; the star is
       for finishing all five rounds, whatever the score. */
    var wrongs = {}, misses = 0, doneOK = false, firstTry = true;
    function render() {
      if (idx >= rounds.length) {
        body.innerHTML = '<p style="font-size:3.4rem" aria-hidden="true">🎉</p>' +
          '<p style="font-size:1.5rem;font-weight:900">You got ' + score + " out of " + rounds.length + "!</p>" +
          '<p style="color:var(--dim)">' + (score >= 4 ? "Amazing letter work!" : score >= 3 ? "Great job — keep practicing!" : "Good try! Play again to practice more.") + "</p>" +
          (alreadyDone ? doneBanner("You played the " + L.name + " game!") : completeBtn("Collect my star! ⭐", false));
        var cb = body.querySelector("[data-complete]");
        if (cb) cb.addEventListener("click", function () { finish("game"); });
        return;
      }
      var r = rounds[idx];
      var isNameQ = !!r.showGlyph;
      var h = '<p class="game-meta">Round ' + (idx + 1) + " of " + rounds.length + " · Score: " + score + ' ⭐</p>' +
        /* Tap-to-hear (Piece 2): there is no speaker button — the
           question itself is the tap target. Tap it to hear the
           question, tap it again to stop. */
        '<p class="game-q' + (Menachem.quizSpeakersOff() ? '' : ' taphear') + '" id="gameQ"' +
        (Menachem.quizSpeakersOff() ? '' : ' role="button" tabindex="0" aria-label="Hear the question"') + '>' + r.prompt + "</p>";
      if (isNameQ) h += '<p class="game-glyph hebrew" lang="he" style="color:' + L.color + '">' + L.glyph + "</p>";
      h += '<div class="game-opts">';
      r.options.forEach(function (o) {
        var cls = "game-opt";
        var dis = "";
        if (doneOK) { if (o.name === r.answerName) cls += " right"; dis = " disabled"; }
        else if (wrongs[o.name]) { cls += " wrong"; dis = " disabled"; }
        else if (misses >= 2 && o.name === r.answerName) cls += " lantern";
        h += '<button type="button" class="' + cls + '" data-opt="' + o.name + '"' + dis + ">" +
          (isNameQ ? '<span class="on2">' + o.name + "</span>"
                   : '<span class="og hebrew" lang="he">' + o.glyph + "</span>" + (doneOK ? '<span class="on2">' + o.name + "</span>" : "")) +
          "</button>";
      });
      var fb = "";
      if (doneOK) fb = "🎉 That's right!";
      else if (misses >= 2) fb = teacher().name + " lit the right one for you ✨ — tap it!";
      else if (misses === 1) fb = "Not quite — try another one!";
      h += '</div><p class="game-fb" role="status" id="gameFb">' + fb + "</p>";
      if (doneOK) h += '<button type="button" class="btn accent" id="gameNext">' + (idx + 1 >= rounds.length ? "See my score →" : "Next round →") + "</button>";
      body.innerHTML = h;
      var qEl = document.getElementById("gameQ");
      if (qEl && !Menachem.quizSpeakersOff()) qEl.addEventListener("click", function () { Menachem.quizAsk(r, qEl); });
      /* A fresh round speaks its question on its own (speakers on);
         tapping the question stops it, and replays it when tapped
         again. */
      if (!doneOK && misses === 0 && autoAsked !== idx) {
        autoAsked = idx;
        Menachem.quizAsk(r, qEl);
      }
      body.querySelectorAll("[data-opt]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (doneOK) return;
          var name = b.getAttribute("data-opt");
          if (wrongs[name]) return;
          if (name === r.answerName) {
            doneOK = true;
            if (firstTry) score++;
            Menachem.quizReact("praise", r.answerName);
          } else {
            wrongs[name] = true;
            misses++;
            firstTry = false;
            Menachem.quizReact(misses >= 2 ? "lantern" : "comfort", r.answerName);
          }
          render();
        });
      });
      var nb = document.getElementById("gameNext");
      if (nb) nb.addEventListener("click", function () { idx++; wrongs = {}; misses = 0; doneOK = false; firstTry = true; render(); });
    }
    render();
  }

  /* ---------- Worksheets (Route B port, Piece 3 — 2026-12-21) ----------
     Serg's AMENDED cadence (2026-12-21 ~19:11 — this replaces the
     one-set draft outright; the old cadence is not kept anywhere):
     under every letter sits a stack of digital worksheets. Per
     letter per day: THREE SETS OF SEVEN (21 sheets). The sets
     escalate in what they ask — coverage and choices — while the
     ink stays one thin pencil line at every level (owner ruling,
     2026-12-22, superseding the marker-to-pencil width ladder
     this port first shipped with). Activities vary across
     the sets (trace first, then find / circle-the-sound / match /
     first-letter / name-it — the activity types this classroom
     already runs), the mix rotates by weekday, and the week
     escalates: more choices on the table later in the week.
     Progression is EARNED through the sheets: more worksheets on
     the current letter come before the next letter opens (the
     pacing piece reads the signal exposed below — it does not keep
     a count of its own).
     DATA: completions land in the ONE ledger (classroom_progress,
     via BOLK.classroomPush/PullAll) under the same item discipline
     as the five steps (L:) and Words (W:):
       S:<letterOrder>:<YYYY-MM-DD>:<set>:<sheet>
     The Parent Mirror reads those same rows — no parallel store,
     no second count. Worksheets are practice, not stars: the 110
     stay the 110.
     Generation is deterministic per (letter, day, set, sheet): the
     same child on the same day sees the same sheets on every
     device, and the ledger keys name exactly what was shown.
     A finished letter is never empty: when today's 21 are done, a
     fourth, thinnest set ("More sheets") opens at the bottom of
     the page — extra tracing first, per Serg — and any checked
     card reopens for a fresh replay. Guests ride the existing
     guest path: the memory-only stand-in profile, the funnel's
     spend() gate on a new completion, and nothing written. */
  var SHEET_SETS = 3, SHEETS_PER_SET = 7;
  var SHEET_BASE = {
    1: ["trace", "find", "trace", "sound", "find", "match", "trace"],
    2: ["trace", "sound", "find", "match", "first", "trace", "name"],
    3: ["trace", "first", "sound", "match", "find", "traceWord", "name"],
    4: ["trace", "traceWord", "first", "match", "sound", "find", "trace"]
  };
  var SHEET_META = {
    trace:     { icon: "✏️", label: "Trace" },
    traceWord: { icon: "✏️", label: "Trace the word" },
    find:      { icon: "🔎", label: "Find the letter" },
    sound:     { icon: "🎵", label: "Circle the sound" },
    match:     { icon: "🧩", label: "Match" },
    first:     { icon: "🔤", label: "First letter" },
    name:      { icon: "🏷️", label: "Name it" }
  };
  var SHEET_SET_LABEL = {
    1: "Set 1 · First steps",
    2: "Set 2 · Getting stronger",
    3: "Set 3 · Pencil time",
    4: "More sheets · More pencil time"
  };
  /* The set escalation, in numbers (owner ruling, 2026-12-22):
     the ink NEVER changes — one 4px graphite pencil in every set.
     What grows as the sets climb is `cover`, the share of guide
     dots the one ink engine requires (Piece 5: the old raw
     ink-length totals are deleted). `w` survives only as each
     set's tolerance basis inside makeTracer (dot spacing and
     hit/paint reach, as tuned) — it draws nothing. */
  var SHEET_TRACE = {
    1: { w: 26, cover: 0.85, color: "rgba(122,117,111,0.75)" },
    2: { w: 15, cover: 0.9, color: "rgba(122,117,111,0.75)" },
    3: { w: 7, cover: 0.95, color: "rgba(122,117,111,0.75)" },
    4: { w: 5, cover: 0.95, color: "rgba(122,117,111,0.75)" }
  };

  function sheetToday() { return new Date().toISOString().slice(0, 10); }
  function sheetWeekday(day) { return (new Date(day + "T12:00:00").getDay() + 6) % 7; } /* Mon=0 … Sun=6 */
  function sheetHash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function sheetRng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function sheetShuffle(arr, r) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function wrapOrder(n) { return ((n - 1 + 22) % 22) + 1; }
  function sheetItem(order, day, set, idx) { return "S:" + order + ":" + day + ":" + set + ":" + idx; }

  /* One sheet, fully determined by (letter, day, set, slot): the
     activity is the set's template rotated by the weekday; the
     shuffles and coin flips draw from a seeded stream, so a spec
     rebuilt anywhere is the same sheet. */
  function sheetSpec(order, day, set, idx) {
    var L = letterByOrder(order);
    var w = sheetWeekday(day);
    var r = sheetRng(sheetHash(order + "|" + day + "|" + set + "|" + idx));
    var base = SHEET_BASE[set] || SHEET_BASE[4];
    var type = base[(idx - 1 + w) % SHEETS_PER_SET];
    var others = [];
    for (var o = 1; o < 22; o++) others.push(wrapOrder(order + o));
    var spec = { order: order, day: day, set: set, idx: idx, type: type, L: L, weekday: w, rng: r, others: sheetShuffle(others, r), finalForm: false, glyph: L.glyph };
    if (type === "trace" && L.finalGlyph && set >= 2 && r() < 0.4) { spec.finalForm = true; spec.glyph = L.finalGlyph; }
    if (type === "traceWord") spec.glyph = L.word;
    return spec;
  }
  function sheetOptions(spec, count, targetOrder) {
    var pool = [letterByOrder(targetOrder)];
    for (var i = 0; i < spec.others.length && pool.length < count; i++) {
      var cand = letterByOrder(spec.others[i]);
      if (pool.indexOf(cand) === -1) pool.push(cand);
    }
    return sheetShuffle(pool, spec.rng);
  }
  /* The week's escalation, in numbers: later in the week the table
     holds more choices; the harder sets start with more. */
  function sheetOptCount(spec, kind) {
    var late = (spec.weekday >= 3 ? 1 : 0) + (spec.weekday >= 5 ? 1 : 0);
    if (kind === "find") return Math.min(9, (spec.set === 1 ? 4 : 6) + late);
    if (kind === "sound" || kind === "first") return Math.min(5, (spec.set >= 3 ? 4 : 3) + (late ? 1 : 0));
    return 3;
  }

  function sheetDoneMap() { var p = prof(); return (p && p.sheets) || {}; }
  function sheetIsDone(order, day, set, idx) { return !!sheetDoneMap()[sheetItem(order, day, set, idx)]; }
  function sheetCounts(order, day) {
    var map = sheetDoneMap(), sets = { 1: 0, 2: 0, 3: 0, 4: 0 }, done = 0;
    Object.keys(map).forEach(function (item) {
      var m = /^S:(\d+):(\d{4}-\d{2}-\d{2}):(\d):(\d+)$/.exec(item);
      if (!m || Number(m[1]) !== order || m[2] !== day) return;
      var s = Number(m[3]);
      if (sets[s] != null) { sets[s]++; if (s <= SHEET_SETS) done++; }
    });
    return { sets: sets, done: done, total: SHEET_SETS * SHEETS_PER_SET, bonus: sets[4] };
  }
  /* The clean progress signal the pacing piece consumes:
     worksheets done per letter per day, read from the one
     ledger-backed store. Nothing else keeps this count. */
  window.BOLK_sheetProgress = function (order, day) {
    var d = day || sheetToday();
    var c = sheetCounts(order, d);
    return { order: order, day: d, done: c.done, total: c.total, sets: c.sets, bonus: c.bonus };
  };

  function completeSheet(spec) {
    var p = prof();
    if (!p) { showPickerNudge(); return false; }
    var item = sheetItem(spec.order, spec.day, spec.set, spec.idx);
    var isNew = !sheetDoneMap()[item];
    /* Guests ride the same funnel gate as the five steps: past the
       preview window, a new completion is not recorded (spend()
       itself shows the pop-up). */
    if (isNew && window.BOLK_GUEST && !window.BOLK_GUEST.spend()) return false;
    if (isNew) {
      if (!p.sheets) p.sheets = {};
      p.sheets[item] = spec.day;
      save();
      if (!GUEST_LOCK && window.BOLK && window.BOLK.classroomPush && identity) {
        try { window.BOLK.classroomPush(identity.key, [{ item: item, done_on: spec.day }]); } catch (e) {}
      }
    }
    return true;
  }

  /* ---------- the stack on the letter's page ---------- */
  var sheetCtx = { order: null, day: null, key: null };
  var openSpec = null;
  function maybeRenderSheets(L) {
    var day = sheetToday();
    var key = identity ? identity.key : "";
    if (sheetCtx.order === L.order && sheetCtx.day === day && sheetCtx.key === key) return;
    renderSheets(L, true);
  }
  function renderSheets(L, force) {
    var mount = document.getElementById("sheetMount");
    if (!mount || !L) return;
    var day = sheetToday();
    sheetCtx = { order: L.order, day: day, key: identity ? identity.key : "" };
    openSpec = null;
    if (!identity) {
      mount.innerHTML = '<div class="sheets"><p class="sheets-note">📚 Today\'s worksheets live here — tap a name above to choose who\'s learning, and the sheets will be saved under the right child.</p></div>';
      return;
    }
    var counts = sheetCounts(L.order, day);
    var remain = counts.total - counts.done;
    var setsToShow = [1, 2, 3];
    if (remain <= 0) setsToShow.push(4);
    var h = '<div class="sheets"><div class="sheets-head"><h4>📚 Today\'s Worksheets — ' + L.name + '</h4>' +
      '<p class="sheets-sub">Three sets of seven sheets, all in the same thin pencil line — each set asks a little more of you. ' +
      (remain > 0
        ? '<strong>' + remain + ' more sheet' + (remain === 1 ? '' : 's') + '</strong> today.'
        : '<strong>All of today\'s sheets are done! 🎉</strong> More practice is waiting in the stack below.') +
      '</p></div>';
    setsToShow.forEach(function (set) {
      h += '<div class="sheet-set"><div class="sheet-set-label">' + SHEET_SET_LABEL[set] + ' · ' + counts.sets[set] + ' of 7 done</div><div class="sheet-stack">';
      for (var idx = 1; idx <= SHEETS_PER_SET; idx++) {
        var spec = sheetSpec(L.order, day, set, idx);
        var meta = SHEET_META[spec.type];
        var done = sheetIsDone(L.order, day, set, idx);
        h += '<button type="button" class="sheet-card' + (done ? ' done' : '') + '" data-sheet="' + set + ':' + idx + '" aria-label="Worksheet, ' + SHEET_SET_LABEL[set] + ', sheet ' + idx + ': ' + meta.label + ' ' + L.name + (done ? ', done — tap to play it fresh' : '') + '">' +
          '<span class="sheet-ic" aria-hidden="true">' + meta.icon + '</span>' +
          '<span class="sheet-nm">' + meta.label + '</span>' +
          (done ? '<span class="sheet-check" aria-hidden="true">✓</span>' : '') + '</button>';
      }
      h += '</div></div>';
    });
    h += '<div class="sheet-stage" id="sheetStage" aria-live="polite"></div></div>';
    mount.innerHTML = h;
    mount.querySelectorAll("[data-sheet]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var parts = btn.getAttribute("data-sheet").split(":");
        toggleSheet(L, Number(parts[0]), Number(parts[1]));
      });
    });
  }
  function toggleSheet(L, set, idx) {
    var stage = document.getElementById("sheetStage");
    if (!stage) return;
    if (openSpec && openSpec.order === L.order && openSpec.set === set && openSpec.idx === idx) { closeSheetStage(); return; }
    if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll();
    openSpec = sheetSpec(L.order, sheetToday(), set, idx);
    document.querySelectorAll("#sheetMount .sheet-card").forEach(function (c) {
      var parts = (c.getAttribute("data-sheet") || "").split(":");
      c.classList.toggle("open", Number(parts[0]) === set && Number(parts[1]) === idx);
    });
    stage.classList.add("open");
    wireSheetActivity(openSpec, stage);
    stage.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function closeSheetStage() {
    var stage = document.getElementById("sheetStage");
    openSpec = null;
    if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll();
    if (stage) { stage.classList.remove("open"); stage.innerHTML = ""; }
    document.querySelectorAll("#sheetMount .sheet-card.open").forEach(function (c) { c.classList.remove("open"); });
  }
  /* A sheet is won: record it (the ledger write happens exactly
     here, nowhere else), praise, then minimize back into the stack
     with its check on. A replayed sheet records nothing twice —
     completeSheet is keyed, so the same sheet is the same row. */
  function sheetWin(spec, stage, msg) {
    if (!completeSheet(spec)) {
      stage.innerHTML = '<div class="panel sheet-panel"><p class="sheet-praise">🔑 This sheet counts when you\'re logged in</p>' +
        '<p class="sheets-sub">Log in (top corner) and it will be saved under your child.</p>' +
        '<div class="sheet-actions"><button type="button" class="btn ghost" id="sheetBack">Back to the stack</button></div></div>';
      document.getElementById("sheetBack").addEventListener("click", closeSheetStage);
      return;
    }
    stage.innerHTML = '<div class="panel sheet-panel"><p class="sheet-praise">⭐ ' + msg + '</p>' +
      '<p class="sheets-sub">Beautiful work — back into the stack it goes, with its check on top.</p></div>';
    setTimeout(function () {
      closeSheetStage();
      renderSheets(letterByOrder(spec.order), true);
    }, 1500);
  }
  function sheetShell(spec, title, inner) {
    return '<div class="panel sheet-panel"><p class="sheet-title">' + title + '</p>' + inner +
      '<p class="sheet-fb" id="sheetFb" role="status"></p>' +
      '<div class="sheet-actions"><button type="button" class="btn ghost" id="sheetBack">Back to the stack</button></div></div>';
  }
  function sheetFb(text) { var fb = document.getElementById("sheetFb"); if (fb) fb.textContent = text; }

  function wireSheetActivity(spec, stage) {
    var L = spec.L;
    if (spec.type === "trace" || spec.type === "traceWord") { wireSheetTrace(spec, stage); return; }
    var inner = "", title = "";
    if (spec.type === "find") {
      var fin = !!(L.finalGlyph && spec.set >= 2 && spec.rng() < 0.35);
      var opts = sheetOptions(spec, sheetOptCount(spec, "find"), L.order);
      title = "Find the letter 🔎";
      inner = '<p class="sheets-sub">Find ' + (fin ? L.name + ' Sofit — the shape ' + L.name + ' takes at the end of a word' : 'the letter ' + L.name) + ' and tap it!</p>' +
        '<div class="sheet-opts">' + opts.map(function (o) {
          var g = (fin && o.order === L.order) ? o.finalGlyph : o.glyph;
          return '<button type="button" class="sheet-opt hebrew" lang="he" data-opt="' + o.order + '">' + g + '</button>';
        }).join("") + '</div>';
      stage.innerHTML = sheetShell(spec, title, inner);
      wireSheetBack();
      stage.querySelectorAll("[data-opt]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (Number(b.getAttribute("data-opt")) === L.order) { b.classList.add("right"); sheetWin(spec, stage, "You found " + L.name + "!"); }
          else { b.classList.add("wrong"); b.disabled = true; sheetFb("Not that one — look again for " + L.name + "!"); }
        });
      });
    } else if (spec.type === "sound") {
      var sopts = sheetOptions(spec, sheetOptCount(spec, "sound"), L.order);
      title = "Circle the sound 🎵";
      inner = '<p class="sheets-sub">Listen to the sound, then tap the letter that says it.</p>' +
        '<button type="button" class="sheet-hear taphear" id="sheetHear">🎵 Tap to hear the sound</button>' +
        '<div class="sheet-opts">' + sopts.map(function (o) {
          return '<button type="button" class="sheet-opt hebrew" lang="he" data-opt="' + o.order + '">' + o.glyph + '</button>';
        }).join("") + '</div>';
      stage.innerHTML = sheetShell(spec, title, inner);
      wireSheetBack();
      var hb = document.getElementById("sheetHear");
      if (hb && window.BOLK_AUDIO) hb.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(hb, CLIP_BASE + L.clips.sound); });
      stage.querySelectorAll("[data-opt]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (Number(b.getAttribute("data-opt")) === L.order) { b.classList.add("right"); sheetWin(spec, stage, "Yes — " + L.name + " says it!"); }
          else { b.classList.add("wrong"); b.disabled = true; sheetFb("Not that one — hear the sound again and try another!"); }
        });
      });
    } else if (spec.type === "first") {
      var cand = [L, letterByOrder(wrapOrder(L.order + 1)), letterByOrder(wrapOrder(L.order - 1))];
      var target = cand[Math.floor(spec.rng() * cand.length)];
      var fopts = sheetOptions(spec, sheetOptCount(spec, "first"), target.order);
      title = "First letter 🔤";
      inner = '<div class="sheet-wordcard"><p class="word-he hebrew" lang="he" dir="rtl">' + target.word + '</p>' +
        '<p class="sheet-word-tr">' + target.wordTranslit + ' · ' + target.wordMeaning + '</p></div>' +
        '<button type="button" class="sheet-hear taphear" id="sheetHear">🎵 Tap to hear the word</button>' +
        '<p class="sheets-sub">Which letter does ' + target.wordTranslit + ' start with?</p>' +
        '<div class="sheet-opts">' + fopts.map(function (o) {
          return '<button type="button" class="sheet-opt hebrew" lang="he" data-opt="' + o.order + '">' + o.glyph + '</button>';
        }).join("") + '</div>';
      stage.innerHTML = sheetShell(spec, title, inner);
      wireSheetBack();
      var hb2 = document.getElementById("sheetHear");
      if (hb2 && window.BOLK_AUDIO) hb2.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(hb2, CLIP_BASE + target.clips.word); });
      stage.querySelectorAll("[data-opt]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (Number(b.getAttribute("data-opt")) === target.order) { b.classList.add("right"); sheetWin(spec, stage, target.wordTranslit + " starts with " + target.name + "!"); }
          else { b.classList.add("wrong"); b.disabled = true; sheetFb("Not that one — say " + target.wordTranslit + " slowly and listen for its first sound!"); }
        });
      });
    } else if (spec.type === "name") {
      var nopts = sheetOptions(spec, 3, L.order);
      title = "Name it 🏷️";
      inner = '<p class="sheet-big-glyph hebrew" lang="he" style="color:' + L.color + '">' + L.glyph + '</p>' +
        '<p class="sheets-sub">What is this letter\'s name?</p>' +
        '<div class="sheet-opts">' + nopts.map(function (o) {
          return '<button type="button" class="sheet-opt name-opt" data-opt="' + o.order + '">' + o.name + '</button>';
        }).join("") + '</div>';
      stage.innerHTML = sheetShell(spec, title, inner);
      wireSheetBack();
      stage.querySelectorAll("[data-opt]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (Number(b.getAttribute("data-opt")) === L.order) { b.classList.add("right"); sheetWin(spec, stage, "That\'s " + L.name + "!"); }
          else { b.classList.add("wrong"); b.disabled = true; sheetFb("Not that one — look at the letter and try another name!"); }
        });
      });
    } else if (spec.type === "match") {
      var trio = sheetOptions(spec, 3, L.order);
      var gCards = sheetShuffle(trio, spec.rng), nCards = sheetShuffle(trio, spec.rng);
      title = "Match 🧩";
      inner = '<p class="sheets-sub">Tap a letter, then tap its name — match all three pairs!</p>' +
        '<div class="sheet-opts">' + gCards.map(function (o) {
          return '<button type="button" class="sheet-opt hebrew" lang="he" data-glyph="' + o.order + '">' + o.glyph + '</button>';
        }).join("") + '</div>' +
        '<div class="sheet-opts">' + nCards.map(function (o) {
          return '<button type="button" class="sheet-opt name-opt" data-name="' + o.order + '">' + o.name + '</button>';
        }).join("") + '</div>';
      stage.innerHTML = sheetShell(spec, title, inner);
      wireSheetBack();
      var sel = null, matched = 0;
      stage.querySelectorAll("[data-glyph]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (b.classList.contains("matched")) return;
          stage.querySelectorAll("[data-glyph]").forEach(function (x) { x.classList.remove("sel"); });
          sel = Number(b.getAttribute("data-glyph"));
          b.classList.add("sel");
        });
      });
      stage.querySelectorAll("[data-name]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (b.classList.contains("matched")) return;
          if (sel == null) { sheetFb("First tap a letter, then its name!"); return; }
          if (Number(b.getAttribute("data-name")) === sel) {
            b.classList.add("matched"); b.disabled = true;
            var g = stage.querySelector('[data-glyph="' + sel + '"]');
            if (g) { g.classList.add("matched"); g.classList.remove("sel"); g.disabled = true; }
            sel = null; matched++;
            if (matched >= trio.length) sheetWin(spec, stage, "Every letter found its name!");
            else sheetFb("Matched! " + (trio.length - matched) + " to go.");
          } else { sheetFb("Those two don\'t match — try another name!"); }
        });
      });
    }
  }
  function wireSheetBack() {
    var bb = document.getElementById("sheetBack");
    if (bb) bb.addEventListener("click", closeSheetStage);
  }

  /* The worksheet trace runs on the lesson trace's ONE ink engine
     (makeTracer, Piece 5) — this function's old private copy of the
     fit/pointer/ink code is deleted. What the set contributes is
     only its parameters: ghost text (the letter, its end-of-word
     shape, or its word), its tolerance basis and the coverage
     asked for — the ink itself never changes: one thin 4px
     graphite pencil in every set (owner ruling, 2026-12-22), and
     ink sticks only on the dotted guide here too. */
  function wireSheetTrace(spec, stage) {
    var T = SHEET_TRACE[spec.set] || SHEET_TRACE[2];
    var isWord = spec.type === "traceWord";
    var what = isWord ? "the word " + spec.L.wordTranslit : spec.L.name + (spec.finalForm ? " Sofit" : "");
    stage.innerHTML = '<div class="panel sheet-panel"><p class="sheet-title">' + (isWord ? "Trace the word ✏️" : "Trace " + what + " ✏️") + '</p>' +
      '<p class="sheets-sub">' + (spec.set <= 1 ? "Your pencil line — trace right over it, nice and slow." : spec.set === 2 ? "Same pencil — stay right on the dots." : "Same pencil — slow and careful wins.") + '</p>' +
      '<div class="trace-wrap" id="sheetTraceWrap"><div class="trace-ghost hebrew' + (isWord ? ' sheet-ghost-word' : '') + '" lang="he" aria-hidden="true">' + spec.glyph + '</div>' +
      '<canvas id="sheetCanvas" role="img" aria-label="Tracing area for ' + what + '"></canvas></div>' +
      '<div class="trace-row"><p class="hint" id="sheetHint" role="status">Keep tracing over the whole ' + (isWord ? "word" : "letter") + '…</p>' +
      '<button type="button" class="btn ghost" id="sheetClear">Start over</button></div>' +
      '<div class="sheet-actions"><button type="button" class="btn accent completebtn" id="sheetDoneBtn" disabled>I traced it! ✓</button>' +
      '<button type="button" class="btn ghost" id="sheetBack">Back to the stack</button></div></div>';
    wireSheetBack();
    var hint = document.getElementById("sheetHint");
    var doneBtn = document.getElementById("sheetDoneBtn");
    var tracer = makeTracer({
      wrap: document.getElementById("sheetTraceWrap"),
      canvas: document.getElementById("sheetCanvas"),
      ghost: stage.querySelector(".trace-ghost"),
      glyph: spec.glyph, width: T.w, inkWidth: 4, color: T.color, need: T.cover, litColor: "#b8860b",
      onReady: function (r) {
        if (r) { hint.textContent = "Beautiful tracing! 🌟"; if (doneBtn) doneBtn.disabled = false; }
        else if (doneBtn) doneBtn.disabled = true;
      },
      onProgress: function (f, left) {
        if (f > 0.45 && f < T.cover) {
          hint.textContent = "So close! " + left + (left === 1 ? " dot is" : " dots are") + " still waiting…";
        }
      }
    });
    document.getElementById("sheetClear").addEventListener("click", function () {
      tracer.reset();
      hint.textContent = "Keep tracing over the whole " + (isWord ? "word" : "letter") + "…";
      if (doneBtn) doneBtn.disabled = true;
    });
    doneBtn.addEventListener("click", function () { sheetWin(spec, stage, "You traced " + what + "!"); });
  }

  /* ---------- init ---------- */
  Menachem.init();
  renderPicker();
  syncWhenReady(0);
  renderSummary();
  renderPath();
  if (identity && window.BOLK_setYeshivaProfile) window.BOLK_setYeshivaProfile(identity.name, identity.birthDate);
})();
