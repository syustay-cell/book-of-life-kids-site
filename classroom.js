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
    /* His speaker is a true toggle (Serg, 2026-12-21): on = he speaks
       as he writes; one tap stops the current clip mid-line AND turns
       his auto-speech off until the same speaker is tapped again. */
    var voiceOn = true;
    function kidSpeakersOff() {
      try { var k = JSON.parse(sessionStorage.getItem("bolkKid") || "null"); return !!(k && k.rooms && k.rooms.speakers === false); } catch (e) { return false; }
    }
    var PAST = { meet: "met", hear: "listened to", trace: "traced", color: "colored", game: "played the game with" };
    var LABEL = {}; ACTIVITIES.forEach(function (a) { LABEL[a.key] = a.label; });
    function $(id) { return document.getElementById(id); }
    function speakersOn() {
      try { var k = JSON.parse(sessionStorage.getItem("bolkKid") || "null"); if (k && k.rooms) return k.rooms.speakers !== false; } catch (e) {}
      return true;
    }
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
      var spk2 = $("menachemSpeak"); if (spk2) spk2.setAttribute("aria-label", "Hear " + teacher().name);
      line.textContent = text;
      currentClip = clipFor(clipKey);
      var spk = $("menachemSpeak");
      if (spk) {
        spk.style.display = kidSpeakersOff() ? "none" : "";
        spk.textContent = voiceOn ? "🔊" : "🔇";
        spk.setAttribute("aria-pressed", voiceOn ? "true" : "false");
      }
      if (currentClip && voiceOn && speakersOn() && window.BOLK_AUDIO) {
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
      var spk = $("menachemSpeak");
      if (spk) spk.addEventListener("click", function () {
        if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll();
        voiceOn = !voiceOn;
        spk.textContent = voiceOn ? "🔊" : "🔇";
        spk.setAttribute("aria-pressed", voiceOn ? "true" : "false");
        if (voiceOn && currentClip && window.BOLK_AUDIO) window.BOLK_AUDIO.clipToggle(spk, currentClip);
      });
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
       word clip. Same switches as everything of his: his voice
       toggle, the room's speaker choice, and the Golden Key
       speakers-off wins over all of it. A lead that is not recorded
       yet is skipped by the chain — the letter clip still speaks. */
    function quizSpeakersOff() { return kidSpeakersOff(); }
    function quizAsk(round, btn) {
      if (!round || !round.speak || !round.speak.length) return;
      if (!voiceOn || !speakersOn() || kidSpeakersOff()) return;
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
        var m = /^L:(\d+):(.+)$/.exec(r.item);
        if (!m) return;
        var ord = m[1], act = m[2];
        if (!p.done[ord]) p.done[ord] = [];
        if (p.done[ord].indexOf(act) === -1) p.done[ord].push(act);
        var dk = ord + '|' + act;
        if (!p.doneDates[dk] || (r.done_on && r.done_on < p.doneDates[dk])) p.doneDates[dk] = r.done_on;
      });
      save(); renderSummary(); renderPath();
      var push = [];
      Object.keys(p.done).forEach(function (ord) {
        (p.done[ord] || []).forEach(function (act) {
          var item = 'L:' + ord + ':' + act;
          if (!serverHas[item]) push.push({ item: item, done_on: p.doneDates[ord + '|' + act] || new Date().toISOString().slice(0, 10) });
        });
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
  }

  /* ---------- letter path ---------- */
  var pathEl = document.getElementById("letterPath");
  function renderPath() {
    pathEl.innerHTML = "";
    LETTERS.forEach(function (L) {
      var done = doneSet(L.order);
      var btn = document.createElement("button");
      btn.type = "button";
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
    currentOrder = order;
    var done = doneSet(order);
    currentTab = ACT_KEYS.find(function (k) { return !done.has(k); }) || "meet";
    newBadges = [];
    lessonCard.style.display = "";
    renderLesson();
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
    Menachem.onLessonRender();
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

  /* ----- Hear (Moses-voice clips only) ----- */
  function hearRow(kind, label, sub, glyph, file) {
    return '<button type="button" class="hear-btn" data-hear="' + kind + '" data-file="' + file + '">' +
      '<span><span class="lbl">' + label + '</span><span class="sub">' + sub + "</span></span>" +
      '<span class="hglyph hebrew" lang="he">' + glyph + '</span><span class="spk" aria-hidden="true">🔊</span></button>';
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
    panel.querySelectorAll("[data-hear]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        /* Play/stop toggle (Serg's rule, 2026-12-21): the same tap
           that starts a sound stops it; the governor keeps one voice
           at a time and glows the playing button. */
        window.BOLK_AUDIO.clipToggle(btn, CLIP_BASE + btn.getAttribute("data-file"));
        btn.classList.add("played");
        heard.add(btn.getAttribute("data-hear"));
        status.textContent = "You listened to " + heard.size + " sound" + (heard.size > 1 ? "s" : "") + "!";
        if (cb && heard.size >= 2) cb.disabled = false;
      });
    });
  }

  /* ----- Trace (the space's real ink tracking, ported as-is) ----- */
  function traceHTML(L, done) {
    var h = '<div class="panel"><p style="font-size:1.5rem;font-weight:900">Trace ' + L.name + ' ✏️</p>' +
      '<p style="color:var(--dim);max-width:520px;margin:.3rem auto 0">' + L.shapeTip + ' Trace right over the big letter with a finger or mouse.</p>' +
      '<div class="trace-wrap" id="traceWrap"><div class="trace-ghost hebrew" lang="he" aria-hidden="true">' + L.glyph + '</div>' +
      '<canvas id="traceCanvas" role="img" aria-label="Tracing area for the letter ' + L.name + '"></canvas></div>' +
      '<div class="trace-row"><p class="hint" id="traceHint" role="status">Keep tracing over the whole letter…</p>' +
      '<button type="button" class="btn ghost" id="traceClear">Start over</button></div>';
    h += done ? doneBanner("You traced " + L.name + "!") : completeBtn("I traced it! ✓", true);
    return h + "</div>";
  }
  function wireTrace(L) {
    var wrap = document.getElementById("traceWrap");
    var canvas = document.getElementById("traceCanvas");
    var hint = document.getElementById("traceHint");
    var panel = document.getElementById("lessonPanel");
    var cb = panel.querySelector("[data-complete]");
    var drawing = false, last = null, ink = 0;
    function fit() {
      var rect = wrap.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      var prev = canvas.getContext("2d");
      var snapshot = prev && canvas.width > 0 ? prev.getImageData(0, 0, canvas.width, canvas.height) : null;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.width * dpr);
      var ctx = canvas.getContext("2d");
      if (ctx && snapshot) ctx.putImageData(snapshot, 0, 0);
    }
    fit();
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (ro) ro.observe(wrap);
    function point(e) {
      var rect = canvas.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      return { x: (e.clientX - rect.left) * dpr, y: (e.clientY - rect.top) * dpr };
    }
    canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      drawing = true; last = point(e);
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drawing || !last) return;
      var ctx = canvas.getContext("2d");
      if (!ctx) return;
      var p = point(e);
      var dpr = window.devicePixelRatio || 1;
      ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 16 * dpr; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ink += Math.hypot(p.x - last.x, p.y - last.y) / dpr;
      last = p;
      if (ink > 500) { hint.textContent = "Beautiful tracing! 🌟"; if (cb) cb.disabled = false; }
    });
    function end() { drawing = false; last = null; }
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    document.getElementById("traceClear").addEventListener("click", function () {
      var ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      ink = 0; hint.textContent = "Keep tracing over the whole letter…";
      if (cb && !doneSet(L.order).has("trace")) cb.disabled = true;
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
        '<p class="game-q">' + r.prompt +
        (Menachem.quizSpeakersOff() ? "" : ' <button type="button" class="spk" id="gameAsk" aria-label="Hear the question">🔊</button>') + "</p>";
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
      var askBtn = document.getElementById("gameAsk");
      if (askBtn) askBtn.addEventListener("click", function () { Menachem.quizAsk(r, askBtn); });
      /* A fresh round speaks its question on its own (speakers on);
         the same 🔊 stops it, and replays it when tapped again. */
      if (!doneOK && misses === 0 && autoAsked !== idx) {
        autoAsked = idx;
        Menachem.quizAsk(r, askBtn);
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

  /* ---------- init ---------- */
  Menachem.init();
  renderPicker();
  syncWhenReady(0);
  renderSummary();
  renderPath();
  if (identity && window.BOLK_setYeshivaProfile) window.BOLK_setYeshivaProfile(identity.name, identity.birthDate);
})();
