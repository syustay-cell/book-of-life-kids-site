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
  /* Kid mode (Golden Key): the key says who is learning before any
     network answer, so HER profile and HER teacher are in place for
     the first paint and the first greeting. bolk-kid.js still sets
     the same profile later and refreshes the teacher from kid_check. */
  (function () {
    var kid = null;
    try { kid = JSON.parse(sessionStorage.getItem("bolkKid") || "null"); } catch (e) {}
    if (!kid || !kid.token || !kid.grant || !kid.child_key) return;
    var kk = kid.child_key, cut = kk.lastIndexOf("|");
    if (kk !== "parent" && cut <= 0) return;
    if (!store.profiles[kk]) {
      store.profiles[kk] = kk === "parent"
        ? { name: kid.first_name || "Parent", birthDate: "", done: {} }
        : { name: kk.slice(0, cut), birthDate: kk.slice(cut + 1), done: {} };
    }
    if (kid.teacher) store.profiles[kk].teacher = kid.teacher;
    store.lastKey = kk;
  })();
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
  /* True while the identity came from read-time resolution (no explicit
     choice on the device): save() then never writes lastKey, so the
     resolution stays read-time and can follow the ledger next visit. */
  var autoResolved = false;

  function save() {
    if (GUEST_LOCK) return; /* a guest's classroom writes nothing, anywhere */
    if (!autoResolved && identity) store.lastKey = identity.key;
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
  /* ---------- Age-band front (Serg's ruling, 2026-12-24) ----------
     ONE classroom, age-selected front: under 12 gets the ALIVE front
     (storybook presentation + living animations, classroom-alive.css);
     12 and older keeps the CURRENT front exactly as it stands. Both
     bands run this same engine over the same Supabase ledger — the
     band selects a presentation layer only, never a second copy.
     No birthdate (guest, or the parent profile) = current front. */
  window.BOLK_ageBand = function (birthDate) {
    if (!birthDate) return "current";
    var dob = new Date(birthDate + "T00:00:00");
    if (isNaN(dob.getTime())) return "current";
    var now = new Date();
    var age = now.getFullYear() - dob.getFullYear();
    var m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
    return age < 12 ? "alive" : "current";
  };
  function applyAgeBand() {
    /* The band keys to the SELECTED learner's age (Serg, 2026-12-24).
       The active profile record is the source of truth; the child's
       birthdate decides, and the chosen level is the fallback when a
       record has no date. */
    var rec = identity ? (store.profiles[identity.key] || null) : null;
    var birth = identity && identity.birthDate;
    if (!birth && rec && rec.birthDate) birth = rec.birthDate;
    var band = window.BOLK_ageBand(birth);
    if (band === "current" && rec && (rec.lane === "0-5" || rec.lane === "5-12")) band = "alive";
    document.body.setAttribute("data-band", band);
    /* The Weekly Test label follows the band: 5–12 for the alive front,
       12+ for the older front (Larisa's live proof, 2026-12-24). */
    var yvKids = document.querySelector('#yeshivaLoop .yv-tabs button[data-yv-view="kids"]');
    if (yvKids) yvKids.textContent = band === "alive" ? "⭐ Weekly Test · Ages 5–12" : "⭐ Weekly Test · Ages 12+";
    var link = document.getElementById("bolkAliveCss");
    if (band === "alive" && !link) {
      link = document.createElement("link");
      link.id = "bolkAliveCss";
      link.rel = "stylesheet";
      link.href = "classroom-alive.css?v=20261224h";
      document.head.appendChild(link);
    } else if (band !== "alive" && link) {
      link.remove();
    }
  }
  function setIdentity(name, birthDate, keyOverride) {
    autoResolved = false;
    identity = { name: name, birthDate: birthDate, key: keyOverride || keyOf(name, birthDate) };
    prof(); save();
    renderTeacher();
    applyAgeBand();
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
      if (store.profiles[k].removed) return false; // removed in the account; restorable for 30 days
      if (k === "parent" || !parentName || store.profiles[k].child) return true;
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
      b.addEventListener("click", function () {
        var key = b.getAttribute("data-pchip");
        var rec = store.profiles[key] || {};
        /* One switch for the whole page: when the account layer is on
           the page, it switches the header, the panel and the classroom
           together. Without it, the classroom switches on its own. */
        if (window.BOLK_switchProfile) window.BOLK_switchProfile(key, rec.name || "", rec.birthDate || "");
        else window.BOLK_setActiveProfile(key, rec.name || "", rec.birthDate || "");
      });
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
    /* Take the freshest family records the account layer wrote first, so
       a child bound after this page loaded still has her birthdate. */
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var disk = JSON.parse(raw);
        if (disk && disk.profiles) {
          if (!store.profiles) store.profiles = {};
          Object.keys(disk.profiles).forEach(function (k) { store.profiles[k] = disk.profiles[k]; });
        }
      }
    } catch (e) {}
    if (!store.profiles[key]) store.profiles[key] = { name: name || "", birthDate: birthDate || "", done: {} };
    var rec = store.profiles[key];
    setIdentity(rec.name || name || "", rec.birthDate || birthDate || "", key);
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
  var TEACHERS = { menachem: { name: "Menachem", initial: "מ" }, rebecca: { name: "Rebecca", initial: "ר" }, moses: { name: "Moses", initial: "מ" } };
  function teacherKey() {
    var p = prof(); var t = p && p.teacher;
    if (!t && window.BOLK && window.BOLK.activeChild) { var ac = window.BOLK.activeChild(); if (ac && ac.teacher) t = ac.teacher; }
    /* a Golden Key names her teacher before anything else has loaded */
    try { var gk = JSON.parse(sessionStorage.getItem("bolkKid") || "null"); if (gk && gk.token && gk.teacher) t = gk.teacher; } catch (e) {}
    return TEACHERS[t] ? t : "menachem";
  }
  function teacher() { return TEACHERS[teacherKey()]; }
  /* ONE clip resolver (2026-12-22, landed 2026-12-28): every teaching
     clip URL is resolved here from the ACTIVE teacher — Menachem and
     Rebecca read their own libraries, Moses reads the shared
     classroom library. No surface builds its own audio path.
     window.BOLK_clipUrl(file) is the same door for words.js.
     SHARED_ONLY: the five Shemot words (esh, moshe, shemot, sneh,
     tevah) exist today only as shared-set recordings; they resolve
     to the shared library for every teacher until the teachers'
     own recordings land in the voice program, when their names
     come off this list. Vaera's ten words (vaera, gealti, dam,
     tzefardea, kinim, arov, dever, shekhin, barad, magefah) joined
     the list 2026-12-31 on the same basis — shared-set recordings
     only; those clips are staged, not yet ear-verified (flagged
     for the Jan 2 ear pass). */
  var SHARED_ONLY = { "word-esh.mp3": 1, "meaning-esh.mp3": 1, "word-moshe.mp3": 1, "meaning-moshe.mp3": 1, "word-shemot.mp3": 1, "meaning-shemot.mp3": 1, "word-sneh.mp3": 1, "meaning-sneh.mp3": 1, "word-tevah.mp3": 1, "meaning-tevah.mp3": 1, "word-vaera.mp3": 1, "meaning-vaera.mp3": 1, "word-gealti.mp3": 1, "meaning-gealti.mp3": 1, "word-dam.mp3": 1, "meaning-dam.mp3": 1, "word-tzefardea.mp3": 1, "meaning-tzefardea.mp3": 1, "word-kinim.mp3": 1, "meaning-kinim.mp3": 1, "word-arov.mp3": 1, "meaning-arov.mp3": 1, "word-dever.mp3": 1, "meaning-dever.mp3": 1, "word-shekhin.mp3": 1, "meaning-shekhin.mp3": 1, "word-barad.mp3": 1, "meaning-barad.mp3": 1, "word-magefah.mp3": 1, "meaning-magefah.mp3": 1 };
  function clipUrl(file) {
    var t = teacherKey();
    if (SHARED_ONLY[file] || !(t === "menachem" || t === "rebecca")) return "audio/classroom/" + file;
    return "audio/" + t + "/" + file;
  }
  window.BOLK_clipUrl = clipUrl;
  window.BOLK_teacherKey = teacherKey;
  /* ONE render path for the helper's face + name: at load, on teacher
     switch, and on say(). A Rebecca child never sees Menachem first. */
  function renderTeacher() {
    var k = teacherKey();
    var av = document.querySelector(".menachem-av");
    if (av) av.setAttribute("data-teacher", k);
    var nm = document.querySelector(".menachem-name");
    if (nm) nm.textContent = teacher().name + " the Helper";
  }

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
    return clipUrl(key + (tok ? "-" + tok : "") + ".mp3");
  }
  var Menachem = (function () {
    var greetedKey = "__none__", stallTimer = null, currentClip = null;
    /* His voice state lives in the governor (bolk-audio.js): the
       master switch at the top of the page and tapping him. Both
       govern only what he says by himself; letters and words a child
       taps always sound, unless the Golden Key turned speakers off. */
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
      renderTeacher();
      var cb = document.querySelector("#bolk-cover-bubble strong"); if (cb) cb.textContent = teacher().name + " says: ";
      summonHelper();
      line.textContent = text;
      currentClip = clipFor(clipKey);
      if (currentClip && window.BOLK_AUDIO) {
        var spoke = false;
        try { spoke = window.BOLK_AUDIO.playTeacher(currentClip); } catch (e) {}
        if (!spoke && window.BOLK_theHelper) window.BOLK_theHelper.missed(currentClip);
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
  /* 'parent' and the parent's legacy name-key are ONE learner (B''): the
     server ledger may hold his rows under 'name|' from before the parent
     profile existed. Parent identity reads both keys; new pushes still go
     under 'parent'. Children match only their own key. */
  function recMatchesLedgerKey(rec, key, childKey) {
    if (childKey === key) return true;
    /* a real child of the family who carries the parent's name */
    if (store.profiles[childKey] && store.profiles[childKey].child) return false;
    if (key === "parent" && rec && rec.name) {
      var pn = (rec.name || "").trim().toLowerCase();
      var cut = (childKey || "").lastIndexOf("|");
      var nm = (cut >= 0 ? childKey.slice(0, cut) : (childKey || "")).trim().toLowerCase();
      if (pn && nm === pn) return true;
    }
    return false;
  }
  /* ITEM 4: after a child enters with her link + PIN (kid.html sends
   her to classroom.html?next=1), open the first undone step of her
   first open letter as soon as her ledger has synced. Only in a real
   Golden Key session, and only when the identity matches that key. */
var autoNextPending = /[?&]next=1(?:&|$)/.test(window.location.search || "");
function kidKeyNow() {
  try {
    var k = JSON.parse(sessionStorage.getItem('bolkKid') || 'null');
    return k && k.token && k.grant ? (k.child_key || '') : '';
  } catch (e) { return ''; }
}
function autoNextIfWaiting() {
  if (!autoNextPending || !identity) return;
  var kk = kidKeyNow();
  if (!kk || kk !== identity.key) return;
  autoNextPending = false;
  try { history.replaceState(null, '', window.location.pathname); } catch (e) {}
  var res = window.BOLK_resumeFor ? window.BOLK_resumeFor(identity.key) : null;
  if (res && res.order != null && res.step) openLesson(res.order, res.step);
}
/* One server row into one profile record. Every reader uses this rule. */
function mergeLedgerRow(p, r) {
    if (!p.done) p.done = {};
    if (!p.doneDates) p.doneDates = {};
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
  }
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
        if (!recMatchesLedgerKey(p, identity.key, r.child_key)) return;
        serverHas[r.item] = r.done_on;
        mergeLedgerRow(p, r);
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
    }).then(function () { done(); autoNextIfWaiting(); }, function () { done(); autoNextIfWaiting(); });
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
  /* Default identity = HIS OWN NAME (parent session, no explicit choice on
     the device): bolk-auth.js calls this after binding profiles. It opens
     the Classroom on 'parent' with his own progress and never writes
     lastKey; an explicit choice (parent or child) wins and is respected. */
  window.BOLK_applyDefaultProfile = function (key) {
    if (GUEST_LOCK || !key) return false;
    try {
      var stored = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if (stored && stored.lastKey && stored.profiles && stored.profiles[stored.lastKey] && !stored.profiles[stored.lastKey].removed) return false;
      if (stored && stored.profiles) store = stored;
    } catch (e) {}
    if (store.lastKey && store.profiles[store.lastKey] && !store.profiles[store.lastKey].removed) return false;
    var rec = store.profiles[key];
    if (rec && rec.removed) return false;
    if (!rec) {
      if (key !== "parent") return false;
      rec = { name: "You", birthDate: "", done: {} };
      store.profiles[key] = rec;
    }
    /* Already open on this default page: take in the fresh family record,
       but never close the lesson she is in the middle of. */
    if (autoResolved && identity && identity.key === key) {
      identity.name = rec.name || identity.name;
      if (rec.birthDate != null) identity.birthDate = rec.birthDate;
      applyAgeBand();
      renderPicker(); renderSummary(); renderPath();
      return true;
    }
    autoResolved = true;
    identity = { name: rec.name || "", birthDate: rec.birthDate || "", key: key };
    prof();
    applyAgeBand();
    renderPicker(); renderSummary(); renderPath(); closeLesson();
    if (window.BOLK_setYeshivaProfile) window.BOLK_setYeshivaProfile(identity.name, identity.birthDate);
    if (window.BOLK_onProfileChange) window.BOLK_onProfileChange();
    syncWhenReady(0);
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
  /* The child's current open letter: the earliest unfinished
     letter that is open now (never a letter still locked behind a
     week or behind another letter). Used by the helper line so a
     locked tap always points at a door that is actually open. */
  function currentOpenLetter(rec, pace) {
    for (var i = 0; i < LETTERS.length; i++) {
      if (letterState(rec, LETTERS[i].order, pace).state === "open") return LETTERS[i];
    }
    return null;
  }
  /* Tapping a Coming letter: the teacher's warm word about what
     we're finishing first — display text only, no clip, so it is
     true even before the line is ever recorded. */
  function lockedLine(L, st) {
    var first = identity && !GUEST_LOCK ? (identity.name || "").split(/\s+/)[0] : "";
    var hi = first ? ", " + first : "";
    /* Space parity: under-12 taps a locked letter and reads the Space
       "still closed" note under the path (with OK), while the teacher
       still speaks the line. */
    if (document.body.getAttribute("data-band") === "alive") {
      var ln = document.getElementById("aliveLockNote");
      if (ln) {
        var kid = first || "this learner";
        ln.innerHTML = '\ud83d\udd12 ' + L.name + ' is still closed. A letter opens when the letter before it is finished — all five steps and every worksheet in its stack — and its week arrives on ' + kid + '&rsquo;s journey (' + L.name + ' arrives in week ' + aliveWeek(L.order) + '). Letters already started are never locked. <button type="button" onclick="this.parentNode.hidden=true">OK</button>';
        ln.hidden = false;
        var tapped = document.querySelector('#letterPath .tile.coming[data-order="' + L.order + '"]');
        if (tapped) { tapped.classList.remove("al-shake"); void tapped.offsetWidth; tapped.classList.add("al-shake"); }
      }
    }
    if (st.reason === "week") {
      var rec = prof();
      var cur = currentOpenLetter(rec, paceFor(rec));
      Menachem.say(teacher().name + " here" + hi + " — " + L.name + " is still resting. It opens the week of " + st.opens + ", when its turn comes." + (cur ? " While we wait, let's make " + cur.name + " strong and shiny!" : " Let's start at the very beginning, together."));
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
      '<div class="pace-bar" role="img" aria-label="' + done + " of " + UNITS.length + ' letter shapes finished"><div class="pace-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="pace-sub">' + done + " of " + UNITS.length + " letter shapes finished · the whole Aleph-Bet in 90 days" +
      (nextTxt ? " · Next: " + nextTxt : " · every letter is open — beautiful!") + "</div>";
    paceEl.style.display = "";
  }

  /* ---------- letter path ---------- */
  /* ---------- letter path ---------- */
  var pathEl = document.getElementById("letterPath");
  /* ---------- Continue card (resume at the next undone step) ----------
     Same gate as the board: letterState() + paceFor(). Finds the first
     unlocked, unmastered letter and the first undone step inside it;
     one tap opens that lesson at that step. When everything open is
     done, it says so warmly and names what unlocks next and when. */
  var continueEl = document.getElementById("continueCard");
  function actLabel(k) {
    for (var i = 0; i < ACTIVITIES.length; i++) if (ACTIVITIES[i].key === k) return ACTIVITIES[i].label;
    return k;
  }
  function renderContinue() {
    if (!continueEl) return;
    if (GUEST_LOCK || !identity) { continueEl.style.display = "none"; continueEl.innerHTML = ""; return; }
    var rec = prof();
    var pace = paceFor(rec);
    var target = null, nextComing = null;
    for (var i = 0; i < LETTERS.length; i++) {
      var L = LETTERS[i];
      var st = letterState(rec, L.order, pace);
      if (st.state === "coming") { if (!nextComing) nextComing = { L: L, st: st }; continue; }
      if (st.state !== "open" || target) continue;
      var done = doneSet(L.order);
      var step = ACT_KEYS.find(function (k) { return !done.has(k); });
      if (step) target = { L: L, step: step, done: done };
    }
    var html;
    if (target) {
      var first = (identity.name || "").split(/\s+/)[0];
      html = '<div class="continue-kicker">Continue where you left off</div>'
        + '<div class="continue-row"><span class="continue-glyph hebrew" lang="he" aria-hidden="true">' + target.L.glyph + '</span>'
        + '<span class="continue-text"><strong>' + (first ? first + ", next: " : "Next: ") + target.L.name + " — " + actLabel(target.step) + '</strong>'
        + '<span class="continue-sub">' + target.done.size + ' of 5 stars in ' + target.L.name + '</span></span>'
        + '<button type="button" class="btn accent continue-go" id="continueGo">▶ Continue</button></div>';
    } else {
      var msg;
      if (nextComing) {
        msg = nextComing.st.reason === "week"
          ? "You finished everything open — beautiful work! " + nextComing.L.name + " opens the week of " + nextComing.st.opens + ". Come back then for the next letter."
          : "You finished everything open — beautiful work! " + nextComing.L.name + " opens as soon as " + nextComing.st.prev.name + " is finished (all five stars, or 14 of today’s worksheets).";
      } else {
        msg = "You finished everything open — every letter is mastered! The whole Aleph-Bet is yours. 🎉";
      }
      html = '<div class="continue-kicker">Continue where you left off</div><div class="continue-row"><span class="continue-text"><strong>' + msg + '</strong></span></div>';
    }
    continueEl.innerHTML = html;
    continueEl.style.display = "";
    var go = document.getElementById("continueGo");
    if (go && target) go.addEventListener("click", function () { openLesson(target.L.order, target.step); });
  }
  /* Resume helper for the family boxes (Serg, 2026-12-23 2:26 PM):
     the same paceFor()/letterState() gate as the Continue card, for the
     named profile key, so each box can show the next thing waiting for
     that child (or for the parent's own profile). */
  window.BOLK_resumeFor = function (key, rows, name, birthDate) {
    if (GUEST_LOCK) return null;
    var rec = store.profiles[key];
    if (!rec) {
      rec = { name: name || '', birthDate: birthDate || '', done: {} };
      if (rows) store.profiles[key] = rec;
    }
    /* What she did on another device counts too: take in the server rows
       first, so the box, the lesson it opens and the pace gate agree. */
    (rows || []).forEach(function (r) { mergeLedgerRow(rec, r); });
    var pace = paceFor(rec);
    var target = null, nextComing = null;
    for (var i = 0; i < LETTERS.length; i++) {
      var L = LETTERS[i];
      var st = letterState(rec, L.order, pace);
      if (st.state === "coming") { if (!nextComing) nextComing = { L: L, st: st }; continue; }
      if (st.state !== "open" || target) continue;
      var done = (rec.done && rec.done[L.order]) || [];
      var step = null;
      for (var ai = 0; ai < ACT_KEYS.length; ai++) { if (done.indexOf(ACT_KEYS[ai]) < 0) { step = ACT_KEYS[ai]; break; } }
      if (step) target = { L: L, step: step, done: done };
    }
    if (target) {
      return { order: target.L.order, step: target.step,
        text: 'Next: ' + target.L.name + ' — ' + actLabel(target.step) + ' (' + target.done.length + ' of 5 stars)' };
    }
    if (nextComing) {
      var msg = nextComing.st.reason === "week"
        ? 'Everything open is done — ' + nextComing.L.name + ' opens the week of ' + nextComing.st.opens
        : 'Everything open is done — ' + nextComing.L.name + ' opens when ' + nextComing.st.prev.name + ' is finished';
      return { order: null, step: null, text: msg };
    }
    return { order: null, step: null, text: 'Every letter is mastered — the whole Aleph-Bet is done! 🎉' };
  };
  window.BOLK_openLesson = function (order, step) { openLesson(order, step); };
  var pathEl = document.getElementById("letterPath");
  /* KIDS BOARD (alive band, under-12) — the Space picture Serg set as the
     standard (2026-12-24): character letters with eyes in each letter's own
     color, gold stars, "N/21 sheets" / "✅ Finished!", an orange NEXT! badge
     on the next letter, dimmed locked cards with a round Week-N lock badge,
     outline stars and "still closed", under a
     "stars · N letters mastered · N finished" line with a rainbow bar.
     Same engine, same ledger, same gate — presentation only; the 12+ front
     keeps the existing markup below. */
  function aliveSheetDone(order) {
    try { return sheetCounts(order, sheetToday()).done; } catch (e) { return 0; }
  }
  function aliveFinished(order) { return doneSet(order).size >= 5 && aliveSheetDone(order) >= 21; }
  /* Badge week from the picture: two letters a week, Shin 11, Tav 12. */
  function aliveWeek(order) { return order >= 22 ? 12 : Math.max(1, Math.ceil(order / 2)); }
  function renderAliveHeader() {
    var el = document.getElementById("aliveHeader");
    if (!el) return;
    if (document.body.getAttribute("data-band") !== "alive") { el.hidden = true; return; }
    var totalStars = allRows().length + (window.BOLK_wordStarCount ? window.BOLK_wordStarCount() : 0);
    var mastered = 0, finished = 0;
    LETTERS.forEach(function (L) {
      if (doneSet(L.order).size >= 5) mastered++;
      if (aliveFinished(L.order)) finished++;
    });
    var pct = Math.round((mastered / LETTERS.length) * 100);
    el.hidden = false;
    el.innerHTML = '<div class="alive-stats"><span class="as-num">' + totalStars + '</span> stars' +
      ' <span class="as-dot">·</span> <span class="as-num">' + mastered + '</span> letters mastered' +
      ' <span class="as-dot">·</span> <span class="as-num">' + finished + '</span> finished</div>' +
      '<div class="alive-rainbow" role="img" aria-label="' + mastered + ' of 22 letters mastered"><i style="width:' + pct + '%"></i></div>';
  }
  function renderPath() {
    renderPace();
    renderContinue();
    var rec = prof();
    var pace = paceFor(rec);
    var alive = document.body.getAttribute("data-band") === "alive";
    var lockNote = document.getElementById("aliveLockNote");
    if (lockNote) { lockNote.hidden = true; lockNote.innerHTML = ""; }
    renderAliveHeader();
    pathEl.innerHTML = "";
    var aliveNext = null;
    if (alive) {
      for (var ai = 0; ai < LETTERS.length; ai++) {
        var aL = LETTERS[ai];
        if (letterState(rec, aL.order, pace).state !== "coming" && !aliveFinished(aL.order)) { aliveNext = aL.order; break; }
      }
    }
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
        if (alive) {
          btn.className = "tile coming alive-locked";
          btn.setAttribute("data-order", String(L.order));
          btn.innerHTML = '<span class="al-lock"><span class="al-ghost hebrew" lang="he" aria-hidden="true" style="--lc:' + (L.color || "#a08a74") + '">' + L.glyph + '</span>' +
            '<span class="al-lock-in"><svg class="al-lock-ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z"/></svg><span class="al-week">Week ' + aliveWeek(L.order) + '</span></span></span>' +
            '<span class="tname">' + L.name + '</span>' +
            '<span class="al-stars off" aria-hidden="true">☆☆☆☆☆</span>' +
            '<span class="coming-note">still closed</span>';
        } else {
          btn.innerHTML = '<span class="glyph hebrew" lang="he">' + L.glyph + "</span>" +
            '<span class="tname">' + L.name + (L.finalGlyph ? ' <span class="final hebrew" lang="he">' + L.finalGlyph + "</span>" : "") + "</span>" +
            '<span class="coming-note">🔒 Coming<br>' + (st.reason === "week" ? "Opens the week of " + st.opens : "After " + st.prev.name + " is finished") + "</span>";
        }
        btn.addEventListener("click", function () { lockedLine(L, st); });
        pathEl.appendChild(btn);
        return;
      }
      if (alive) {
        var finished = aliveFinished(L.order);
        btn.className = "tile alive-card" + (done.size >= 5 ? " mastered" : "") + (finished ? " finished" : "") + (L.order === aliveNext ? " next" : "");
        btn.setAttribute("aria-label", "Letter " + L.name + ", " + done.size + " of 5 stars, " + aliveSheetDone(L.order) + " of 21 sheets today" + (finished ? ", finished" : "") + (L.order === aliveNext ? ", next" : ""));
        var astars = "";
        ACT_KEYS.forEach(function (k) { astars += done.has(k) ? "★" : "☆"; });
        btn.innerHTML = (L.order === aliveNext ? '<span class="al-next">NEXT!</span>' : "") +
          '<span class="al-glyph" style="--lc:' + (L.color || "#f59e0b") + '"><span class="hebrew" lang="he">' + L.glyph + '</span><span class="al-eyes" aria-hidden="true"><i></i><i></i></span></span>' +
          '<span class="tname">' + L.name + '</span>' +
          '<span class="al-stars" aria-hidden="true">' + astars + '</span>' +
          (finished ? '<span class="al-done"><span class="al-check" aria-hidden="true">✓</span> Finished!</span>' : '<span class="al-sheets"><svg class="al-ic-doc" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm7 1.5V8h4.5L13 3.5zM8 11v1.6h8V11H8zm0 3v1.6h8V14H8zm0 3v1.6h5V17H8z"/></svg> ' + aliveSheetDone(L.order) + '/21 sheets</span>');
      } else {
        btn.className = "tile" + (done.size >= 5 ? " mastered" : "");
        btn.setAttribute("aria-label", "Letter " + L.name + ", " + done.size + " of 5 activities done");
        var dots = "";
        ACT_KEYS.forEach(function (k) { dots += done.has(k) ? "★" : "☆"; });
        btn.innerHTML = '<span class="glyph hebrew" lang="he">' + L.glyph + "</span>" +
          '<span class="tname">' + L.name + (L.finalGlyph ? ' <span class="final hebrew" lang="he">' + L.finalGlyph + "</span>" : "") + "</span>" +
          '<span class="dots" aria-hidden="true">' + dots + "</span>";
      }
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
  function openLesson(order, tab) {
    /* The pace gate lives here too — the same letterState() the
       grid draws from — so the prev/next arrows cannot walk into
       a resting letter either. One gate, one render path. */
    var rec = prof();
    var st = letterState(rec, order, paceFor(rec));
    if (st.state === "coming") { lockedLine(letterByOrder(order), st); return; }
    currentOrder = order;
    var done = doneSet(order);
    currentTab = (tab && ACT_KEYS.indexOf(tab) >= 0) ? tab : (ACT_KEYS.find(function (k) { return !done.has(k); }) || "meet");
    newBadges = [];
    lessonCard.style.display = "";
    renderLesson();
    /* The teacher reads the flow (Piece 2): opening a letter, he
       says its name — when the voice switch is on. The governor's
       gate decides; switch off, nothing sounds. */
    var L0 = letterByOrder(order);
    if (L0 && window.BOLK_AUDIO && window.BOLK_AUDIO.voiceAllowed()) {
      try { window.BOLK_AUDIO.playClip(clipUrl(L0.clips.name)); } catch (e) {}
    }
    lessonCard.scrollIntoView({ behavior: "smooth", block: "start" });
    /* Entering a letter lesson at its first step: the head-covering
       note may greet the child here (once per session, logged-in only;
       bolk-auth.js owns the bubble and the sessionStorage flag). */
    if (window.BOLK_showCoverBubble) window.BOLK_showCoverBubble("learn");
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
      gh.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(gh, clipUrl(L.clips.name)); });
      gh.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.BOLK_AUDIO.clipToggle(gh, clipUrl(L.clips.name)); } });
    }
    var wc = panel.querySelector(".wordcardbox");
    if (wc) {
      wc.classList.add("taphear");
      wc.setAttribute("role", "button");
      wc.setAttribute("tabindex", "0");
      wc.setAttribute("aria-label", "Hear the word " + L.wordTranslit);
      wc.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(wc, clipUrl(L.clips.word)); });
      wc.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.BOLK_AUDIO.clipToggle(wc, clipUrl(L.clips.word)); } });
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
        window.BOLK_AUDIO.clipToggle(btn, clipUrl(btn.getAttribute("data-file")));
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
        var urls = rows.map(function (r) { return clipUrl(r.getAttribute("data-file")); });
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

  /* ----- Trace (workbook standard — Piece 5 built the first
     engine; Round 6 rebuilt it as CONNECT-THE-DOTS, 2026-12-22) ----- */
  function traceHTML(L, done) {
    var h = '<div class="panel"><div class="trace-head"><p class="trace-title">Trace ' + L.name + ' ✏️</p>' +
      '<button type="button" class="btn ghost trace-reset" id="traceReset">↺ Reset ' + L.name + '</button></div>' +
      '<p style="color:var(--dim);max-width:520px;margin:.3rem auto 0">' + L.shapeTip + ' Trace right over the big letter with a finger or mouse.</p>' +
      '<div class="trace-wrap" id="traceWrap"><div class="trace-ghost hebrew" lang="he" aria-hidden="true">' + L.glyph + '</div>' +
      '<canvas data-draw id="traceCanvas" role="img" aria-label="Tracing area for the letter ' + L.name + '"></canvas></div>' +
      '<div class="trace-row"><p class="hint" id="traceHint" role="status">Keep tracing over the whole letter…</p></div>' +
      '<div class="snap-zone" id="snapZone"></div>';
    h += done ? doneBanner("You traced " + L.name + "!") : completeBtn("I traced it! ✓", true);
    return h + "</div>";
  }
  /* ----- THE ink engine (Round 6 — CONNECT-THE-DOTS, 2026-12-22) -----
     ONE tracer for the lesson Trace step AND every worksheet trace:
     both render paths run on this engine; there is no second tracer
     anywhere. The owner traced Aleph on his phone and rejected the
     Piece 5 design — a filled grid of dots sampled across the whole
     stroke area, where a scribble across the blob earned praise —
     and ruled the replacement (2026-12-22):
       - ONE ROW OF DOTS on each stroke's CENTRELINE, like a
         workbook dotted line. The glyph rasterizes exactly as
         before (density-corrected, ink box scaled to fill 80% of
         the stage), then the raster is THINNED to a one-pixel
         skeleton (Zhang–Suen); the skeleton's graph is split into
         stroke paths at its endpoints and branch points, and the
         dots are sampled evenly along those paths.
       - THE FAINT LETTER BEHIND: the full letter still shows as a
         very faint warm gold-gray picture behind the dotted line,
         drawn on the guide canvas from the SAME scaled mask the
         skeleton came from, so the two can never drift apart. The
         DOM ghost stays only as the font source (transparent once
         the engine runs, as before).
       - CONNECT-THE-DOTS: the dots join IN SEQUENCE. The bead
         (green, in a gold ring at a stroke's first dot, direction
         chevrons along the path) stands on the next dot to
         connect; when the child's pointer passes within tolerance
         of it, a straight segment is drawn from the previous
         dot's centre to this one's — the ink IS the dotted path
         (Round 7, Fix A, 2026-12-22: the pointer is a hit-test
         only, its trail is never drawn, so no wobble can appear
         and the line cannot leave the path). Hit-testing runs on
         the pointer's movement SEGMENTS, not event samples, so a
         fast drag connects every dot it passes, in order
         (Round 7, Fix B). Ink registers NOWHERE else: a drag
         away from the path draws nothing at all. Completion =
         every dot connected, and it cannot be reached any
         other way.
       - JUNCTION FIX (2026-12-22): the run sampler's carry
         never accumulated across polyline steps, so dots came
         out as fragment endpoints joined by 100px+ jumps and
         a natural fast drag stalled at the first junction
         while a slow bead-hunting drag finished. The carry is
         fixed; branches at a junction are ordered smoothest-
         continuation first (spurs last); and wherever the
         sequence still steps over ~1.5 spacings, that step is
         a STROKE BREAK — no ink crosses it, the bead waits on
         the next stroke's start dot (start ring), and the
         stroke picks up when the finger arrives there, lifted
         or still down. See flushRun, the junction sort in
         skeletonPaths, and the `brk` derivation in build().
       - MULTI-STROKE PICKUP (2026-12-22): the sequence is per
         STROKE, not global. The junction fix left a fragility:
         which strokes the traversal emits, in which order and
         direction, depends on the font that rasterized the
         glyph — the same letter in the client's Times New
         Roman orders its strokes differently than in the test
         fonts — so a natural drag that traced one arm, then
         the diagonal, then the other arm stalled forever at
         the first stroke whose turn had not come, its dots
         dead under the passing finger (seen live on Aleph:
         both arms inked, "23 dots still waiting", the
         diagonal dark at both ends, twice). Now any UNTOUCHED
         stroke starts when the finger — lifted, or still down
         from the stroke before — arrives within tolerance of
         EITHER of its end dots, and its dots then connect in
         order FROM THAT END: the stroke's direction is fixed
         by the end the finger met first. One stroke is active
         at a time; finishing it frees the finger to pick up
         the next from wherever it stands. Inside a stroke
         nothing changed: strict sequence, the segment test,
         the Voronoi guard, ink only between consecutive dots
         of the stroke, never across a break, and an arrival
         anywhere that is not an untouched stroke's end dot
         still does nothing. The bead stands on the active
         stroke's next dot; with none active it stands on the
         earliest untouched stroke's start, as before. A
         stroke's direction survives a rebuild by derivation:
         connections inside a stroke are always a run from one
         end, so the hit pattern IS the direction (a run from
         the stroke's first dot = forward, from its last =
         backward) — there is nothing else to remember.
       - THE INK is a THIN MARKER (owner ruling, supersedes the
         pencil rounds): ~5 CSS px, warm dark gray, round caps.
         The worksheet sets escalate by CONNECTION TOLERANCE
         (o.tol: Set 1 widest → Set 3 tightest) and by the dot
         spacing their width basis already set — never by ink.
     DELETED with the old model: the raster dot grid and its dot
     floor, % coverage and its thresholds (o.need), the paintable
     grid, the stamp chain, the nearest-neighbour traversal and
     the round-5 frontier bead. What survives from those rounds:
     the density/scale laws, the measured ratio k, connection
     state restored across rebuilds by identity (connNorm
     below), the mid-drag rebuild deferral, the sparkles,
     the bead/chevron rendering, Reset, the trophy snap.
     This path is a TEACHING GUIDE — how the light leads a child's
     finger around the letter. It is not, and no copy may call it,
     a letter's correct or traditional stroke order.
     opts: { wrap, canvas, ghost, glyph, width (CSS px — the dot
             spacing basis, tuned per context; draws nothing),
             inkWidth (CSS px — the marker line), color (the ink),
             tol (connection tolerance, in dot spacings),
             litColor, onReady(ready), onProgress(frac, left) }
     Returns { reset, frac, isReady, canvas, guide }. */

  /* ----- Skeleton extraction (Round 6) -----
     thinZS(bin, w, h): Zhang–Suen thinning of a binary grid
     (1 = ink) to a one-pixel skeleton. Pure; used by
     skeletonPaths and directly testable. */
  function thinZS(bin, w, h) {
    var img = new Uint8Array(bin);
    var changed = true, guard = 0;
    while (changed && guard++ < 300) {
      changed = false;
      for (var step = 0; step < 2; step++) {
        var del = [], x, y, i;
        for (y = 1; y < h - 1; y++) {
          var row = y * w;
          for (x = 1; x < w - 1; x++) {
            var idx = row + x;
            if (!img[idx]) continue;
            var p2 = img[idx - w], p3 = img[idx - w + 1], p4 = img[idx + 1], p5 = img[idx + w + 1],
                p6 = img[idx + w], p7 = img[idx + w - 1], p8 = img[idx - 1], p9 = img[idx - w - 1];
            var B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;
            var A = 0;
            if (!p2 && p3) A++; if (!p3 && p4) A++; if (!p4 && p5) A++; if (!p5 && p6) A++;
            if (!p6 && p7) A++; if (!p7 && p8) A++; if (!p8 && p9) A++; if (!p9 && p2) A++;
            if (A !== 1) continue;
            if (step === 0) { if (p2 * p4 * p6 !== 0 || p2 * p4 * p8 !== 0) continue; }
            else { if (p4 * p6 * p8 !== 0 || p2 * p6 * p8 !== 0) continue; }
            del.push(idx);
          }
        }
        for (i = 0; i < del.length; i++) { img[del[i]] = 0; changed = true; }
      }
    }
    return img;
  }

  /* skeletonPaths(bin, gw, gh, spacing): thin the binary glyph to
     its centreline, split the skeleton graph into stroke paths at
     endpoints and branch points, order the paths into a teaching
     sequence, and sample one row of dots along them. Coordinates
     are grid units (pixel-index space; the caller maps them onto
     the canvas). Returns [{x, y, seg, segStart}] in sequence
     order — dots connect in exactly this order.
     Ordering rules:
       - connected components (a word's letters, a letter's loose
         strokes, a dagesh or vowel mark) go RIGHTMOST first —
         Hebrew reads right to left — ties by topmost;
       - inside a component the first path is the one holding the
         component's topmost point (ties rightmost), starting at
         the end nearest that point; paths then CHAIN where they
         share a junction, and when no path touches the current
         end the walk jumps to the nearest remaining path;
       - dead-end raster spurs (a hair of skeleton ending free
         against a branch, shorter than half a dot spacing) are
         pruned — they are thinning noise, not strokes. */
  function skeletonPaths(bin, gw, gh, spacing) {
    var skel = thinZS(bin, gw, gh);
    /* F-S3: the centreline as thinned, before any pruning —
       the gap repair at the end of this function measures
       coverage against this, because a hairline raster can
       make a real piece of the letter read as a spur and be
       pruned away with the hairs. */
    var skelFull = skel.slice();
    var N = gw * gh, i, j, x, y;
    var DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];
    function at(px, py) { return (px < 0 || py < 0 || px >= gw || py >= gh) ? 0 : skel[py * gw + px]; }
    function nbs(idx) {
      var px = idx % gw, py = (idx / gw) | 0, out = [];
      for (var d = 0; d < 8; d++) if (at(px + DX[d], py + DY[d])) out.push((py + DY[d]) * gw + px + DX[d]);
      return out;
    }
    function gx(idx) { return idx % gw; }
    function gy(idx) { return (idx / gw) | 0; }
    /* Ring order around a pixel, clockwise from north. A pixel's
       CROSSING NUMBER — how many separate runs of skeleton
       neighbours it has around this ring — is its true graph
       degree. The raw neighbour count calls every staircase
       step-corner of a diagonal stroke a branch (three
       neighbours that form one run plus a side step), which
       shattered one Aleph into ~100 fragments; runs tell the
       truth: endpoint = 1 run, path pixel = 2, branch = 3+. */
    var RD = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    function ringRuns(idx) {
      var px = gx(idx), py = gy(idx), present = [], d;
      for (d = 0; d < 8; d++) present.push(at(px + RD[d][0], py + RD[d][1]) ? (py + RD[d][1]) * gw + px + RD[d][0] : -1);
      var start = 0;
      for (d = 0; d < 8; d++) if (present[d] < 0) { start = d; break; }
      var runs = [], cur = null;
      for (d = 1; d <= 8; d++) {
        var v = present[(start + d) % 8];
        if (v >= 0) { if (!cur) { cur = []; runs.push(cur); } cur.push(v); }
        else cur = null;
      }
      return runs;
    }
    function crossNum(idx) { return ringRuns(idx).length; }
    /* At a path pixel (exactly 2 runs): the way onward is the run
       that does NOT contain the pixel we arrived from. A run can
       hold two pixels (a staircase side step); take the one that
       continues straightest. */
    function nextOnPath(idx, prevIdx) {
      var runs = ringRuns(idx);
      if (runs.length !== 2) return -1;
      var exitRun = null;
      if (runs[0].indexOf(prevIdx) >= 0) exitRun = runs[1];
      else if (runs[1].indexOf(prevIdx) >= 0) exitRun = runs[0];
      if (!exitRun) return -1;
      if (exitRun.length === 1) return exitRun[0];
      var dx = gx(idx) - gx(prevIdx), dy = gy(idx) - gy(prevIdx), best = exitRun[0], bestScore = -Infinity;
      for (var r = 0; r < exitRun.length; r++) {
        var cand = exitRun[r];
        var score = (gx(cand) - gx(idx)) * dx + (gy(cand) - gy(idx)) * dy;
        if (score > bestScore) { bestScore = score; best = cand; }
      }
      return best;
    }
    var cnum = new Int16Array(N), total = 0;
    function computeCnum() { for (var ci = 0; ci < N; ci++) cnum[ci] = skel[ci] ? crossNum(ci) : 0; }
    for (i = 0; i < N; i++) if (skel[i]) total++;
    computeCnum();
    if (!total) return [];
    /* Branch pruning: Zhang–Suen leaves hair — short dead-end
       twigs wherever a stroke's edge staircases — and each twig
       would fragment the path and mint extra dots. Peel any
       dead-end branch that reaches a junction within 0.8 dot
       spacings. A branch that ends at another free end is a
       whole stroke, never a twig; small components (a dagesh, a
       vowel mark — under 4 spacings of skeleton in total) are
       never pruned at all. Passes repeat: peeling one twig can
       expose the next. */
    for (var prunePass = 0; prunePass < 8; prunePass++) {
      var compId = new Int32Array(N).fill(-1), compSize = [];
      for (i = 0; i < N; i++) {
        if (!skel[i] || compId[i] >= 0) continue;
        var cid = compSize.length, stack = [i], cnt = 0;
        compId[i] = cid;
        while (stack.length) {
          var cp = stack.pop(); cnt++;
          var cnb = nbs(cp);
          for (var cq = 0; cq < cnb.length; cq++) if (compId[cnb[cq]] < 0) { compId[cnb[cq]] = cid; stack.push(cnb[cq]); }
        }
        compSize.push(cnt);
      }
      var kill = [], limit = Math.ceil(spacing * 0.8);
      for (i = 0; i < N; i++) {
        if (!skel[i] || cnum[i] !== 1) continue;
        if (compSize[compId[i]] < spacing * 4) continue;
        var pathPx = [i], prevP = -1, curP = i, isSpur = false;
        while (true) {
          var cn2 = nbs(curP), nxtP = -1;
          for (var q3 = 0; q3 < cn2.length; q3++) if (cn2[q3] !== prevP) { nxtP = cn2[q3]; break; }
          if (nxtP < 0) break;
          prevP = curP; curP = nxtP; pathPx.push(curP);
          if (pathPx.length - 1 > limit) { isSpur = false; break; }
          if (cnum[curP] >= 3) { isSpur = true; break; }
          if (cnum[curP] === 1) { isSpur = false; break; }
        }
        if (isSpur) for (var kp = 0; kp < pathPx.length - 1; kp++) kill.push(pathPx[kp]);
      }
      if (!kill.length) break;
      for (var ki = 0; ki < kill.length; ki++) skel[kill[ki]] = 0;
      computeCnum();
    }
    var edgeUsed = {};
    function ekey(a, b) { return a < b ? a * N + b : b * N + a; }
    var segs = []; /* {pts:[idx...], loop:bool} */
    for (i = 0; i < N; i++) {
      if (!skel[i] || cnum[i] === 2) continue;
      if (cnum[i] === 0) { segs.push({ pts: [i], loop: false }); continue; }
      var ns = nbs(i);
      for (j = 0; j < ns.length; j++) {
        var m = ns[j];
        if (edgeUsed[ekey(i, m)]) continue;
        edgeUsed[ekey(i, m)] = 1;
        var pts = [i, m], prev = i, cur = m;
        while (cnum[cur] === 2) {
          var nxt = nextOnPath(cur, prev);
          if (nxt < 0 || edgeUsed[ekey(cur, nxt)]) break;
          edgeUsed[ekey(cur, nxt)] = 1;
          pts.push(nxt); prev = cur; cur = nxt;
        }
        segs.push({ pts: pts, loop: false });
      }
    }
    /* Pure loops: rings of path pixels with no node on them. */
    for (i = 0; i < N; i++) {
      if (!skel[i] || cnum[i] !== 2) continue;
      var sn = nbs(i), hasFree = false;
      for (j = 0; j < sn.length; j++) if (!edgeUsed[ekey(i, sn[j])]) hasFree = true;
      if (!hasFree) continue;
      var lpts = [i], lprev = -1, lcur = i, lguard = 0;
      while (lguard++ < N + 8) {
        var lnxt = lprev >= 0 ? nextOnPath(lcur, lprev) : -1;
        if (lnxt < 0 || edgeUsed[ekey(lcur, lnxt)]) {
          lnxt = -1;
          var ln = nbs(lcur);
          for (var q2 = 0; q2 < ln.length; q2++) {
            if (ln[q2] !== lprev && !edgeUsed[ekey(lcur, ln[q2])]) { lnxt = ln[q2]; break; }
          }
        }
        if (lnxt < 0) break;
        edgeUsed[ekey(lcur, lnxt)] = 1;
        lprev = lcur; lcur = lnxt;
        if (lcur === i) break;
        lpts.push(lcur);
      }
      if (lpts.length > 1) segs.push({ pts: lpts, loop: true });
    }
    function segLen(pts) {
      var L = 0;
      for (var a = 1; a < pts.length; a++) L += Math.hypot(gx(pts[a]) - gx(pts[a - 1]), gy(pts[a]) - gy(pts[a - 1]));
      return L;
    }
    /* Spur pruning: a short segment running from a free end into
       a branch is raster noise. It goes only when a sibling path
       shares one of its pixels (it is never a letter's only
       stroke). Two passes — pruning one spur can expose another. */
    for (var pass = 0; pass < 2; pass++) {
      var pixSeg = {};
      segs.forEach(function (s, si) { s.pts.forEach(function (p) { if (pixSeg[p] === undefined) pixSeg[p] = si; }); });
      var drop = {};
      segs.forEach(function (s, si) {
        if (s.loop || s.pts.length < 2) return;
        var e0 = s.pts[0], e1 = s.pts[s.pts.length - 1];
        var free0 = cnum[e0] === 1, free1 = cnum[e1] === 1;
        if (free0 === free1) return;
        var other = free0 ? e1 : e0;
        if (cnum[other] < 3) return;
        if (segLen(s.pts) >= spacing * 0.5) return;
        var sibling = false;
        for (var a = 0; a < s.pts.length && !sibling; a++) if (pixSeg[s.pts[a]] !== si) sibling = true;
        if (!sibling) {
          for (var b = 0; b < segs.length && !sibling; b++) {
            if (b === si) continue;
            if (segs[b].pts.indexOf(e0) >= 0 || segs[b].pts.indexOf(e1) >= 0) sibling = true;
          }
        }
        if (sibling) drop[si] = 1;
      });
      if (!Object.keys(drop).length) break;
      segs = segs.filter(function (_, si) { return !drop[si]; });
    }
    if (!segs.length) return [];
    /* Components via union-find over shared pixels. */
    var parent = segs.map(function (_, si) { return si; });
    function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
    var firstSegAt = {};
    segs.forEach(function (s, si) {
      s.pts.forEach(function (p) {
        if (firstSegAt[p] === undefined) firstSegAt[p] = si;
        else { var ra = find(si), rb = find(firstSegAt[p]); if (ra !== rb) parent[ra] = rb; }
      });
    });
    var compMap = {};
    segs.forEach(function (s, si) { var r = find(si); (compMap[r] = compMap[r] || []).push(si); });
    var compList = Object.keys(compMap).map(function (r) {
      var list = compMap[r], maxX = -1, minY = Infinity;
      list.forEach(function (si) {
        segs[si].pts.forEach(function (p) { if (gx(p) > maxX) maxX = gx(p); if (gy(p) < minY) minY = gy(p); });
      });
      return { segs: list, maxX: maxX, minY: minY };
    });
    compList.sort(function (a, b) { return (b.maxX - a.maxX) || (a.minY - b.minY); });
    function segTop(si) {
      var best = null;
      segs[si].pts.forEach(function (p) {
        if (!best || gy(p) < best.y || (gy(p) === best.y && gx(p) > best.x)) best = { x: gx(p), y: gy(p), idx: p };
      });
      return best;
    }
    var out = [], segCounter = 0;
    compList.forEach(function (comp) {
      var remaining = comp.segs.slice();
      var topPt = null;
      comp.segs.forEach(function (si) {
        var t = segTop(si);
        if (!topPt || t.y < topPt.y || (t.y === topPt.y && t.x > topPt.x)) topPt = t;
      });
      var startSi = -1;
      for (var a = 0; a < remaining.length; a++) {
        if (segs[remaining[a]].pts.indexOf(topPt.idx) >= 0) { startSi = remaining[a]; break; }
      }
      /* Pick the component's segments in teaching order — chain
         at junctions, jump when stranded — each oriented along
         the walk. `chained` marks a segment that starts where
         the previous one ended. */
      var picked = [];
      var curPt = null, curEndIdx = -1, prevPt = null;
      while (remaining.length) {
        var pickSi, chained = false;
        if (startSi >= 0) { pickSi = startSi; startSi = -1; }
        else {
          var adj = remaining.filter(function (si) {
            var sp = segs[si].pts;
            return sp[0] === curEndIdx || sp[sp.length - 1] === curEndIdx;
          });
          if (adj.length) {
            /* Junction order (junction fix, 2026-12-22): at a
               branch, the walk takes first the branch that
               continues SMOOTHEST from the direction it arrived
               on — the smallest turn — because that is the
               branch a tracing finger naturally follows into;
               short dead-end spurs go last in the group, and
               the old topmost rule breaks the remaining ties. */
            var inDx = 0, inDy = 0;
            if (prevPt && curPt) { inDx = curPt.x - prevPt.x; inDy = curPt.y - prevPt.y; }
            function branchScore(si) {
              var sp2 = segs[si].pts;
              var far = sp2[0] === curEndIdx ? sp2[sp2.length - 1] : sp2[0];
              var odx = gx(far) - curPt.x, ody = gy(far) - curPt.y;
              var spur = (cnum[far] === 1 && segLen(sp2) < spacing * 2) ? 1 : 0;
              var cos = 0, m1 = Math.hypot(inDx, inDy), m2 = Math.hypot(odx, ody);
              if (m1 > 0 && m2 > 0) cos = (inDx * odx + inDy * ody) / (m1 * m2);
              return { spur: spur, cos: cos };
            }
            adj.sort(function (a2, b2) {
              var sa = branchScore(a2), sb = branchScore(b2);
              if (sa.spur !== sb.spur) return sa.spur - sb.spur;
              if (Math.abs(sb.cos - sa.cos) > 1e-9) return sb.cos - sa.cos;
              var ta = segTop(a2), tb = segTop(b2); return (ta.y - tb.y) || (tb.x - ta.x);
            });
            pickSi = adj[0]; chained = true;
          } else {
            var bestD = Infinity;
            pickSi = remaining[0];
            remaining.forEach(function (si) {
              var sp = segs[si].pts;
              [sp[0], sp[sp.length - 1]].forEach(function (e) {
                var dd = Math.hypot(gx(e) - curPt.x, gy(e) - curPt.y);
                if (dd < bestD) { bestD = dd; pickSi = si; }
              });
            });
          }
        }
        remaining.splice(remaining.indexOf(pickSi), 1);
        var seg = segs[pickSi], ptsIdx = seg.pts.slice();
        if (seg.loop) {
          var anchor = curPt || segTop(pickSi), bi = 0, bd = Infinity;
          ptsIdx.forEach(function (p, pi) {
            var dd = Math.hypot(gx(p) - anchor.x, gy(p) - anchor.y);
            if (dd < bd) { bd = dd; bi = pi; }
          });
          ptsIdx = ptsIdx.slice(bi).concat(ptsIdx.slice(0, bi));
        } else if (curPt) {
          if (ptsIdx[0] !== curEndIdx && ptsIdx[ptsIdx.length - 1] === curEndIdx) ptsIdx.reverse();
          else if (ptsIdx[0] !== curEndIdx) {
            var e0 = ptsIdx[0], e1 = ptsIdx[ptsIdx.length - 1];
            var d0 = Math.hypot(gx(e0) - curPt.x, gy(e0) - curPt.y);
            var d1 = Math.hypot(gx(e1) - curPt.x, gy(e1) - curPt.y);
            if (d1 < d0) ptsIdx.reverse();
          }
        } else {
          var f0 = ptsIdx[0], f1 = ptsIdx[ptsIdx.length - 1];
          var g0 = Math.hypot(gx(f0) - topPt.x, gy(f0) - topPt.y);
          var g1 = Math.hypot(gx(f1) - topPt.x, gy(f1) - topPt.y);
          if (g1 < g0) ptsIdx.reverse();
        }
        picked.push({ segId: segCounter++, pts: ptsIdx, loop: seg.loop, chained: chained && !seg.loop });
        if (seg.loop) {
          curPt = { x: gx(ptsIdx[0]), y: gy(ptsIdx[0]) };
          curEndIdx = -2;
          prevPt = null;
        } else {
          var lastIdx = ptsIdx[ptsIdx.length - 1];
          prevPt = ptsIdx.length > 1
            ? { x: gx(ptsIdx[ptsIdx.length - 2]), y: gy(ptsIdx[ptsIdx.length - 2]) }
            : curPt;
          curPt = { x: gx(lastIdx), y: gy(lastIdx) };
          curEndIdx = lastIdx;
        }
      }
      /* Sample each unbroken run of chained segments as ONE
         polyline with ONE carry, so dot spacing flows across
         junctions instead of restarting — and minting a fresh
         bunch — at every fragment. A jump or a loop starts a
         new run. Each dot keeps the seg of the polyline vertex
         its sample interval started from. */
      var run = [];
      function flushRun() {
        if (!run.length) return;
        var P = [];
        run.forEach(function (rs) {
          rs.pts.forEach(function (idx) {
            var pt = { x: gx(idx), y: gy(idx), seg: rs.segId };
            var lp = P[P.length - 1];
            if (!lp || lp.x !== pt.x || lp.y !== pt.y) P.push(pt);
          });
          if (rs.loop && rs.pts.length > 1) P.push({ x: gx(rs.pts[0]), y: gy(rs.pts[0]), seg: rs.segId });
        });
        var prev = P[0], carry = 0;
        out.push({ x: prev.x, y: prev.y, seg: prev.seg, segStart: false });
        for (var a2 = 1; a2 < P.length; a2++) {
          var p = P[a2], d = Math.hypot(p.x - prev.x, p.y - prev.y), t = spacing - carry;
          var sampled = false;
          while (t <= d && d > 0) {
            var qq = { x: prev.x + (p.x - prev.x) * (t / d), y: prev.y + (p.y - prev.y) * (t / d), seg: prev.seg };
            out.push(qq);
            prev = { x: qq.x, y: qq.y, seg: prev.seg };
            d = Math.hypot(p.x - prev.x, p.y - prev.y); t = spacing;
            sampled = true;
          }
          /* The carry is the arc length walked since the last
             dot: what remains after a sample fell in this step,
             or everything walked since the last dot when none
             did. (Junction fix, 2026-12-22: this was a bare
             `carry = d` — the last step's length alone — so on
             pixel-step polylines the distance since the last dot
             never accumulated, the sampling never fired, and the
             "dots" came out as run endpoints only: sparse,
             uneven, joined by jumps of 100px and more. That,
             not the child's finger, is what stalled a natural
             fast drag while a bead-hunting slow drag finished.) */
          carry = sampled ? d : carry + d; prev = p;
        }
        var lastP = P[P.length - 1], lastDot = out[out.length - 1];
        if (Math.hypot(lastP.x - lastDot.x, lastP.y - lastDot.y) > spacing * 0.45) out.push({ x: lastP.x, y: lastP.y, seg: lastP.seg, segStart: false });
        run = [];
      }
      picked.forEach(function (rs) {
        if (rs.loop) { flushRun(); run = [rs]; flushRun(); return; }
        if (!rs.chained && run.length) flushRun();
        run.push(rs);
      });
      flushRun();
    });
    /* Dot thinning: whatever the graph's micro-structure, the
       row the child sees stays evenly spaced — a dot that would
       land within 0.45 spacings of the previous kept dot goes
       (a stroke's first dot may stay at 0.40, so a junction
       never quite swallows a stroke start; anything closer is
       a near-duplicate the junction dot already serves — a pair
       3px apart is an unteachable micro-step), and a dot that
       lands that close to ANY dot already kept goes too (the
       junction-fix paragraph inside the loop). segStart is
       then RE-DERIVED: the first kept dot of each stroke wears
       the ring, wherever thinning left it. */
    var keptDots = [];
    for (var kd2 = 0; kd2 < out.length; kd2++) {
      var dd2 = out[kd2];
      if (!keptDots.length) { keptDots.push(dd2); continue; }
      var lk = keptDots[keptDots.length - 1];
      var distK = Math.hypot(dd2.x - lk.x, dd2.y - lk.y);
      var keepK = distK >= spacing * 0.45 || (dd2.seg !== lk.seg && distK >= spacing * 0.40);
      if (keepK) {
        /* Junction fix: a dot that lands within 0.55 spacings
           of ANY dot already kept — not only the previous one —
           is a near-duplicate too. The skeleton's side strands
           and bend loops mint late fragments whose dots sit a
           few pixels from dots placed long before; left in,
           they strand the bead on territory the finger crossed
           half a letter ago. The dot already there serves
           that spot. (0.55, not the 0.45 of the previous-dot
           rule: the strays this hunts sit ~7px — half a
           spacing — off the line, still a micro-step next to
           the dot that serves their spot.) */
        for (var kd3 = 0; kd3 < keptDots.length - 1; kd3++) {
          var dxk = dd2.x - keptDots[kd3].x, dyk = dd2.y - keptDots[kd3].y;
          if (dxk * dxk + dyk * dyk < spacing * spacing * 0.3025) { keepK = false; break; }
        }
      }
      if (keepK) keptDots.push(dd2);
    }
    /* GAP REPAIR (F-S3, 2026-12-27): Serg's phone catch — on a
       thinner device raster the dotted line broke (a hole
       mid-stroke, a stroke starting late, a detached tail).
       Cause, traced through this pipeline: a hairline raster
       splits the skeleton, and a split-off piece can fall to
       the segment rules (or sit past the thinning rules'
       reach), so a stretch of the letter's own centreline ends
       up with no dots on it. On the rasters the design was
       approved on, no centreline pixel sits farther than ~0.63
       dot spacings from a kept dot, so this pass inserts
       NOTHING there — the approved row comes out exactly as it
       went in. Where a stretch of centreline does sit beyond
       0.75 spacings from every kept dot, walk that stretch and
       lay dots along it at the same spacing, spliced into the
       sequence after the kept dot they stand nearest. Only the
       holes close: the spacing, the ink, the connection and
       speed behaviour, and every dot already placed stay
       exactly as they were. (Measured against the centreline as thinned,
       before any pruning — the snapshot `skelFull` — because
       the pruning itself is one of the ways a real piece
       loses its dots.) */
    (function repairGaps() {
      function nearestDot(x, y) {
        var best = Infinity, bi = -1;
        for (var i = 0; i < keptDots.length; i++) {
          var dx = keptDots[i].x - x, dy = keptDots[i].y - y, d2 = dx * dx + dy * dy;
          if (d2 < best) { best = d2; bi = i; }
        }
        return { d: Math.sqrt(best), i: bi };
      }
      var lim = spacing * 0.75;
      var under = {};
      for (var p = 0; p < skelFull.length; p++) {
        if (!skelFull[p]) continue;
        if (nearestDot(gx(p), gy(p)).d > lim) under[p] = 1;
      }
      var keys = Object.keys(under);
      if (!keys.length) return;
      var seenU = {}, inserts = [];
      keys.forEach(function (key) {
        var start = +key;
        if (seenU[start]) return;
        var cluster = [], queue = [start]; seenU[start] = 1;
        while (queue.length) {
          var cur = queue.shift(); cluster.push(cur);
          var cx = gx(cur), cy = gy(cur);
          for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
            if (!ox && !oy) continue;
            var nx = cx + ox, ny = cy + oy;
            if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
            var np = ny * gw + nx;
            if (skelFull[np] && !seenU[np]) { seenU[np] = 1; queue.push(np); }
          }
        }
        /* Greedy cover: place a dot on the cluster pixel that
           is currently farthest from every dot (kept or just
           placed), repeat until the whole cluster stands within
           the limit. A placed dot keeps the thinning pass's own
           near-duplicate floor (0.45 spacings) from every other
           dot, so the row never gains a micro-step. */
        var guard = 0;
        while (guard++ < cluster.length + 2) {
          var worstP = -1, worstD = lim;
          cluster.forEach(function (cp) {
            var x = gx(cp), y = gy(cp), best = Infinity;
            keptDots.forEach(function (d) {
              var dx = d.x - x, dy = d.y - y, d2 = dx * dx + dy * dy;
              if (d2 < best) best = d2;
            });
            inserts.forEach(function (d) {
              var dx = d.x - x, dy = d.y - y, d2 = dx * dx + dy * dy;
              if (d2 < best) best = d2;
            });
            best = Math.sqrt(best);
            if (best > worstD) { worstD = best; worstP = cp; }
          });
          if (worstP < 0) break;
          var wx = gx(worstP), wy = gy(worstP), nd = nearestDot(wx, wy);
          inserts.push({ x: wx, y: wy, seg: nd.i >= 0 ? keptDots[nd.i].seg : 0, segStart: false, after: nd.i });
        }
      });
      if (!inserts.length) return;
      inserts.sort(function (a, b) { return a.after - b.after; });
      var merged = [];
      keptDots.forEach(function (d, i) {
        merged.push(d);
        inserts.forEach(function (ins) { if (ins.after === i) merged.push(ins); });
      });
      inserts.forEach(function (ins) { delete ins.after; });
      keptDots = merged;
    })();
    var seenSeg = {};
    keptDots.forEach(function (d) { d.segStart = !seenSeg[d.seg]; seenSeg[d.seg] = 1; });
    out = keptDots;
    if (out.length) out[0].segStart = true;
    return out;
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
    var dots = [], W = 0, dpr = 1;
    var spacing = 14, tolPx = 16, cell = 1;
    /* The drawn ink (owner ruling, Round 6, 2026-12-22): a THIN
       MARKER at every level — inkWidth CSS px (5 at the call
       sites) of warm dark gray, drawn as a round-capped stroke.
       The sets escalate by connection tolerance (o.tol) and dot
       spacing, never by ink width. */
    var inkW = o.inkWidth || 5;
    /* SOLID-LINE TRACE (Serg's design, 2026-12-28) supersedes the
       thin-marker dress above: the guide is one solid faint line
       and the traced part of that same line turns solid dark at
       the SAME thickness (strokeW, measured per letter in build;
       inkW remains only as the pre-build fallback). The dots,
       the hit-testing and the connection model are untouched —
       the feel the owner approved stands; only the dress is new. */
    var strokeW = 0;
    var tolMult = o.tol || 1.2;
    /* Guide state: `path` is the identity walk over `dots` (the
       dots are stored IN connection order); each dot carries
       ord/seg/segStart from the skeleton sampling. The bead
       stands on the dot the finger is being led to — the active
       stroke's next dot, or the earliest untouched stroke's
       start when no stroke is active (beadPos below). The bead,
       the start rings, the chevrons and the fingertip sparkles
       render on the guide canvas in drawDots' own pass — no DOM
       overlays, so nothing can drift from the canvas on
       resize. */
    var path = [], sparkles = [], rafId = 0, guideDirty = false;
    /* Stroke state (multi-stroke pickup, 2026-12-22): `strokes`
       partitions the dots at the stroke breaks build() derives
       — each entry is {a, b, dir, next, got, done}: the dot
       range [a, b), the direction the stroke was started in
       (0 = untouched, 1 = from its first dot, -1 = from its
       last), the next dot to connect, how many dots stand
       connected, and whether it is finished. `active` is the
       stroke the finger touched last — the one the bead leads
       inside. (Frontier pickup, Round 10, 2026-12-22: a
       stroke no longer holds the finger until it is finished;
       an unfinished stroke set aside keeps its connected run
       and can be resumed at either frontier, so several
       strokes can stand part-connected at once.) Every dot
       also carries its stroke's index as d.stroke. */
    var strokes = [], active = null;
    /* CONNECTION MEMORY (the coverage-by-identity law, carried
       into Round 6): `connNorm` remembers the connected dots in
       normalized coordinates. A rebuild restores connections
       onto the rebuilt dots by proximity, and the ink is then
       REDRAWN FROM THE DOTS THEMSELVES — the straight segment
       between each pair of consecutive connected dots (Round 7,
       Fix A, 2026-12-22) — so no per-connection ink storage
       exists to remember: the ink is a pure function of which
       dots stand connected, is never read back off the canvas,
       and never survives as a rescaled picture. `buildPending`
       defers a rebuild that arrives mid-drag until the pointer
       lifts. `ghostTint` is the faint letter: the build's own
       scaled mask, tinted warm gold-gray. */
    var k = 1, connNorm = [], buildPending = false, ghostTint = null;
    /* The previous build's dot positions + connection flags, in
       sequence order — the fast path of the rebuild restore in
       build(). Kept current by syncMemory(). */
    var prevPos = null, prevFlags = null;
    function syncMemory() {
      if (!W) { prevPos = null; prevFlags = null; return; }
      prevPos = dots.map(function (d) { return { x: d.x / W, y: d.y / W }; });
      prevFlags = dots.map(function (d) { return d.hit; });
    }
    var motionOK = !(typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    function dotsLeft() { var n = 0; for (var i = 0; i < dots.length; i++) if (!dots[i].hit) n++; return n; }
    function frac() { return dots.length ? (dots.length - dotsLeft()) / dots.length : 0; }
    /* The bead is the dot the light leads to: the active
       stroke's next dot while a stroke is in progress, else
       the earliest unfinished stroke's next dot (an untouched
       stroke's next is its start dot, which wears the start
       ring), else nowhere. The round-5 frontier logic (which
       existed because coverage could run ahead of the light)
       is deleted with the model it served. (Round 10: with
       frontier pickup several strokes can stand part-done at
       once, so the fallback leads to the earliest one's
       frontier rather than only ever to untouched strokes.) */
    function beadPos() {
      if (active) return active.next;
      for (var i = 0; i < strokes.length; i++) if (!strokes[i].done) return strokes[i].next;
      return -1;
    }
    /* (Re)derive every stroke's state from the dots' hit
       flags — after build() has laid the dots and restored
       the connections onto them. Direction needs no memory of
       its own: connections inside a stroke are always a run
       from the end the stroke was started at, so a run of hit
       dots standing at a stroke's first end means forward and
       a run at its last end means backward, and `next` is the
       first unconnected dot met walking from that end. A
       stroke with hits at both ends carries both runs; its
       `next` is the first end's frontier. (Round 10: several
       strokes can stand part-connected at once — a set-aside
       stroke keeps its run. This derivation leaves `active`
       standing on a part-connected stroke; connectDot then
       re-points it to the stroke the finger just touched,
       which is the one the bead should lead inside.) */
    function deriveStrokeStates() {
      active = null;
      strokes.forEach(function (st) {
        var len = st.b - st.a, got = 0, i;
        for (i = st.a; i < st.b; i++) if (dots[i].hit) got++;
        st.got = got;
        st.done = len > 0 && got === len;
        if (st.done) { st.next = -1; if (!st.dir) st.dir = 1; return; }
        if (!got) { st.dir = 0; st.next = st.a; return; }
        if (dots[st.a].hit) {
          st.dir = 1;
          st.next = st.a;
          while (st.next < st.b && dots[st.next].hit) st.next++;
        } else {
          st.dir = -1;
          st.next = st.b - 1;
          while (st.next >= st.a && dots[st.next].hit) st.next--;
        }
        active = st;
      });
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
      /* The light itself. On the first dot of the stroke being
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
      /* The faint letter behind everything (Round 6): the build's
         own scaled mask, tinted — pixel-aligned with the dotted
         centreline by construction, clearly background. */
      if (ghostTint) {
        gtx.save();
        gtx.globalAlpha = 0.55;
        gtx.drawImage(ghostTint, 0, 0);
        gtx.restore();
      }
      /* The guide: ONE SOLID FAINT LINE per stroke (Serg's
         design, 2026-12-28 — the dotted line is gone). The dark
         ink on the canvas above covers it wherever the child has
         traced, at the same thickness, so progress reads at a
         glance: dark is done, faint is still to go. When the
         letter stands complete, a soft lit halo rings the line
         under the ink — the celebration the lit dots used to give. */
      gtx.lineCap = "round"; gtx.lineJoin = "round";
      for (var si = 0; si < strokes.length; si++) {
        var st = strokes[si];
        if (st.b - st.a < 1) continue;
        var pts = [];
        for (var n = st.a; n < st.b; n++) pts.push({ x: dots[n].x, y: dots[n].y });
        var w = widthFor(st);
        if (ready) {
          gtx.strokeStyle = o.litColor; gtx.globalAlpha = 0.35; gtx.lineWidth = w * 1.3;
          if (pts.length < 2) { gtx.beginPath(); gtx.arc(pts[0].x, pts[0].y, w * 0.65, 0, 6.2832); gtx.stroke(); }
          else { strokePath(gtx, pts); gtx.stroke(); }
          gtx.globalAlpha = 1;
        }
        if (pts.length < 2) {
          gtx.beginPath(); gtx.shadowBlur = 0; gtx.fillStyle = "rgba(158,124,72,.5)";
          gtx.arc(pts[0].x, pts[0].y, w / 2, 0, 6.2832); gtx.fill();
        } else {
          gtx.strokeStyle = "rgba(158,124,72,.5)"; gtx.lineWidth = w;
          strokePath(gtx, pts); gtx.stroke();
        }
      }
      gtx.shadowBlur = 0;
      /* The guide layer (bead, chevrons, sparkles) is decoration
         riding on the dotted line: if it ever throws, the dots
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
    /* The smoothed walk over a run of dots: one light Chaikin
       pass takes the raster jitter out, quadratic joins keep the
       line continuous. Render geometry only — the dots
       themselves (and every hit-test) never move. */
    function smoothPts(pts) {
      if (pts.length < 3) return pts;
      var out = [pts[0]];
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1];
        out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        out.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
      out.push(pts[pts.length - 1]);
      return out;
    }
    function strokePath(c2, pts) {
      var p = smoothPts(pts);
      c2.beginPath();
      c2.moveTo(p[0].x, p[0].y);
      if (p.length === 2) { c2.lineTo(p[1].x, p[1].y); return; }
      for (var i = 1; i < p.length - 1; i++) {
        var mx = (p[i].x + p[i + 1].x) / 2, my = (p[i].y + p[i + 1].y) / 2;
        c2.quadraticCurveTo(p[i].x, p[i].y, mx, my);
      }
      c2.lineTo(p[p.length - 1].x, p[p.length - 1].y);
    }
    function widthFor(st) { return (st && st.w) || strokeW || inkW * k; }
    /* One connected run of a stroke, drawn as the solid dark
       line at the stroke's own thickness; a lone dot wears a
       filled circle of the same width (a stroke's first
       connection, before its second lands). */
    function drawInkRun(pts, w) {
      if (!pts.length) return;
      ctx.strokeStyle = o.color;
      ctx.fillStyle = o.color;
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (pts.length < 2) {
        ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, w / 2, 0, 6.2832); ctx.fill();
        return;
      }
      ctx.lineWidth = w;
      strokePath(ctx, pts);
      ctx.stroke();
    }
    /* Connect dot ti (Round 7, Fix A, 2026-12-22): the ink for
       the connection is the DOTTED PATH ITSELF — one straight
       segment from the previous dot's centre to this dot's
       centre, in the thin-marker style, the way a connect-the-
       dots workbook looks. The pointer is only ever a hit-test:
       its trail is never drawn and never stored, so the child's
       wobble cannot appear on the page and the line cannot leave
       the path, because the line IS the path. The first dot
       wears a lone marker dot, as before. Connect, remember the
       connection (normalized) for rebuilds, light the sparkles,
       advance the bead. The ONLY way ink or progress happens.
       (Multi-stroke pickup, 2026-12-22: "the previous dot" is
       the previously connected dot OF THE SAME STROKE in its
       direction of travel — dots[ti − 1] for a forward stroke,
       dots[ti + 1] for a backward one — and a stroke's first
       connection wears the lone marker dot, so ink still never
       crosses a break, in either direction.)
       (Frontier pickup, Round 10, 2026-12-22: a dot can now
       be reached from either end of its stroke — the run it
       joins is whichever in-stroke neighbour already stands
       connected, so the ink is drawn to that neighbour (to
       both, the day the two runs of one stroke meet on this
       dot), and a dot with no connected neighbour still wears
       the lone marker dot. The segments drawn are the same
       dot-to-dot segments as ever; only the choice of
       neighbour no longer assumes one direction of travel.
       Stroke bookkeeping is re-derived from the hit flags
       after every connection — deriveStrokeStates below is
       the single source of it — and `active` names the
       stroke the finger touched last.) */
    function connectDot(ti) {
      var d = dots[ti], st = strokes[d.stroke];
      d.hit = true;
      redrawInk();
      connNorm.push({ x: d.x / W, y: d.y / W });
      syncMemory();
      if (motionOK) spawnSparkles(d.x, d.y, 4);
      deriveStrokeStates();
      active = st && !st.done ? st : null;
      guideDirty = true;
      if (dots.length && dotsLeft() === 0) setReady(true);
      if (o.onProgress) o.onProgress(frac(), dotsLeft());
    }
    /* One movement tested against ONE dot, as a SEGMENT
       (Round 7, Fix B, 2026-12-22): the dot connects at the
       FIRST point of the movement (sx,sy) → (bx,by) that is
       both within tolerance of the dot's centre and nearer the
       dot than the dot just connected (the Voronoi guard,
       unchanged: the tolerance is wider than the dot spacing,
       and the line never runs ahead of the hand). Both
       conditions are solved exactly along the segment — the
       within-tolerance points form an interval (a quadratic in
       the travel parameter), the nearer-than-previous points a
       half-line (the squared terms cancel) — so the test is
       the exact limit of sampling the movement ever finer: no
       event rate, however coarse, can skip a dot the movement
       genuinely passes, and the connection lands where a
       sampled test would first have found it, never deeper
       into the movement. Returns the travel parameter s of the
       connection point, or −1 when the movement never
       qualifies. `pv` is the previously connected dot of the
       same stroke (the guard's reference), or null for a
       stroke's first dot, which has nothing to be nearer
       than. */
    function segDotStrict(sx, sy, bx, by, d, pv) {
      var vx = bx - sx, vy = by - sy;
      var wx = sx - d.x, wy = sy - d.y;
      var A = vx * vx + vy * vy;
      var B = 2 * (wx * vx + wy * vy);
      var C = wx * wx + wy * wy - tolPx * tolPx;
      var lo = 0, hi = 1;
      if (A > 0) {
        var disc = B * B - 4 * A * C;
        if (disc < 0) return -1;
        var sq = Math.sqrt(disc);
        lo = Math.max(0, (-B - sq) / (2 * A));
        hi = Math.min(1, (-B + sq) / (2 * A));
        if (lo > hi) return -1;
      } else if (C > 0) return -1;
      var s = lo;
      if (pv) {
        var ex = sx - pv.x, ey = sy - pv.y;
        var g0 = (wx * wx + wy * wy) - (ex * ex + ey * ey);
        var g1 = 2 * ((wx - ex) * vx + (wy - ey) * vy);
        if (g1 < 0) {
          var sNeed = -g0 / g1;
          if (sNeed >= s) s = sNeed + 1e-9;
          if (s > hi) return -1;
        } else if (g0 + g1 * s >= 0) return -1;
      }
      return s;
    }
    /* The tested movement, with one addition (junction pass-
       through, Round 10, 2026-12-22): when the strict test
       fails ONLY at the Voronoi guard — the movement did pass
       within tolerance of the dot, but every within-tolerance
       point of it still stood nearer the previous dot — the
       dot still connects, at the movement's closest point to
       it, provided the movement ENDS nearer this dot than the
       previous one. That is exactly a fast finger cutting the
       corner at a bend or a junction: it genuinely visited
       the dot (inside its tolerance circle) and has genuinely
       travelled past the previous dot toward this one, but
       the chord it took clips only the previous-dot side of
       the tolerance circle, so the bisector test alone reads
       it as "not arrived". The two conditions keep the
       guard's real work intact: a wobble around the previous
       dot ends nearer that dot, not this one, and a movement
       that never comes within tolerance is untouched — both
       still fail, so ink still cannot run ahead of the hand
       and an off-path movement still connects nothing. */
    function segDotS(sx, sy, bx, by, d, pv) {
      var s = segDotStrict(sx, sy, bx, by, d, pv);
      if (s >= 0 || !pv) return s;
      var vx = bx - sx, vy = by - sy;
      var A = vx * vx + vy * vy;
      if (A <= 0) return -1;
      var wx = sx - d.x, wy = sy - d.y;
      var B = 2 * (wx * vx + wy * vy);
      var sStar = -B / (2 * A);
      if (sStar < 0) sStar = 0; else if (sStar > 1) sStar = 1;
      var cx = sx + vx * sStar - d.x, cy = sy + vy * sStar - d.y;
      if (cx * cx + cy * cy > tolPx * tolPx) return -1;
      var eb = (bx - d.x) * (bx - d.x) + (by - d.y) * (by - d.y);
      var ep = (bx - pv.x) * (bx - pv.x) + (by - pv.y) * (by - pv.y);
      if (eb >= ep) return -1;
      return sStar;
    }
    /* One pointer movement (a → b), spent dot by dot along its
       remainder, exactly as Fix B spent it. What a movement
       can connect is a FRONTIER dot: the first unconnected
       dot of a stroke met walking in from either of its ends
       — for an untouched stroke, simply its two end dots
       (multi-stroke pickup, 2026-12-22, generalized by
       frontier pickup, Round 10, 2026-12-22). Every frontier
       of every unfinished stroke is tested against the
       movement; the earliest contact along it connects, and
       the remainder of the same movement is spent again
       against the new frontier set, so one fast drag flows
       stroke to stroke without lifting, in whatever order
       the hand visits them. A stroke the hand leaves
       unfinished is not a locked door: its frontiers stay in
       the tested set, and coming back to either end resumes
       it where it stands.
       What Round 9 did — spend the movement on the active
       stroke alone, and test other strokes' ends only while
       nothing was active — stranded whole fragments on the
       live page: a fast finger that missed one dot of a
       stroke (a corner cut at a bend; a junction crossed a
       hair wide of the fragment's end) left that stroke
       active for the rest of the drag, and every fragment
       the finger later crossed — even dead-on — was never
       tested at all, so the diagonal of the Aleph stood dark
       behind a counter that would not move. The eligibility
       frame is unchanged: a dot can connect only when it is
       its stroke's frontier, so order inside a stroke is
       still strict from whichever end a run began; ink is
       still only the segment between same-stroke neighbours;
       and a movement that qualifies nowhere — off the letter,
       or inside a stroke away from its frontiers — still
       does nothing at all. The guidance IS the product. */
    function tryConnectSeg(a, b) {
      var sx = a.x, sy = a.y, guard = 0;
      while (guard++ < 1000) {
        var bestS = -1, bestTi = -1, bestSt = null;
        for (var si = 0; si < strokes.length; si++) {
          var st = strokes[si];
          if (st.done) continue;
          var pre = 0;
          while (st.a + pre < st.b && dots[st.a + pre].hit) pre++;
          if (st.a + pre >= st.b) continue;
          var suf = 0;
          while (st.b - 1 - suf >= st.a + pre && dots[st.b - 1 - suf].hit) suf++;
          var fF = st.a + pre, fB = st.b - 1 - suf;
          for (var e = 0; e < 2; e++) {
            if (e === 1 && fB === fF) continue;
            var ti = e === 0 ? fF : fB;
            var pv = e === 0
              ? (pre > 0 ? dots[fF - 1] : null)
              : (suf > 0 ? dots[fB + 1] : null);
            var s = segDotS(sx, sy, b.x, b.y, dots[ti], pv);
            if (s < 0) continue;
            if (bestS < 0 || s < bestS - 1e-9 ||
                (Math.abs(s - bestS) <= 1e-9 && st === active && bestSt !== active)) {
              bestS = s; bestTi = ti; bestSt = st;
            }
          }
        }
        if (!bestSt) break;
        connectDot(bestTi);
        sx = sx + (b.x - sx) * bestS; sy = sy + (b.y - sy) * bestS;
      }
    }
    /* Redraw the ink after a rebuild (Round 7, Fix A): the ink
       is a pure function of the connected dots, so there is
       nothing to remember or rescale — walk each stroke and
       lay the same straight segment between each pair of
       consecutive connected dots of the stroke, exactly as
       connectDot drew them. A connected dot with no connected
       neighbour in its stroke wears the lone marker dot (a
       stroke's first connection, before its second lands);
       under a segment the marker dot and the segment's round
       cap are the same circle, so nothing else needs one.
       (Multi-stroke pickup: pairs are direction-blind — a
       stroke traced backward lays the same segments — so the
       redraw is exact whichever end a stroke was started
       from.) */
    function redrawInk() {
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (var si = 0; si < strokes.length; si++) {
        var st = strokes[si], run = [];
        for (var n = st.a; n < st.b; n++) {
          if (dots[n].hit) run.push({ x: dots[n].x, y: dots[n].y });
          else if (run.length) { drawInkRun(run, widthFor(st)); run = []; }
        }
        if (run.length) drawInkRun(run, widthFor(st));
      }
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
      W = NW;
      canvas.width = W; canvas.height = W;
      guide.width = W; guide.height = W;
      /* THE MEASURED RATIO (defect fix, 2026-12-22): device px
         per CSS px, measured off the ink canvas's OWN displayed
         size — never assumed to be window.devicePixelRatio.
         Wherever the canvas is actually displayed at a different
         size than that assumption, geometry converted with dpr
         lands displaced and measures wrong; measuring the canvas
         itself puts the pointer exactly under the finger and the
         marker at exactly inkWidth CSS px, at any density. */
      var crect = canvas.getBoundingClientRect();
      k = crect.width > 0 ? W / crect.width : dpr;
      spacing = Math.max(9 * k, Math.min(20 * k, o.width * k * 0.9));
      tolPx = tolMult * spacing;
      /* Rasterize the glyph at the ghost's own computed font, then
         center the mask by the glyph's own ink box.
         SCALE LAW (defect fix, 2026-12-22): the canvas is sized in
         DEVICE pixels (W = CSS width × dpr) but the ghost's computed
         font-size is in CSS pixels, so the raster font must be
         multiplied by the same factor (W / rect.width). */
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
        /* SIZE FROM THE CANVAS (defect fix, 2026-12-22): the
           glyph's own ink box is scaled so its larger dimension
           fills 80% of the canvas and centred — the workbook
           letter is BIG, sized FROM the canvas. */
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
      /* MARK GUARANTEE (defect fix, 2026-12-24): the mark a glyph
         names — dagesh (U+05BC), shin dot (U+05C1), sin dot
         (U+05C2) — must not depend on the device font's raster.
         Some devices drop or wash out a combining mark when the
         glyph rasterizes; the mask then has no dot, so the child
         sees a dotless letter and has no dot to trace. The glyph
         STRING is the source of truth: soft forms (Vet, Khaf, Fe,
         Sin) carry no U+05BC/U+05C2, so they never get a mark. If
         the mask has no separate mark component, paint the dot
         into the mask RIGHT HERE — before the ghost tint is made
         and before the skeleton is sampled — so the faint letter
         and the trace dot come from the same repaired mask. Words
         (more than one base letter) are left alone; their marks
         belong to their own letters. */
      (function ensureMark() {
        var g = o.glyph || "";
        var wantDagesh = g.indexOf("\u05BC") >= 0;
        var wantShin = g.indexOf("\u05C1") >= 0;
        var wantSin = g.indexOf("\u05C2") >= 0;
        if (!wantDagesh && !wantShin && !wantSin) return;
        var bases = 0, ci;
        for (ci = 0; ci < g.length; ci++) { var uc = g.charCodeAt(ci); if (uc >= 0x05D0 && uc <= 0x05EA) bases++; }
        if (bases !== 1) return;
        /* ink components of the mask (8-connected, alpha > 110) */
        var N = W * W, seen = new Uint8Array(N), comps = [];
        var px, py, idx, ux, uy, dxx, dyy, nx, ny, stack, cur, c, nidx;
        for (py = 0; py < W; py++) for (px = 0; px < W; px++) {
          idx = py * W + px;
          if (seen[idx] || !opaque(px, py)) continue;
          stack = [idx]; seen[idx] = 1;
          c = { area: 0, minX: W, maxX: -1, minY: W, maxY: -1, sx: 0, sy: 0 };
          while (stack.length) {
            cur = stack.pop(); ux = cur % W; uy = (cur / W) | 0;
            c.area++; c.sx += ux; c.sy += uy;
            if (ux < c.minX) c.minX = ux; if (ux > c.maxX) c.maxX = ux;
            if (uy < c.minY) c.minY = uy; if (uy > c.maxY) c.maxY = uy;
            for (dyy = -1; dyy <= 1; dyy++) for (dxx = -1; dxx <= 1; dxx++) {
              nx = ux + dxx; ny = uy + dyy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= W) continue;
              nidx = ny * W + nx;
              if (!seen[nidx] && opaque(nx, ny)) { seen[nidx] = 1; stack.push(nidx); }
            }
          }
          c.cx = c.sx / c.area; c.cy = c.sy / c.area;
          comps.push(c);
        }
        if (!comps.length) return;
        comps.sort(function (a, b) { return b.area - a.area; });
        var main = comps[0];
        var ib = { minX: W, maxX: -1, minY: W, maxY: -1 };
        comps.forEach(function (q) {
          if (q.minX < ib.minX) ib.minX = q.minX; if (q.maxX > ib.maxX) ib.maxX = q.maxX;
          if (q.minY < ib.minY) ib.minY = q.minY; if (q.maxY > ib.maxY) ib.maxY = q.maxY;
        });
        var rad = Math.max(1.5, 0.045 * (ib.maxX - ib.minX + 1));
        /* Is the mark already in the mask as its own component? */
        var hasMark = false;
        for (ci = 1; ci < comps.length && !hasMark; ci++) {
          var q = comps[ci];
          if (q.area > main.area * 0.3) continue;
          if (wantDagesh) {
            if (q.cx >= main.minX && q.cx <= main.maxX && q.cy >= main.minY && q.cy <= main.maxY) hasMark = true;
          } else {
            if (q.cy < main.cy && (wantShin ? q.cx >= main.cx : q.cx <= main.cx)) hasMark = true;
          }
        }
        if (hasMark) return;
        var cx = main.cx, cy = main.cy;
        if (wantDagesh) {
          /* Enclosed background holes (a closed letter): flood the
             background from the border; what stays enclosed is a
             hole. The dot goes at the centroid of the hole nearest
             the ink-box centre. */
          var bg = new Uint8Array(N);
          for (idx = 0; idx < N; idx++) if (!opaque(idx % W, (idx / W) | 0)) bg[idx] = 1;
          var bst = [];
          var seed = function (i2) { if (bg[i2] === 1) { bg[i2] = 2; bst.push(i2); } };
          for (px = 0; px < W; px++) { seed(px); seed((W - 1) * W + px); }
          for (py = 0; py < W; py++) { seed(py * W); seed(py * W + W - 1); }
          while (bst.length) {
            cur = bst.pop(); ux = cur % W; uy = (cur / W) | 0;
            if (ux > 0) seed(cur - 1); if (ux < W - 1) seed(cur + 1);
            if (uy > 0) seed(cur - W); if (uy < W - 1) seed(cur + W);
          }
          var icx = (ib.minX + ib.maxX) / 2, icy = (ib.minY + ib.maxY) / 2;
          var best = null, bestD = Infinity, bseen = new Uint8Array(N);
          for (idx = 0; idx < N; idx++) {
            if (bg[idx] !== 1 || bseen[idx]) continue;
            bseen[idx] = 1; stack = [idx];
            var hc = { area: 0, sx: 0, sy: 0 };
            while (stack.length) {
              cur = stack.pop(); ux = cur % W; uy = (cur / W) | 0;
              hc.area++; hc.sx += ux; hc.sy += uy;
              if (ux > 0 && bg[cur - 1] === 1 && !bseen[cur - 1]) { bseen[cur - 1] = 1; stack.push(cur - 1); }
              if (ux < W - 1 && bg[cur + 1] === 1 && !bseen[cur + 1]) { bseen[cur + 1] = 1; stack.push(cur + 1); }
              if (uy > 0 && bg[cur - W] === 1 && !bseen[cur - W]) { bseen[cur - W] = 1; stack.push(cur - W); }
              if (uy < W - 1 && bg[cur + W] === 1 && !bseen[cur + W]) { bseen[cur + W] = 1; stack.push(cur + W); }
            }
            if (hc.area < 4) continue;
            var hcx = hc.sx / hc.area, hcy = hc.sy / hc.area;
            var hd = (hcx - icx) * (hcx - icx) + (hcy - icy) * (hcy - icy);
            if (hd < bestD) { bestD = hd; best = { x: hcx, y: hcy }; }
          }
          if (best) { cx = best.x; cy = best.y; }
          else {
            /* No enclosed hole (open letters such as Bet, Kaf,
               Pe): put the dot inside the letter's own box, near
               its centre, at the most open background point —
               clearance from ink minus a distance penalty from
               the box centre, so an open side never drags the
               dot out to the edge. */
            var dist = new Uint16Array(N);
            for (py = 0; py < W; py++) for (px = 0; px < W; px++) dist[py * W + px] = opaque(px, py) ? 0 : 60000;
            for (py = 1; py < W; py++) for (px = 1; px < W; px++) {
              idx = py * W + px; var dv = dist[idx];
              if (!dv) continue;
              var mv = Math.min(dist[idx - 1] + 3, dist[idx - W] + 3, dist[idx - W - 1] + 4);
              if (px < W - 1) mv = Math.min(mv, dist[idx - W + 1] + 4);
              if (mv < dv) dist[idx] = mv;
            }
            for (py = W - 2; py >= 0; py--) for (px = W - 2; px >= 0; px--) {
              idx = py * W + px; var dv2 = dist[idx];
              if (!dv2) continue;
              var mv2 = Math.min(dist[idx + 1] + 3, dist[idx + W] + 3, dist[idx + W + 1] + 4);
              if (px > 0) mv2 = Math.min(mv2, dist[idx + W - 1] + 4);
              if (mv2 < dv2) dist[idx] = mv2;
            }
            var acx = (main.minX + main.maxX) / 2, acy = main.minY + (main.maxY - main.minY) * 0.54;
            var bestScore = -Infinity, pick = { x: acx, y: acy };
            for (py = Math.max(1, main.minY); py <= Math.min(W - 2, main.maxY); py++) for (px = Math.max(1, main.minX); px <= Math.min(W - 2, main.maxX); px++) {
              idx = py * W + px;
              if (opaque(px, py)) continue;
              var score = dist[idx] - 6 * Math.hypot(px - acx, py - acy);
              if (score > bestScore) { bestScore = score; pick = { x: px, y: py }; }
            }
            cx = pick.x; cy = pick.y;
          }
        } else {
          /* Shin/sin dot: a separate dot above the right (shin) or
             left (sin) branch top of the letter. */
          var mainW = main.maxX - main.minX;
          var x0 = Math.round(wantShin ? main.minX + mainW * 0.62 : main.minX);
          var x1 = Math.round(wantShin ? main.maxX : main.minX + mainW * 0.38);
          var topY = W, bxSum = 0, bxN = 0;
          for (py = main.minY; py <= main.maxY && topY === W; py++) {
            for (px = x0; px <= x1; px++) {
              if (opaque(px, py)) { topY = py; bxSum += px; bxN++; }
            }
          }
          if (topY < W) {
            cx = bxSum / bxN;
            var r2 = rad;
            if (topY - r2 * 2.7 < 2) r2 = Math.max(1.5, (topY - 2) / 2.7);
            rad = r2;
            cy = topY - rad * 1.7;
          }
        }
        /* Paint the mark into the mask and refresh kd so the ghost
           tint and the skeleton sampling both see it. */
        kx.fillStyle = "#000";
        kx.beginPath(); kx.arc(cx, cy, rad, 0, Math.PI * 2); kx.fill();
        kd = kx.getImageData(0, 0, W, W).data;
      })();
      /* The faint letter (Round 6): the SAME mask, tinted warm
         gold-gray once per build and blitted under the dots on
         every guide pass. */
      ghostTint = null;
      if (maxX >= 0) {
        ghostTint = document.createElement("canvas");
        ghostTint.width = W; ghostTint.height = W;
        var tc = ghostTint.getContext("2d");
        tc.drawImage(mask, 0, 0);
        tc.globalCompositeOperation = "source-in";
        tc.fillStyle = "#d9c491";
        tc.fillRect(0, 0, W, W);
        tc.globalCompositeOperation = "source-over";
      }
      /* The centreline grid: one cell ≈ one CSS pixel, whatever
         the density — the skeleton lives at reading resolution,
         and its dots are sampled at the tracer's dot spacing. */
      var gw = Math.max(48, Math.min(360, Math.round(crect.width > 0 ? crect.width : rect.width)));
      var gh = gw;
      cell = W / gw;
      var bin = new Uint8Array(gw * gh);
      for (var gy2 = 0; gy2 < gh; gy2++) for (var gx2 = 0; gx2 < gw; gx2++) {
        var sx = Math.min(W - 1, Math.round((gx2 + 0.5) * cell));
        var sy = Math.min(W - 1, Math.round((gy2 + 0.5) * cell));
        if (opaque(sx, sy)) bin[gy2 * gw + gx2] = 1;
      }
      var rawDots = [];
      try { rawDots = skeletonPaths(bin, gw, gh, spacing / cell); } catch (e) { rawDots = []; }
      dots = rawDots.map(function (d) {
        return { x: (d.x + 0.5) * cell, y: (d.y + 0.5) * cell, seg: d.seg, segStart: d.segStart, hit: false };
      });
      path = dots.map(function (_, i) { return i; });
      for (var di = 0; di < dots.length; di++) dots[di].ord = di;
      /* STROKE BREAKS (junction fix, 2026-12-22): wherever the
         sequence steps farther than ~1.5 dot spacings, the walk
         jumped — a new component, a stranded fragment, the next
         arm of the letter. That step is a stroke boundary: the
         dot there starts a new stroke (it wears the start ring)
         and no ink ever crosses the gap (connectDot and
         redrawInk honour `brk`). */
      for (var bi2 = 1; bi2 < dots.length; bi2++) {
        var bdx = dots[bi2].x - dots[bi2 - 1].x, bdy = dots[bi2].y - dots[bi2 - 1].y;
        if (bdx * bdx + bdy * bdy > spacing * spacing * 2.25) { dots[bi2].brk = true; dots[bi2].segStart = true; }
      }
      /* The stroke partition (multi-stroke pickup, 2026-12-22):
         the dot ranges between the breaks. A stroke is the
         unit that starts, runs and finishes on its own — any
         untouched stroke may be started from either end (see
         tryConnectSeg) — so the traversal's order across
         strokes no longer decides what a finger can reach.
         Each dot learns its stroke's index here. */
      strokes = [];
      for (var si2 = 0; si2 < dots.length; si2++) {
        if (si2 === 0 || dots[si2].brk) strokes.push({ a: si2, b: si2 + 1, dir: 0, next: si2, got: 0, done: false });
        else strokes[strokes.length - 1].b = si2 + 1;
        dots[si2].stroke = strokes.length - 1;
      }
      /* FRAGMENT REPAIR + ORPHAN MARKS (Afrayim glyph verdicts,
         2026-12-28): the skeleton walk sometimes emits one branch
         in pieces — a pinched two-dot stretch, a peg on a branch
         tip, a detached foot — and it can miss a small separate
         mark altogether (a painted shin/sin dot the device font
         dropped: the dot stands in the mask, the walk emits no
         dot for it). The MASK is the ground truth for what
         belongs together: dots sharing one mask component are one
         piece of the letter; a component of its own is a mark.
         So: main-component fragments are merged back into the
         stroke they continue, bumps that add no territory are
         pruned, and a small mask component the walk produced no
         dot for gains its centroid as a one-dot stroke. Marks —
         components of their own — are never merged or pruned. */
      (function repairStrokes() {
        if (!dots.length || typeof bin === "undefined" || !bin) return;
        var compId = new Int32Array(gw * gh), i3;
        for (i3 = 0; i3 < compId.length; i3++) compId[i3] = -1;
        var comps = [], stack2, cur3, ux3, uy3, nx3, ny3, c3, ni3;
        for (i3 = 0; i3 < bin.length; i3++) {
          if (!bin[i3] || compId[i3] >= 0) continue;
          c3 = { area: 0, sx: 0, sy: 0, minX: gw, maxX: -1, minY: gh, maxY: -1 };
          stack2 = [i3]; compId[i3] = comps.length;
          while (stack2.length) {
            cur3 = stack2.pop(); ux3 = cur3 % gw; uy3 = (cur3 / gw) | 0;
            c3.area++; c3.sx += ux3; c3.sy += uy3;
            if (ux3 < c3.minX) c3.minX = ux3; if (ux3 > c3.maxX) c3.maxX = ux3;
            if (uy3 < c3.minY) c3.minY = uy3; if (uy3 > c3.maxY) c3.maxY = uy3;
            for (var dy3 = -1; dy3 <= 1; dy3++) for (var dx3 = -1; dx3 <= 1; dx3++) {
              nx3 = ux3 + dx3; ny3 = uy3 + dy3;
              if (nx3 < 0 || ny3 < 0 || nx3 >= gw || ny3 >= gh) continue;
              ni3 = ny3 * gw + nx3;
              if (bin[ni3] && compId[ni3] < 0) { compId[ni3] = comps.length; stack2.push(ni3); }
            }
          }
          comps.push(c3);
        }
        if (!comps.length) return;
        var mainComp = 0;
        comps.forEach(function (c4, ci4) { if (c4.area > comps[mainComp].area) mainComp = ci4; });
        function dotComp(d) {
          var cx3 = Math.min(gw - 1, Math.max(0, Math.floor(d.x / cell)));
          var cy3 = Math.min(gh - 1, Math.max(0, Math.floor(d.y / cell)));
          return compId[cy3 * gw + cx3];
        }
        function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
        var sts = strokes.map(function (st) {
          return { list: dots.slice(st.a, st.b), mark: false, dead: false, comps: [] };
        });
        var compStrokes = {};
        sts.forEach(function (s2, si4) {
          var seen = {};
          s2.list.forEach(function (d) { var cc = dotComp(d); if (cc >= 0) seen[cc] = true; });
          s2.comps = Object.keys(seen).map(Number);
          s2.comps.forEach(function (cc) { (compStrokes[cc] = compStrokes[cc] || []).push(si4); });
        });
        sts.forEach(function (s2) {
          s2.mark = s2.comps.length > 0 && s2.comps.every(function (cc) { return cc !== mainComp && compStrokes[cc].length === 1; });
        });
        /* Prune: a tiny main-component stroke whose every dot lies
           within the parent line's own ink adds nothing visible. */
        sts.forEach(function (s2, si4) {
          if (s2.mark || s2.list.length > 3) return;
          var covered = s2.list.every(function (d) {
            return sts.some(function (o2, oi) {
              return oi !== si4 && !o2.mark && !o2.dead && o2.list.some(function (od) { return dist(d, od) <= spacing; });
            });
          });
          if (covered) s2.dead = true;
        });
        /* Twig prune (Afrayim re-verification, 2026-12-28): a short
           fragment hanging off the MIDDLE of a long stroke — a side
           twig, like Ayin's thorn under the left arm's head (2 dots;
           root 28.2 from the nearest other dot, far dot 47.0, nearest
           stroke end 127.8). End-joining cannot reach it and coverage
           pruning misses its far dot. Test it against the parent
           stroke's LINE: the fragment is short, every dot lies within
           1.7 spacings of the line, and its root's projection is
           INTERIOR — more than 1.2 spacings of arc from both of the
           parent's ends. A fragment near a parent's END is a
           continuation (Pey Sofit's foot, Shin's tip serif) and is
           never pruned here. */
        function segDist(px, py, ax, ay, bx, by) {
          var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = 0;
          if (L2 > 0) t = ((px - ax) * dx + (py - ay) * dy) / L2;
          t = Math.max(0, Math.min(1, t));
          var ex = ax + t * dx - px, ey = ay + t * dy - py;
          return { d: Math.sqrt(ex * ex + ey * ey), t: t };
        }
        sts.forEach(function (TS, tix) {
          if (TS.dead || TS.mark || TS.list.length > 3) return;
          var mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
          TS.list.forEach(function (q) { mnx = Math.min(mnx, q.x); mxx = Math.max(mxx, q.x); mny = Math.min(mny, q.y); mxy = Math.max(mxy, q.y); });
          if (Math.max(mxx - mnx, mxy - mny) > 1.7 * spacing) return;
          sts.forEach(function (TP, tpx) {
            if (TS.dead || tpx === tix || TP.dead || TP.mark || TP.list.length < 6) return;
            var cum = [0];
            for (var ci2 = 1; ci2 < TP.list.length; ci2++) cum.push(cum[ci2 - 1] + dist(TP.list[ci2 - 1], TP.list[ci2]));
            var total = cum[cum.length - 1], okAll = true, rootArc = -1, rootD = 1e18;
            for (var di2 = 0; di2 < TS.list.length && okAll; di2++) {
              var q2 = TS.list[di2], bd = 1e18, ba = -1;
              for (var si5 = 1; si5 < TP.list.length; si5++) {
                var r = segDist(q2.x, q2.y, TP.list[si5 - 1].x, TP.list[si5 - 1].y, TP.list[si5].x, TP.list[si5].y);
                if (r.d < bd) { bd = r.d; ba = cum[si5 - 1] + r.t * (cum[si5] - cum[si5 - 1]); }
              }
              if (bd > 1.7 * spacing) { okAll = false; break; }
              if (bd < rootD) { rootD = bd; rootArc = ba; }
            }
            if (okAll && rootArc > 1.2 * spacing && (total - rootArc) > 1.2 * spacing) TS.dead = true;
          });
        });
        /* Merge: a small main-component fragment whose end nearly
           touches another main stroke's end continues it. */
        var joined = true, guard = 0;
        while (joined && guard++ < 60) {
          joined = false;
          for (var fi = 0; fi < sts.length && !joined; fi++) {
            var F = sts[fi];
            if (F.dead || F.mark || F.list.length > 8) continue;
            for (var pi2 = 0; pi2 < sts.length && !joined; pi2++) {
              if (pi2 === fi) continue;
              var P = sts[pi2];
              if (P.dead || P.mark) continue;
              var fE = [F.list[0], F.list[F.list.length - 1]], pE = [P.list[0], P.list[P.list.length - 1]], best = null;
              fE.forEach(function (fe, fei) { pE.forEach(function (pe, pei) {
                var dd = dist(fe, pe);
                if (dd <= spacing * 2.3 && (!best || dd < best.dd)) best = { dd: dd, fei: fei, pei: pei };
              }); });
              if (best) {
                var rev = F.list.slice().reverse();
                if (best.pei === 1) P.list = P.list.concat(best.fei === 0 ? F.list : rev);
                else P.list = (best.fei === 0 ? rev : F.list).concat(P.list);
                F.dead = true; joined = true;
              }
            }
          }
        }
        /* Orphan marks: a small component the walk gave no dot. */
        var compHasDot = {};
        sts.forEach(function (s2) { if (!s2.dead) s2.list.forEach(function (d) { var cc = dotComp(d); if (cc >= 0) compHasDot[cc] = true; }); });
        comps.forEach(function (c4, ci4) {
          if (ci4 === mainComp || compHasDot[ci4]) return;
          if (c4.area > Math.max(60, comps[mainComp].area * 0.04)) return;
          if (c4.maxX - c4.minX > gw * 0.25 || c4.maxY - c4.minY > gh * 0.25) return;
          sts.push({ list: [{ x: (c4.sx / c4.area + 0.5) * cell, y: (c4.sy / c4.area + 0.5) * cell, seg: -1, segStart: true, hit: false }], mark: true, dead: false, comps: [ci4] });
        });
        /* Rebuild the dot sequence and the stroke ranges. */
        var ndots = [];
        sts.forEach(function (s2) { if (!s2.dead) s2.list.forEach(function (d) { ndots.push(d); }); });
        if (ndots.length && ndots.length <= dots.length + comps.length) {
          dots = ndots;
          strokes = [];
          var pos = 0;
          sts.forEach(function (s2) {
            if (s2.dead || !s2.list.length) return;
            strokes.push({ a: pos, b: pos + s2.list.length, dir: 0, next: pos, got: 0, done: false, mark: !!s2.mark });
            s2.list.forEach(function (d, di4) {
              d.stroke = strokes.length - 1;
              d.brk = di4 === 0 && pos > 0;
              d.segStart = di4 === 0;
              d.ord = pos + di4;
            });
            pos += s2.list.length;
          });
          path = dots.map(function (_, i) { return i; });
        }
      })();
      /* Connections survive a rebuild by IDENTITY (the law from
         the coverage rounds, unchanged): connNorm remembers the
         connected dots in normalized coordinates, and a rebuilt
         dot is connected iff a remembered dot stood where it
         stands — within most of a dot spacing, since a rebuilt
         raster may sit a hair differently (above all when the
         webfont lands). connNorm is then re-seeded from the dots
         as they now stand. The ink is redrawn from the connected
         dots themselves — the canvas's old picture is never
         lifted or rescaled. */
      /* Restore, two routes. The usual rebuild (a resize, the
         same font landing again) reproduces the same dots in
         the same order: when the count matches and every dot
         stands where its predecessor stood (within 0.35
         spacings), the flags return BY INDEX — exact, no
         neighbour can be swept in. When the geometry genuinely
         moved (a different font drew the letter), the fallback
         is proximity — but ONE-TO-ONE: remembered connections
         and rebuilt dots are matched nearest-first and each
         side is claimed once, so a rebuild can lose a
         connection at a crowded junction but can never invent
         one. (The pre-Round-6 restore let one remembered dot
         mark every rebuilt dot within reach, and junctions
         inflated the count on every resize.) */
      var restoredByIndex = false;
      if (prevPos && prevFlags && prevPos.length === dots.length && dots.length) {
        restoredByIndex = true;
        for (var pi = 0; pi < dots.length; pi++) {
          var pdx2 = prevPos[pi].x * W - dots[pi].x, pdy2 = prevPos[pi].y * W - dots[pi].y;
          if (pdx2 * pdx2 + pdy2 * pdy2 > spacing * spacing * 0.12) { restoredByIndex = false; break; }
        }
        if (restoredByIndex) dots.forEach(function (d, di2) { d.hit = !!prevFlags[di2]; });
      }
      if (!restoredByIndex && connNorm.length) {
        var pairs = [];
        connNorm.forEach(function (c, ci) {
          dots.forEach(function (d, di3) {
            var ddx = c.x * W - d.x, ddy = c.y * W - d.y;
            pairs.push({ dd: ddx * ddx + ddy * ddy, ci: ci, di: di3 });
          });
        });
        pairs.sort(function (a, b) { return a.dd - b.dd; });
        var usedC = {}, usedD = {}, maxD2 = spacing * spacing * 0.72;
        for (var qi = 0; qi < pairs.length; qi++) {
          if (pairs[qi].dd > maxD2) break;
          if (usedC[pairs[qi].ci] || usedD[pairs[qi].di]) continue;
          usedC[pairs[qi].ci] = 1; usedD[pairs[qi].di] = 1;
          dots[pairs[qi].di].hit = true;
        }
      }
      connNorm = [];
      dots.forEach(function (d) { if (d.hit) connNorm.push({ x: d.x / W, y: d.y / W }); });
      /* Stroke states ride through the rebuild on the hit
         flags alone — direction included (deriveStrokeStates
         reads it back out of the run pattern). */
      /* The letter's own stroke thickness, measured from this
         build's mask: opaque area over centreline length. The
         faint guide line and the dark traced line share it —
         the same thickness, as designed — clamped so a thin or
         blobby glyph can never make the line silly. A stroke far
         smaller than the letter (a dagesh or a shin/sin mark)
         takes its own size instead, so the mark's guide is a
         mark-sized line, not a letter-sized blob. */
      var maskCells = 0;
      for (var mi = 0; mi < bin.length; mi++) maskCells += bin[mi];
      var pathLen = 0, si3, n3;
      for (si3 = 0; si3 < strokes.length; si3++) {
        for (n3 = strokes[si3].a + 1; n3 < strokes[si3].b; n3++) {
          pathLen += Math.hypot(dots[n3].x - dots[n3 - 1].x, dots[n3].y - dots[n3 - 1].y);
        }
      }
      if (maskCells > 0 && pathLen > 0) {
        strokeW = Math.max(spacing * 0.85, Math.min(spacing * 2.1, maskCells * cell * cell / pathLen));
        strokes.forEach(function (st) {
          var mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
          for (var n4 = st.a; n4 < st.b; n4++) {
            if (dots[n4].x < mnx) mnx = dots[n4].x; if (dots[n4].x > mxx) mxx = dots[n4].x;
            if (dots[n4].y < mny) mny = dots[n4].y; if (dots[n4].y > mxy) mxy = dots[n4].y;
          }
          st.w = st.mark ? Math.max(spacing * 0.45, Math.min(strokeW, Math.max(mxx - mnx, mxy - mny))) : strokeW;
        });
      }
      deriveStrokeStates();
      syncMemory();
      redrawInk();
      /* The DOM ghost is the font source only: once the engine
         has a dotted centreline (and its canvas-drawn faint
         letter), the ghost retires to transparent so the letter
         never shows twice in two places. If a glyph ever yields
         no path, the pale ghost stays as the fallback picture. */
      if (ghost.classList && ghost.classList.toggle) ghost.classList.toggle("dotted", dots.length > 0);
      else if (dots.length && ghost.classList) ghost.classList.add("dotted");
      drawDots();
      setReady(dots.length > 0 && frac() >= 1);
      ensureAnim();
      if (o.onProgress) o.onProgress(frac(), dotsLeft());
    }
    function point(e) {
      /* Pointer → canvas device px by the MEASURED ratio (the
         canvas's own backing size over its own displayed size),
         re-measured on every event: the connection lands exactly
         under the finger even if the display scaling changed
         since build(). */
      var rect = canvas.getBoundingClientRect();
      if (rect.width > 0) k = canvas.width / rect.width;
      return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
    }
    canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      if (canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (err) { } }
      drawing = true; last = point(e);
      tryConnectSeg(last, last);
      if (guideDirty) { guideDirty = false; refreshGuide(); } else ensureAnim();
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drawing || !last) return;
      /* Every movement is tested as a SEGMENT against the bead
         (tryConnectSeg, Fix B) — never sampled into a trail.
         Where the browser offers the event's coalesced sub-
         movements, each of those is a movement of its own, so
         the test follows the finger's real path around a bend
         instead of the chord between two delivered events. */
      var pts = null;
      if (e.getCoalescedEvents) {
        try {
          var cs = e.getCoalescedEvents();
          if (cs && cs.length) pts = cs.map(function (ce) { return point(ce); });
        } catch (err) { pts = null; }
      }
      if (!pts) pts = [point(e)];
      for (var i = 0; i < pts.length; i++) {
        tryConnectSeg(last, pts[i]);
        last = pts[i];
      }
      if (guideDirty) { guideDirty = false; refreshGuide(); }
    });
    function end() {
      if (drawing && o.onProgress) o.onProgress(frac(), dotsLeft());
      drawing = false; last = null;
      /* A rebuild deferred during the drag runs now, with the
         pointer up: connections ride through it on connNorm. */
      if (buildPending) { buildPending = false; build(); }
    }
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(function () { build(); }) : null;
    if (ro) ro.observe(wrap);
    build();
    /* If the page's fonts were still loading when the first build
       rasterized the glyph, rebuild once they land — build() keeps
       the child's connections by identity, so the redo is
       invisible in use. (A build that ran at zero width stays
       deferred to the ResizeObserver above, which fires when the
       wrap gains size.) */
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
        connNorm = [];
        prevPos = null; prevFlags = null;
        strokes.forEach(function (st) { st.dir = 0; st.next = st.a; st.got = 0; st.done = false; });
        active = null;
        /* The guide resets with the ink: no sparkles left hanging,
           and the light walks back to the start marker (drawDots
           finds it through beadPos, now the first dot). */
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
    /* The lesson trace: spacing basis 16, connection tolerance
       1.2 dot spacings. The INK is the solid dark line of Serg's
       2026-12-28 design (see makeTracer's strokeW note), here
       and in every worksheet. The light-up in the letter's own
       color (litColor) is separate and stays. */
    tracer = makeTracer({
      wrap: wrap, canvas: canvas, ghost: wrap.querySelector(".trace-ghost"),
      glyph: L.glyph, width: 16, inkWidth: 5, color: "rgba(79,70,60,0.88)", tol: 1.2, litColor: L.color,
      onReady: function (r) {
        if (r) {
          hint.textContent = "Beautiful tracing! 🌟 " + L.name + " lit up!";
          if (cb) cb.disabled = false;
          if (tracer) takeSnap(L, tracer);
        } else if (cb && !doneSet(L.order).has("trace")) cb.disabled = true;
      },
      onProgress: function (f, left) {
        if (f > 0.45 && f < 1) {
          hint.textContent = "So close! A little more of the line is still light — " +
            "cover it all and " + L.name + " lights up.";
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
      '<button type="button" class="btn ghost cert-close-btn">Close</button></div>' +
      '<p class="cert-print-lock-note" role="note">⭐ Printing is for paying members — <a href="membership.html">Member families</a> print certificates at home. 💛</p></div>';
    document.body.appendChild(m);
    m.addEventListener("click", function (ev) { if (ev.target === m) closeCert(); });
    m.querySelector(".cert-close-btn").addEventListener("click", closeCert);
    m.querySelector(".cert-print-btn").addEventListener("click", function () {
      /* Print gate (Serg, 2026-12-28): printing is a paying-member
         privilege, checked at the moment of printing — the owner or a
         live paid membership prints; everyone else sees the lock note,
         and the print CSS (body.cert-print-locked) keeps Ctrl+P behind
         the same gate. */
      function lock() {
        m.classList.add("cert-locked");
        document.body.classList.add("cert-print-locked");
      }
      if (!(window.BOLK && BOLK.canPrint)) { lock(); return; }
      BOLK.canPrint().then(function (ok) {
        if (ok) { document.body.classList.remove("cert-print-locked"); window.print(); }
        else { lock(); }
      }, lock);
    });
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
    /* Arm the Ctrl+P side of the print gate as the certificate opens. */
    if (window.BOLK && BOLK.canPrint) {
      BOLK.canPrint().then(function (ok) {
        document.body.classList.toggle("cert-print-locked", !ok);
        m.classList.toggle("cert-locked", !ok);
      }, function () { document.body.classList.add("cert-print-locked"); m.classList.add("cert-locked"); });
    } else {
      document.body.classList.add("cert-print-locked");
      m.classList.add("cert-locked");
    }
    var b = m.querySelector(".cert-close-btn");
    if (b) b.focus();
  }
  function closeCert() {
    if (!certModal) return;
    certModal.hidden = true;
    document.body.classList.remove("cert-open");
    document.body.classList.remove("cert-print-locked");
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
    function lead(key) { return clipUrl(key + ".mp3"); }
    function clip(L2, kind) { return clipUrl(L2.clips[kind]); }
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
        if (!window.BOLK_AUDIO || window.BOLK_AUDIO.teacherAllowed()) Menachem.quizAsk(r, qEl); /* asking by himself is his speech; tapping the question always works */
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
     escalate in what they ask — connection tolerance and
     choices — while the ink stays one thin marker line at every
     level (Round 6 ruling, 2026-12-22). Activities vary across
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
  /* The set escalation, in numbers (Round 6, 2026-12-22): the
     ink NEVER changes — one thin marker in every set, and every
     set requires connecting ALL of its dots (the Piece 5 `cover`
     shares are deleted with the coverage model). What tightens
     as the sets climb is `tol`, the connection tolerance in dot
     spacings (Set 1 widest → Set 3 tightest), while `w` remains
     each set's dot-spacing basis inside makeTracer — it draws
     nothing. */
  var SHEET_TRACE = {
    1: { w: 26, tol: 1.5, color: "rgba(79,70,60,0.88)" },
    2: { w: 15, tol: 1.25, color: "rgba(79,70,60,0.88)" },
    3: { w: 7, tol: 1.0, color: "rgba(79,70,60,0.88)" },
    4: { w: 5, tol: 1.0, color: "rgba(79,70,60,0.88)" }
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
      '<p class="sheets-sub">Three sets of seven sheets, all traced the same way — a soft line that turns dark as you cover it. Each set asks a little more of you. ' +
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
      if (hb && window.BOLK_AUDIO) hb.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(hb, clipUrl(L.clips.sound)); });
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
      if (hb2 && window.BOLK_AUDIO) hb2.addEventListener("click", function () { window.BOLK_AUDIO.clipToggle(hb2, clipUrl(target.clips.word)); });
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

  /* The worksheet trace runs on the lesson trace's ONE ink
     engine (makeTracer, Round 6 connect-the-dots) — this
     function's old private copy of the fit/pointer/ink code is
     deleted. What the set contributes is only its parameters:
     ghost text (the letter, its end-of-word shape, or its word),
     its dot-spacing basis and its connection tolerance — the ink
     itself never changes: one thin marker in every set, and a
     sheet counts only when every dot is connected. */
  function wireSheetTrace(spec, stage) {
    var T = SHEET_TRACE[spec.set] || SHEET_TRACE[2];
    var isWord = spec.type === "traceWord";
    var what = isWord ? "the word " + spec.L.wordTranslit : spec.L.name + (spec.finalForm ? " Sofit" : "");
    stage.innerHTML = '<div class="panel sheet-panel"><p class="sheet-title">' + (isWord ? "Trace the word ✏️" : "Trace " + what + " ✏️") + '</p>' +
      '<p class="sheets-sub">' + (spec.set <= 1 ? "Your line — trace right over it, nice and slow." : spec.set === 2 ? "Same line — stay right on it, all the way." : "Same line — trace it slow and careful, wins.") + '</p>' +
      '<div class="trace-wrap" id="sheetTraceWrap"><div class="trace-ghost hebrew' + (isWord ? ' sheet-ghost-word' : '') + '" lang="he" aria-hidden="true">' + spec.glyph + '</div>' +
      '<canvas data-draw id="sheetCanvas" role="img" aria-label="Tracing area for ' + what + '"></canvas></div>' +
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
      glyph: spec.glyph, width: T.w, inkWidth: 5, color: T.color, tol: T.tol, litColor: "#b8860b",
      onReady: function (r) {
        if (r) { hint.textContent = "Beautiful tracing! 🌟"; if (doneBtn) doneBtn.disabled = false; }
        else if (doneBtn) doneBtn.disabled = true;
      },
      onProgress: function (f, left) {
        if (f > 0.45 && f < 1) {
          hint.textContent = "So close! A little more of the line is still light…";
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

  /* Teacher switch (account panel / kid key refresh): update the active
     profile's teacher in memory and re-render the helper at once. */
  window.addEventListener("bolk-teacher-change", function (ev) {
    var d = (ev && ev.detail) || {};
    var k = d.key || (identity ? identity.key : "");
    if (d.teacher && k && store.profiles[k]) { store.profiles[k].teacher = d.teacher; save(); }
    if (d.teacher && identity && (!d.key || d.key === identity.key)) renderTeacher();
  });

  /* ---------- init ---------- */
  renderTeacher();
  /* The living teacher: the painted Menachem or Rebecca, in the card and
     with the child as she scrolls. Each teacher is a folder, made ready
     the first time a child of theirs is chosen; only one is ever seen. */
  var living = {};
  function summonHelper() {
    var who = teacherKey(), slot = document.getElementById("helperSlot");
    if (!window.BOLK_HELPER || !slot) return;
    Object.keys(living).forEach(function (k) { if (k !== who && living[k].show) living[k].show(false); });
    window.BOLK_theHelper = living[who] && living[who].show ? living[who] : null;
    if (window.BOLK_theHelper) { window.BOLK_theHelper.show(true); return; }
    if (living[who]) return;                                        /* on the way */
    living[who] = {};
    var dir = "teachers/" + who + "/", json = function (n) { return fetch(dir + n).then(function (r) { if (!r.ok) throw Error(n); return r.json(); }); };
    Promise.all([json("rig.json"), json("mouth.json")]).then(function (f) {
      living[who] = window.BOLK_HELPER.create({ slot: slot, master: document.getElementById("helperMaster"), tex: dir, rig: f[0], mouth: f[1], governor: window.BOLK_AUDIO, folder: "audio/" + who + "/", clear: "#bolkKidBar,#bolk-cover-bubble", top: 0 });
      living[who].show(false); summonHelper();
    }).catch(function () { delete living[who]; });
  }
  summonHelper();
  Menachem.init();
  applyAgeBand();
  renderPicker();
  syncWhenReady(0);
  renderSummary();
  renderPath();
  if (identity && window.BOLK_setYeshivaProfile) window.BOLK_setYeshivaProfile(identity.name, identity.birthDate);
})();
