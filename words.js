/* Book of Life Kids — website Words classroom (staircase step 2).
   Ports the Classroom space's Words classroom (client/src/wordlesson.tsx +
   client/src/audio.ts + the server rules in server/src/actions.ts) to the
   static page, in the same patterns as classroom.js:
   - the Vayechi week catalog (words-data.js): 17 words grouped
     Parasha / Prayer / Home, each with full nikkud, transliteration,
     meaning, syllables and letter sequence
   - 5–12 lane: a 5-beat lesson per word (Meet / Hear / Build / Read / Play)
   - 0–5 lane: parent-led sets of 3 words (Meet / Hear / Tap-the-word,
     with the parent's "Heard it" button)
   - the Friday Test (Fridays only, visitor's local time): 4 taught words,
     1 prior-week review word, 1 brand-new decode word; no failing, retakes
     allowed; the finish star is celebrated only after its save is verified
     in the stored ledger
   - Hear plays the site's own Moses-voice letter clips
     (audio/classroom/*.mp3) — the device speech voice is never used.
   - The word-hearing rule (mirrors the Classroom space): wherever a
     word is played for hearing/learning — the lesson header, the
     Hear beat, the Little Ones sets, and the syllable reader — the
     Hebrew word is read aloud, then ~750ms of quiet with nothing
     spoken in between, then the English translation in the same
     voice. Quiz/test prompts that play a word's letter parts (Play's
     hear round, the tap game, the Friday decode) stay parts-only,
     so the answer is never given away.
   - Speaker redesign (Piece 2, 2026-12-21): no Hear buttons and no
     private audio element — content itself is tap-to-hear (tap the
     word, a letter, a syllable; sweep to hear a span), all of it
     step lists through the governor (bolk-audio.js), whose voice
     switch governs this classroom too.
   Progress lives in a per-child word ledger (localStorage stand-in until
   the account wiring lands), keyed by the same name + birthdate identity
   as the Letters ledger (classroom.js), formerly seeded from the deleted migration seed's word
   baseline (verified zero for the family), and its stars join the same
   summary total the Letters classroom shows. Mastery mirrors the space:
   a word is mastered when a read / play / test answer is correct on two
   different days. */
"use strict";
(function () {
  var DATA = window.BOLK_WORDS_DATA;
  var BODY = document.getElementById("wordsBody");
  if (!DATA || !BODY) return;
  var WEEK = DATA.weeks[0];
  var ALL = WEEK.words;
  var DECODE = DATA.decodePool, REVIEW = DATA.reviewWords;
  var BEATS = DATA.beats, WBADGES = DATA.badges, SOURCES = DATA.sources;
  var BEAT_KEYS = BEATS.map(function (b) { return b.key; });
  var LETTERS = window.BOLK_CLASSROOM_DATA.letters;
  var LS_KEY = "bolkClassroomWords.v1";
  /* ONE clip resolver (2026-12-22, landed 2026-12-28): classroom.js's
     window.BOLK_clipUrl picks the active teacher's library. This file
     never builds a teacher path of its own. */
  function teacherClip(file) { return window.BOLK_clipUrl(file); }
  /* Little Ones set lines (2026-12-23): the welcome (little-1, the
     set's own words, little-2), the grown-ups note heading and the
     wrap-up heading. Menachem and Rebecca each have their own
     recordings; Moses has none, so his headings are plain text. */
  var LITTLE_NAMES = { menachem: "Menachem", rebecca: "Rebecca" };
  function littleTeacher() {
    return LITTLE_NAMES[typeof window.BOLK_teacherKey === "function" ? window.BOLK_teacherKey() : "menachem"] || "";
  }
  function littleClipSteps(kind, setWords) {
    if (!littleTeacher()) return [];
    if (kind === "intro") {
      /* little-1 ends "In this set, we meet" — the words complete it. */
      var steps = [{ url: teacherClip("little-1.mp3"), gapAfter: 200 }];
      setWords.forEach(function (w) {
        var said = wordSaidSteps(w);
        said[said.length - 1].gapAfter = 350;
        steps = steps.concat(said);
      });
      return steps.concat([{ url: teacherClip("little-2.mp3") }]);
    }
    if (kind === "note") return [{ url: teacherClip("note-heading.mp3") }];
    if (kind === "wrap") return [{ url: teacherClip("wrap-heading.mp3") }];
    return [];
  }

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function keyOf(name, birthDate) { return (name || "").trim().toLowerCase() + "|" + (birthDate || ""); }
  function profile() { return window.BOLK_getProfile ? window.BOLK_getProfile() : null; }
  function localToday() {
    var d = new Date();
    var mm = String(d.getMonth() + 1).padStart(2, "0");
    var dd = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mm + "-" + dd;
  }
  function isFriday() { return new Date().getDay() === 5; }
  function ageFromBirthDate(birthDate) {
    var birth = new Date(birthDate + "T00:00:00");
    var now = new Date();
    var age = now.getFullYear() - birth.getFullYear();
    var m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
    return age < 0 ? 0 : age;
  }
  /* The parent's chosen lane rules (Serg's switch rule, 2026-12-21):
     the lane saved on the child's record is the truth everywhere —
     the age guess only fills in when no lane was ever chosen. */
  function laneOf(birthDate) {
    var p = profile();
    if (p && p.lane) return p.lane === "0-5" ? "little" : "explorer";
    return ageFromBirthDate(birthDate) < 6 ? "little" : "explorer";
  }
  function wordById(id) {
    for (var i = 0; i < ALL.length; i++) if (ALL[i].id === id) return ALL[i];
    for (var j = 0; j < DECODE.length; j++) if (DECODE[j].id === id) return DECODE[j];
    for (var k = 0; k < REVIEW.length; k++) if (REVIEW[k].id === id) return REVIEW[k];
    return null;
  }
  function wordLetters(word) {
    var out = [];
    word.syllables.forEach(function (s) { s.letters.forEach(function (r) { out.push(r); }); });
    return out;
  }

  /* ---------- store (per-child word ledger) ---------- */
  /* Same privacy gate as the Classroom (2026-12-21): no verified
     session, no child data — the word ledger is wiped and memory-only. */
  var GUEST_LOCK = (typeof window !== "undefined" && window.BOLK_GUEST_LOCK) || false;
  var store = {};
  if (GUEST_LOCK) {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    store = { profiles: {} };
  } else {
    try { store = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch (e) { store = {}; }
    if (!store.profiles) store.profiles = {};
  }
  function saveStore() {
    if (GUEST_LOCK) return false; /* guests write nothing */
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(store));
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return false;
      JSON.parse(raw);
      return true;
    } catch (e) { return false; }
  }
  saveStore();
  function rec() {
    var p = profile();
    if (!p) return null;
    var key = keyOf(p.name, p.birthDate);
    if (!store.profiles[key]) store.profiles[key] = { name: p.name, birthDate: p.birthDate, rows: [], tests: [] };
    return store.profiles[key];
  }

  /* ---------- summary — the Classroom server's own rules ---------- */
  function summarize() {
    var p = profile();
    var lane = p ? laneOf(p.birthDate) : "explorer";
    var r = rec();
    var beatsByWord = {}, correctDatesByWord = {};
    if (r) r.rows.forEach(function (row) {
      (beatsByWord[row.w] = beatsByWord[row.w] || new Set()).add(row.b);
      if (row.c === 1 && (row.b === "read" || row.b === "play" || row.b === "test")) {
        (correctDatesByWord[row.w] = correctDatesByWord[row.w] || new Set()).add(row.d);
      }
    });
    function lessonComplete(id) {
      var beats = beatsByWord[id] || new Set();
      if (lane === "little") return beats.has("meet") && beats.has("hear") && beats.has("play");
      return BEAT_KEYS.every(function (b) { return beats.has(b); });
    }
    var perWord = ALL.map(function (w) {
      var cd = Array.from(correctDatesByWord[w.id] || []).sort();
      return {
        wordId: w.id,
        beats: Array.from(beatsByWord[w.id] || []),
        correctDates: cd,
        mastered: cd.length >= 2,
        lessonComplete: lessonComplete(w.id)
      };
    });
    var starKeys = new Set();
    if (lane === "explorer") {
      perWord.forEach(function (pw) { if (pw.lessonComplete) starKeys.add("word:" + pw.wordId); });
    } else {
      for (var i = 0; i < ALL.length; i += 3) {
        var chunk = ALL.slice(i, i + 3);
        if (chunk.every(function (w) { return lessonComplete(w.id); })) starKeys.add("set:" + WEEK.weekSlug + ":" + (i / 3));
      }
    }
    var tests = r ? r.tests.filter(function (t) { return t.week === WEEK.weekSlug; }) : [];
    tests.forEach(function (t) { starKeys.add("test:" + t.week + ":" + t.d); });
    var wordsCompleted = perWord.filter(function (pw) { return pw.lessonComplete; }).length;
    var masteredWords = perWord.filter(function (pw) { return pw.mastered; }).map(function (pw) { return pw.wordId; });
    var setsCompleted = 0;
    for (var s2 = 0; s2 < ALL.length; s2 += 3) {
      if (ALL.slice(s2, s2 + 3).every(function (w) { return lessonComplete(w.id); })) setsCompleted++;
    }
    var buildCount = ALL.filter(function (w) { return (beatsByWord[w.id] || new Set()).has("build"); }).length;
    var badges = [];
    if (wordsCompleted >= 1) badges.push("first-word");
    if (buildCount >= 5) badges.push("word-builder");
    if (masteredWords.length >= 1) badges.push("two-day-master");
    if (tests.length >= 1) badges.push("friday-finisher");
    if (wordsCompleted >= ALL.length) badges.push("word-collector");
    return {
      lane: lane, perWord: perWord, wordStars: starKeys.size, wordsCompleted: wordsCompleted,
      masteredWords: masteredWords, setsCompleted: setsCompleted, testsCount: tests.length, badges: badges
    };
  }
  function entryFor(wordId, sum) {
    var s = sum || summarize();
    for (var i = 0; i < s.perWord.length; i++) if (s.perWord[i].wordId === wordId) return s.perWord[i];
    return null;
  }
  function beatSet(e) { return new Set(e ? e.beats : []); }

  /* ---------- completion (mirrors completewordactivity) ---------- */
  var lastNewBadges = [];
  function completeWord(args) {
    if (window.BOLK_menachem && (args.beat === "read" || args.beat === "play" || args.beat === "test") && typeof args.correct === "boolean") {
      var wObj = null;
      try { wObj = ALL.find(function (x) { return x.id === args.wordId; }); } catch (e) {}
      try { window.BOLK_menachem("word", { correct: args.correct, word: wObj ? (wObj.translit || "") : "" }); } catch (e) {}
    }
    if (args.beat === "test" && args.wordId === "friday-test") return finishTestSave(args);
    var r = rec();
    if (!r) return Promise.resolve(false);
    var before = summarize().badges;
    var today = localToday();
    var needsCorrect = args.beat === "read" || args.beat === "play" || args.beat === "test";
    var existing = null;
    r.rows.forEach(function (row) {
      if (row.w === args.wordId && row.b === args.beat && row.d === today) existing = row;
    });
    if (existing) {
      /* A correct answer is never overwritten by a later wrong one. */
      if (needsCorrect && args.correct && existing.c !== 1) existing.c = 1;
    } else {
      /* Guest preview funnel (2026-12-21): a new Words row checks the
         guest's preview window (HOURS, Serg's ruling); past the
         window the row is not written and the pop-up explains why. */
      if (window.BOLK_GUEST && !window.BOLK_GUEST.spend()) return Promise.resolve(false);
      r.rows.push({ w: args.wordId, b: args.beat, d: today, c: needsCorrect ? (args.correct ? 1 : 0) : null });
    }
    var saved = saveStore();
    if (saved) {
      var after = summarize().badges;
      lastNewBadges = after.filter(function (k) { return before.indexOf(k) === -1; });
      if (window.BOLK_refreshSummary) window.BOLK_refreshSummary();
      var finalRow = null;
      r.rows.forEach(function (row) { if (row.w === args.wordId && row.b === args.beat && row.d === today) finalRow = row; });
      if (finalRow) wPush([{ item: wRowItem(finalRow), done_on: today }]);
    }
    return Promise.resolve(saved);
  }
  /* The Friday-test finish: the celebration is shown only after the test
     row is verified present in the stored ledger. */
  function finishTestSave(args) {
    var r = rec();
    if (!r) return Promise.resolve(false);
    var before = summarize().badges;
    var today = localToday();
    var found = null;
    r.tests.forEach(function (t) { if (t.week === args.weekSlug && t.d === today) found = t; });
    if (found) { found.decode = args.decodeWordId; found.passed = !!args.correct; }
    else r.tests.push({ week: args.weekSlug, d: today, decode: args.decodeWordId, passed: !!args.correct });
    var saved = saveStore();
    if (saved) {
      try {
        var parsed = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
        var p = profile();
        var savedRec = p && parsed.profiles ? parsed.profiles[keyOf(p.name, p.birthDate)] : null;
        saved = !!(savedRec && savedRec.tests.some(function (t) { return t.week === args.weekSlug && t.d === today; }));
      } catch (e) { saved = false; }
    }
    if (saved) {
      var after = summarize().badges;
      lastNewBadges = after.filter(function (k) { return before.indexOf(k) === -1; });
      if (window.BOLK_refreshSummary) window.BOLK_refreshSummary();
      var finalTest = null;
      r.tests.forEach(function (t) { if (t.week === args.weekSlug && t.d === today) finalTest = t; });
      if (finalTest) wPush([{ item: wTestItem(finalTest), done_on: today }]);
    }
    return Promise.resolve(saved);
  }

  /* ---------- audio — recorded clips only, through the governor ----------
     SPEAKER REDESIGN (Piece 2, 2026-12-21): this classroom no longer
     owns an audio element and has no Hear buttons. Every sound is a
     step list [{url, gapAfter, fallbackUrl}] played by the
     governor's playSeq (bolk-audio.js): one voice at a time
     site-wide, the teacher's voice switch governing — switch off =
     total silence, enforced at the governor's gate — and the tapped
     surface itself glows while it sounds; tapping it again stops
     it. The device speech voice is never used. */
  var audioEpoch = 0;
  function stopAudio() {
    audioEpoch++;
    if (window.BOLK_AUDIO) window.BOLK_AUDIO.stopAll();
  }
  /* The voice switch closing silences this classroom mid-chain. */
  var SEQ_KEY = "words:seq";
  function runSteps(steps, hooks) {
    if (!window.BOLK_AUDIO) return Promise.resolve(false);
    return window.BOLK_AUDIO.playSeq(SEQ_KEY, null, steps, hooks || {});
  }
  /* Tap-to-hear toggle: tap a surface to hear its steps; tap the
     SAME surface while it sounds and it stops at once. onDone runs
     only when the steps finish on their own. Returns the playSeq
     promise so Hear registration can tell when a flow ended. */
  function wToggle(el, steps, onDone, hooks) {
    if (!window.BOLK_AUDIO || !steps || !steps.length) return Promise.resolve(false);
    if (window.BOLK_AUDIO.isCurrent(SEQ_KEY, el)) {
      window.BOLK_AUDIO.stopCurrent();
      return Promise.resolve(false);
    }
    audioEpoch++;
    return window.BOLK_AUDIO.playSeq(SEQ_KEY, el, steps, hooks || {}).then(function (done) {
      if (done && onDone) onDone();
      return done;
    });
  }
  /* Registration help for the Hear step (2026-12-22): playSeq calls
     shouldContinue() just before every next step and once more after
     the final step finishes. That tells us which steps completed
     without touching the governor. A stopped or failed step is not
     marked. */
  function stepDoneHooks(steps, onDoneStep) {
    var last = -1, failed = -1;
    return {
      onStep: function (i) { last = i; },
      onStepError: function (i) { failed = i; },
      shouldContinue: function () {
        if (last >= 0) {
          var idx = last; last = -1;
          if (idx !== failed) { try { onDoneStep(steps[idx], idx); } catch (e) {} }
          failed = -1;
        }
        return true;
      }
    };
  }
  function clipUrl(ref, kind, form) {
    var letter = LETTERS[ref.order - 1];
    var nn = String(ref.order).padStart(2, "0");
    var slug = letter.name.toLowerCase();
    /* The soft form of a Beged-Kefet letter (Vet, Khaf, Fey — and Sin
       for Shin) has its own recording: <nn>-<slug>-soft-sound.mp3.
       Serg's catch, 2026-12-21: Berachah's Kaf has no dot, so it must
       sound "khah" — the base clip (the dotted "Ka") is wrong there. */
    if (kind === "sound" && form === "soft" && !ref.sofit) {
      return teacherClip(nn + "-" + slug + "-soft-sound.mp3");
    }
    return teacherClip(nn + "-" + slug + (ref.sofit ? "-sofit-" : "-") + kind + ".mp3");
  }
  /* Which form does this letter take in THIS syllable? The pointed
     syllable text carries the truth: pair its grapheme clusters with
     the letter refs in reading order, then read the marks — no dot
     (dagesh) on Bet/Kaf/Pe means the soft sound; a left dot on Shin
     means Sin. Sofit forms are already soft by nature and route to
     their own clips. */
  var FORM_ORDERS = { 2: true, 11: true, 17: true, 21: true };
  function syllableForms(syl) {
    var clusters = hebrewGraphemes(syl.hebrew || "");
    return (syl.letters || []).map(function (ref, i) {
      if (!FORM_ORDERS[ref.order] || ref.sofit) return null;
      var c = clusters[i] || "";
      if (ref.order === 21) return c.indexOf("ׂ") >= 0 ? "soft" : "hard";
      return c.indexOf("ּ") >= 0 ? "hard" : "soft";
    });
  }
  /* One letter's sound as a step, in the form this syllable needs.
     A soft step carries the base sound as its fallbackUrl: if the
     soft recording is not on the site yet, the governor plays the
     base sound rather than leaving a silent hole in the word. */
  function soundStep(ref, form, gapAfter) {
    if (form === "soft") {
      return { url: clipUrl(ref, "sound", "soft"), fallbackUrl: clipUrl(ref, "sound", null), gapAfter: gapAfter };
    }
    return { url: clipUrl(ref, "sound", null), gapAfter: gapAfter };
  }
  /* Play a letter's sound in the form this syllable needs (tile
     taps, read-along taps — fire-and-forget through the governor). */
  function playSound(ref, form) {
    return runSteps([soundStep(ref, form, 0)]);
  }
  /* Walk a word's letters WITH their syllables, so every letter keeps
     the form its own syllable gives it. fn(ref, form) per letter. */
  function eachLetterForm(word, fn) {
    (word.syllables || []).forEach(function (syl) {
      var forms = syllableForms(syl);
      (syl.letters || []).forEach(function (ref, i) { fn(ref, forms[i]); });
    });
  }
  /* The quiet pause between a word and its English translation:
     about three quarters of a second of silence, nothing spoken. */
  var MEANING_PAUSE_MS = 750;
  function wordSaidUrl(word) {
    /* The site's own whole-word recording where one exists (Aba, Bayit,
       Gamal, Delet); otherwise the word-<id>.mp3 clip shared with the
       Classroom space. */
    return teacherClip(word.wordClip ? word.wordClip : "word-" + word.id + ".mp3");
  }
  function meaningUrl(word) { return teacherClip("meaning-" + word.id + ".mp3"); }
  /* The owner's word-hearing rule, as step lists: the Hebrew word
     read aloud, then the quiet pause, then the English translation
     spoken in the same voice — nothing in between (no "means", no
     extra words). The letter chains walk the word's letters WITH
     their syllables, so every letter keeps the form its own
     syllable gives it. */
  function wordSaidSteps(word) {
    return [
      { url: wordSaidUrl(word), gapAfter: MEANING_PAUSE_MS },
      { url: meaningUrl(word) }
    ];
  }
  function playWordSaid(word) { return runSteps(wordSaidSteps(word)); }
  /* Name + sound for every letter of the word, in reading order. */
  function letterSteps(word) {
    var steps = [], li = 0;
    eachLetterForm(word, function (ref, form) {
      steps.push({ url: clipUrl(ref, "name"), gapAfter: 120 });
      var snd = soundStep(ref, form, 160);
      snd._hearLetter = li++;
      steps.push(snd);
    });
    return steps;
  }
  function wordHearSteps(word) {
    var said = wordSaidSteps(word);
    if (said[0]) said[0]._hearWord = true;
    return letterSteps(word)
      .concat([{ url: null, gapAfter: 200 }])
      .concat(said);
  }
  function syllableSteps(word, syllableIndex) {
    var syllable = word.syllables[syllableIndex];
    if (!syllable) return [];
    var forms = syllableForms(syllable);
    var steps = [];
    syllable.letters.forEach(function (ref, i) {
      steps.push(soundStep(ref, forms[i], 120));
    });
    return steps;
  }
  function playSyllableSounds(word, syllableIndex) {
    return runSteps(syllableSteps(word, syllableIndex));
  }
  function wordPartsSteps(word) { return letterSteps(word); }

  /* ---------- shared pieces ---------- */
  function glyphForRef(ref) {
    var letter = LETTERS[ref.order - 1];
    return ref.sofit ? (letter.finalGlyph || letter.glyph) : letter.glyph;
  }
  function letterName(ref) {
    var letter = LETTERS[ref.order - 1];
    return letter.name + (ref.sofit ? " Sofit" : "");
  }
  function hebrewGraphemes(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      var code = ch.codePointAt(0) || 0;
      var isMark = code >= 0x0591 && code <= 0x05c7;
      if (isMark && out.length > 0) out[out.length - 1] += ch;
      else out.push(ch);
    }
    return out;
  }
  function tileChunks(word) {
    var out = [];
    word.syllables.forEach(function (syl) {
      var graphemes = hebrewGraphemes(syl.hebrew);
      if (graphemes.length === syl.letters.length) {
        syl.letters.forEach(function (ref, i) { out.push({ chunk: graphemes[i] || glyphForRef(ref), ref: ref }); });
      } else {
        syl.letters.forEach(function (ref) { out.push({ chunk: glyphForRef(ref), ref: ref }); });
      }
    });
    return out;
  }
  function deterministicOrder(items, seed) {
    return items.map(function (item, i) { return { item: item, key: ((i + 1) * 2654435761 + seed * 97) % 1009 }; })
      .sort(function (a, b) { return a.key - b.key; })
      .map(function (x) { return x.item; });
  }
  function optionsFor(target, pool, seed) {
    var others = pool.filter(function (w) { return w.id !== target.id; });
    var start = Math.abs(seed) % Math.max(others.length, 1);
    var picks = [];
    for (var i = 0; i < others.length && picks.length < 2; i++) {
      var candidate = others[(start + i) % others.length];
      if (candidate) picks.push(candidate);
    }
    return deterministicOrder([target].concat(picks), seed + target.id.length);
  }
  function doneBanner(label) { return '<p class="donebanner" role="status">⭐ ' + label + "</p>"; }
  function completeBtnHTML(label, disabled) {
    return '<button type="button" class="btn accent completebtn" data-wcomplete="1"' + (disabled ? " disabled" : "") + ">" + label + "</button>";
  }
  function badgeBannerHTML() {
    if (!lastNewBadges.length) return "";
    return '<div class="newbadge" role="status">🎉 New badge' + (lastNewBadges.length > 1 ? "s" : "") + " earned: " +
      lastNewBadges.map(function (k) { return WBADGES[k].icon + " " + WBADGES[k].name; }).join(", ") + "!</div>";
  }
  function stateChip(e) {
    if (!e || (e.beats.length === 0 && e.correctDates.length === 0)) return '<span class="w-chip none">Not started</span>';
    if (e.mastered) return '<span class="w-chip mastered">🏅 Mastered — two days! (' + e.correctDates.length + " days)</span>";
    var beatsCount = e.beats.filter(function (b) { return b !== "test"; }).length;
    return '<span class="w-chip learning">Learning · ' + beatsCount + "/5 beats" +
      (e.correctDates.length > 0 ? " · " + e.correctDates.length + " day" + (e.correctDates.length > 1 ? "s" : "") : "") + "</span>";
  }

  /* Build the word from its letter tiles — the engine's TileBuilder
     behavior (ported 2026-12-21): tiles shuffled fresh each visit;
     drag a tile (it follows the finger) or tap it; a tile is
     accepted ONLY as the next chunk in reading order, and an
     accepted tile plays that letter's sound in the form this word
     gives it. A wrong tile is never placed (gentle shake). Two
     misses in a row at the same spot and Menachem's lantern lights
     the needed tile — he never places it for her. When the word is
     whole it acts out its meaning: it celebrates, reads itself
     aloud, and says what it means; the beat records ~1.1s later. */
  function chunkForm(ref, chunk) {
    if (!FORM_ORDERS[ref.order] || ref.sofit) return null;
    if (ref.order === 21) return (chunk || "").indexOf("ׂ") >= 0 ? "soft" : "hard";
    return (chunk || "").indexOf("ּ") >= 0 ? "hard" : "soft";
  }
  function mountTileBuilder(elm, word, onDone) {
    var chunks = tileChunks(word);
    var ordered = chunks.map(function (c, i) { return { chunk: c.chunk, ref: c.ref, id: i }; });
    var tiles = ordered.slice();
    for (var i = tiles.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = tiles[i]; tiles[i] = tiles[j]; tiles[j] = t;
    }
    if (tiles.length > 1 && tiles.every(function (t2, i2) { return t2.id === i2; })) {
      tiles = tiles.slice(1).concat([tiles[0]]);
    }
    var picked = [], wrongId = null, done = false;
    var consecMisses = 0, lantern = false, suppressClickUntil = 0;
    function render() {
      var assembled = picked.map(function (id) { return chunks[id].chunk; }).join("");
      var h = '<div class="w-assembled" aria-live="polite" aria-label="Building the word ' + word.translit + '">';
      h += picked.length === 0
        ? '<span class="w-dim-note">Drag or tap the letters in reading order…</span>'
        : '<span class="hebrew w-assembled-word' + (done ? " actout" : "") + '" dir="rtl" lang="he">' + assembled + "</span>";
      h += '</div><div class="w-tiles" dir="rtl">';
      tiles.forEach(function (tile) {
        var used = picked.indexOf(tile.id) !== -1;
        h += '<button type="button" class="w-tile' + (used ? " used" : "") + (wrongId === tile.id ? " wrong" : "") +
          (lantern && tile.id === picked.length ? " lantern" : "") +
          '" data-tile="' + tile.id + '"' + (used ? " disabled" : "") +
          ' aria-label="Letter tile ' + letterName(tile.ref) + '">' +
          '<span class="hebrew w-tile-glyph">' + tile.chunk + '</span>' +
          '<span class="w-tile-name">' + letterName(tile.ref) + "</span></button>";
      });
      h += "</div>";
      if (done) h += doneBanner("You built " + word.translit + "!");
      else if (lantern) h += '<p class="w-note" role="status">Menachem is lighting the tile you need ✨ — you place it!</p>';
      else if (wrongId !== null) h += '<p class="w-note" role="status">Not that one yet — look at the word and try the next letter.</p>';
      elm.innerHTML = h;
      elm.querySelectorAll("[data-tile]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (Date.now() < suppressClickUntil) return;
          tap(Number(btn.getAttribute("data-tile")));
        });
        wireTileDrag(btn);
      });
    }
    function wireTileDrag(btn) {
      var drag = null;
      btn.addEventListener("pointerdown", function (ev) {
        if (done) return;
        drag = { x0: ev.clientX, y0: ev.clientY, clone: null, id: Number(btn.getAttribute("data-tile")) };
        try { btn.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      btn.addEventListener("pointermove", function (ev) {
        if (!drag) return;
        if (!drag.clone && Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) > 10) {
          drag.clone = document.createElement("div");
          drag.clone.className = "w-drag";
          drag.clone.innerHTML = btn.innerHTML;
          document.body.appendChild(drag.clone);
        }
        if (drag.clone) { drag.clone.style.left = ev.clientX + "px"; drag.clone.style.top = ev.clientY + "px"; }
      });
      function endDrag(ev) {
        if (!drag) return;
        var wasDrag = !!drag.clone;
        if (drag.clone) drag.clone.remove();
        var id = drag.id;
        drag = null;
        if (wasDrag) {
          suppressClickUntil = Date.now() + 350;
          tap(id);
        }
      }
      btn.addEventListener("pointerup", endDrag);
      btn.addEventListener("pointercancel", function () { if (drag && drag.clone) drag.clone.remove(); drag = null; });
    }
    function tap(tileId) {
      if (done || picked.indexOf(tileId) !== -1) return;
      if (tileId === picked.length) {
        picked.push(tileId);
        consecMisses = 0;
        lantern = false;
        var c = chunks[tileId];
        try { playSound(c.ref, chunkForm(c.ref, c.chunk)); } catch (e) {}
        if (picked.length === chunks.length) {
          done = true;
          render();
          try { playWordSaid(word); } catch (e) {}
          setTimeout(onDone, 1100);
          return;
        }
        render();
      } else {
        wrongId = tileId;
        consecMisses++;
        if (consecMisses >= 2 && !lantern) {
          lantern = true;
          if (window.BOLK_menachem) window.BOLK_menachem("word", { correct: false, word: word.translit });
        }
        render();
        setTimeout(function () { wrongId = null; if (!done) render(); }, 450);
      }
    }
    render();
  }

  /* Shows a word syllable by syllable. Tap-to-hear (Piece 2): there
     is no play button — tap a syllable to hear its sounds, or sweep
     across the syllables to hear the swept span in order. The whole
     word (and its meaning) lives on the word itself, above. */
  function syllableReaderHTML(word) {
    var h = '<div class="w-sylrow" dir="rtl">';
    word.syllables.forEach(function (syl, i) {
      h += '<div class="w-syl" data-syl="' + i + '"><span class="hebrew w-syl-he" lang="he">' + syl.hebrew + '</span><span class="w-syl-tr">' + syl.translit + "</span></div>";
    });
    h += '</div><p class="w-dim-note">Tap a syllable to hear it — or sweep across them.</p>';
    return h;
  }
  function wireSyllableReader(container, word, onHeard) {
    if (!container) return;
    var row = container.querySelector(".w-sylrow");
    if (!row) return;
    row.querySelectorAll(".w-syl").forEach(function (elm) {
      var idx = Number(elm.getAttribute("data-syl"));
      if (!word.syllables[idx]) return;
      elm.classList.add("taphear");
      elm.setAttribute("role", "button");
      elm.setAttribute("tabindex", "0");
      elm.setAttribute("aria-label", "Hear the syllable " + word.syllables[idx].translit);
      elm.addEventListener("click", function () {
        if (window.BOLK_AUDIO && window.BOLK_AUDIO.wasDrag(row)) return;
        wToggle(elm, syllableSteps(word, idx), onHeard || null);
      });
      elm.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wToggle(elm, syllableSteps(word, idx), onHeard || null); }
      });
    });
    /* Drag-to-hear: sweep the syllables, hear the span in order. */
    if (window.BOLK_AUDIO && window.BOLK_AUDIO.dragHear) {
      window.BOLK_AUDIO.dragHear(row, ".w-syl", function (elms) {
        var steps = [];
        elms.forEach(function (elm) {
          steps = steps.concat(syllableSteps(word, Number(elm.getAttribute("data-syl"))));
        });
        if (steps.length) runSteps(steps).then(function (done) { if (done && onHeard) onHeard(); });
      });
    }
  }

  /* ---------- view state ---------- */
  var view = { name: "home" };
  var wordTab = "meet";
  /* Set when the child navigates INTO the Hear beat: the teacher
     reads the word's flow once on arrival (Piece 2 — he reads the
     flow automatically when the voice switch is on). */
  var pendingAutoHear = false;
  function scrollToWords() {
    var s = el("wordsSection");
    if (s) s.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function goHome() {
    view = { name: "home" };
    lastNewBadges = [];
    stopAudio();
    renderHome();
  }
  function render() {
    if (view.name === "word") renderWord();
    else if (view.name === "set") renderSet();
    else if (view.name === "test") renderTest();
    else renderHome();
  }

  /* ---------- Words home ---------- */
  function groupsHTML(entryMap, lane) {
    var h = "";
    ["parsha", "prayer", "home"].forEach(function (src) {
      var meta = SOURCES[src];
      h += '<section aria-label="' + meta.label + ' words" class="w-group"><h3 class="w-grouptitle">' + meta.icon + " " + meta.label + ' Words</h3><div class="w-wordgrid">';
      ALL.filter(function (w) { return w.source === src; }).forEach(function (w) {
        var e = entryMap ? entryMap[w.id] : null;
        var inner = '<span class="hebrew w-word-he" dir="rtl" lang="he">' + w.hebrew + "</span>" +
          '<span class="w-word-tr">' + w.translit + "</span>" +
          '<span class="w-word-mean">' + w.meaning + "</span>" +
          '<span class="w-chipwrap">' + stateChip(e) + "</span>" +
          (e && e.lessonComplete ? '<span class="w-lessondone">⭐ lesson done</span>' : "");
        if (lane === "explorer") {
          h += '<button type="button" class="w-wordcard" data-word="' + w.id + '" aria-label="Open the word ' + w.translit + ", " + w.meaning + '">' + inner + "</button>";
        } else {
          h += '<div class="w-wordcard">' + inner + "</div>";
        }
      });
      h += "</div></section>";
    });
    return h;
  }
  function setsHTML(entryMap) {
    var h = '<section aria-label="Word sets of three"><div class="w-setgrid">';
    for (var i = 0; i < ALL.length; i += 3) {
      var setWords = ALL.slice(i, i + 3);
      var setIndex = i / 3;
      var doneCount = setWords.filter(function (w) {
        var e = entryMap[w.id];
        return e && e.beats.indexOf("meet") !== -1 && e.beats.indexOf("hear") !== -1 && e.beats.indexOf("play") !== -1;
      }).length;
      var complete = doneCount === setWords.length;
      h += '<button type="button" class="w-setcard" data-set="' + setIndex + '" aria-label="Set ' + (setIndex + 1) + ": " +
        setWords.map(function (w) { return w.translit; }).join(", ") + (complete ? ", finished" : "") + '">' +
        '<span class="w-settop"><span class="w-setname">Set ' + (setIndex + 1) + "</span><span>" +
        (complete ? "⭐ Set star earned!" : doneCount + "/" + setWords.length + " words") + "</span></span>" +
        '<span class="w-setwords">' + setWords.map(function (w) {
          return '<span class="w-wordchip"><span class="hebrew" lang="he">' + w.hebrew + "</span> " + w.translit + "</span>";
        }).join("") + "</span></button>";
    }
    return h + "</div></section>";
  }
  function renderHome() {
    var p = profile();
    var h = "";
    if (!p) {
      if (GUEST_LOCK) {
        h += '<div class="card w-nudge"><p style="font-weight:800;font-size:1.1rem">🔑 Log in to start Words</p>' +
          '<p style="color:var(--dim)">Words keeps each child\'s own word stars — log in (top corner) to open your child\'s Words. You can look around the letters freely.</p></div>';
      } else {
        h += '<div class="card w-nudge"><p style="font-weight:800;font-size:1.1rem">Pick a child above to start Words</p>' +
          '<p style="color:var(--dim)">Add the child\'s name and birthdate in "Who is learning?" — word stars save under the right child, in the same star jar as the letters.</p></div>';
      }
      if (isFriday()) {
        h += '<button type="button" class="w-friday" id="wOpenTest">🕯️ It\'s Friday! Take the Friday Test — 6 questions, including a brand-new word to decode →</button>';
      } else {
        h += '<p class="w-friday-note">🕯️ The Friday Test comes on Fridays — a new one each week.</p>';
      }
      h += groupsHTML(null, null);
      BODY.innerHTML = h;
      var t0 = el("wOpenTest");
      if (t0) t0.addEventListener("click", openTest);
      return;
    }
    var sum = summarize();
    var entryMap = {};
    sum.perWord.forEach(function (e) { entryMap[e.wordId] = e; });
    var grownUp = p.lane === "12+" || (p.birthDate && ageFromBirthDate(p.birthDate) >= 12);
    var wordsLane = sum.lane === "little"
      ? "Little Ones · ages 0–5 — sets of 3 words with a parent"
      : grownUp
        ? "Grown-Ups · ages 12+ — Meet, Hear, Build, Read, Play"
        : "Explorers · ages 5–12 — Meet, Hear, Build, Read, Play";
    h += '<p class="w-stepline">Step 2 of the staircase · ' + esc(p.name) + " · " + wordsLane + "</p>";
    if (isFriday()) {
      h += '<button type="button" class="w-friday" id="wOpenTest">🕯️ It\'s Friday, ' + esc(p.name) +
        "! Take the Friday Test — 6 questions, including a brand-new word to decode →</button>";
    } else {
      h += '<p class="w-friday-note">🕯️ The Friday Test comes on Fridays — a new one each week' +
        (sum.testsCount > 0 ? " · " + sum.testsCount + " finished so far" : "") + ".</p>";
    }
    h += '<p class="w-weeklabel">' + WEEK.weekLabel + "</p>";
    if (sum.lane === "little") h += setsHTML(entryMap);
    h += groupsHTML(entryMap, sum.lane);
    BODY.innerHTML = h;
    var t = el("wOpenTest");
    if (t) t.addEventListener("click", openTest);
    BODY.querySelectorAll("[data-set]").forEach(function (b) {
      b.addEventListener("click", function () { openSet(Number(b.getAttribute("data-set"))); });
    });
    BODY.querySelectorAll("[data-word]").forEach(function (b) {
      b.addEventListener("click", function () { openWord(b.getAttribute("data-word")); });
    });
  }

  /* ---------- 5–12 lane: one word's 5-beat lesson ---------- */
  function openWord(id) {
    view = { name: "word", wordId: id };
    lastNewBadges = [];
    var doneBeats = beatSet(entryFor(id));
    var first = BEATS.filter(function (b) { return !doneBeats.has(b.key); })[0];
    wordTab = first ? first.key : "meet";
    if (wordTab === "hear") pendingAutoHear = true;
    renderWord();
    scrollToWords();
  }
  function renderWord() {
    stopAudio();
    BODY.innerHTML =
      '<div class="card" id="wordCard">' +
      '<div style="margin-bottom:1rem"><button type="button" class="btn ghost" id="wBack">← Words</button></div>' +
      '<div id="wHead"></div>' +
      '<div class="newbadge" id="wBadge" role="status" style="display:none"></div>' +
      '<div class="tabs" id="wTabs" role="tablist" aria-label="Word lesson beats"></div>' +
      '<div id="wPanel"></div>' +
      '<div class="lesson-nav"><button type="button" class="btn ghost" id="wPrev"></button>' +
      '<span class="mastered-note" id="wDoneNote"></span>' +
      '<button type="button" class="btn ghost" id="wNext"></button></div>' +
      "</div>";
    el("wBack").addEventListener("click", goHome);
    renderWordChrome();
    renderWordPanel();
  }
  function renderWordChrome() {
    var word = wordById(view.wordId);
    var e = entryFor(word.id);
    var doneBeats = beatSet(e);
    var meta = SOURCES[word.source];
    el("wHead").innerHTML =
      '<div class="w-head"><div class="w-head-main taphear" id="wHeadSay" role="button" tabindex="0" aria-label="Hear the word ' + word.translit + ', then its English meaning, ' + (word.spokenMeaning || word.meaning) + '">' +
      '<p class="w-source-line">' + meta.icon + " " + meta.label + " word · " + WEEK.weekLabel.replace("This Week — ", "") + "</p>" +
      '<p class="hebrew w-head-he" dir="rtl" lang="he">' + word.hebrew + "</p>" +
      '<p class="w-head-tr">' + word.translit + "</p>" +
      '<p class="w-head-mean">means “' + word.meaning + '”</p>' +
      '<p class="w-tap-note">Tap the word to hear it — then what it means</p></div>' +
      '<div class="w-head-side"><div class="w-beatstars" aria-label="' + doneBeats.size + ' of 5 beats done">' +
      BEATS.map(function (b) { return '<span aria-hidden="true">' + (doneBeats.has(b.key) ? "⭐" : "☆") + "</span>"; }).join("") +
      '</div><div style="margin-top:.5rem">' + stateChip(e) + "</div></div></div>";
    var nb = el("wBadge");
    if (lastNewBadges.length) {
      nb.style.display = "";
      nb.textContent = "🎉 New badge" + (lastNewBadges.length > 1 ? "s" : "") + " earned: " +
        lastNewBadges.map(function (k) { return WBADGES[k].icon + " " + WBADGES[k].name; }).join(", ") + "!";
    } else nb.style.display = "none";
    var tabs = el("wTabs");
    tabs.innerHTML = "";
    BEATS.forEach(function (b) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", wordTab === b.key ? "true" : "false");
      btn.className = wordTab === b.key ? "on" : "";
      btn.innerHTML = '<span class="ic" aria-hidden="true">' + b.icon + "</span>" + b.label + (doneBeats.has(b.key) ? " ⭐" : "");
      btn.addEventListener("click", function () {
        wordTab = b.key;
        if (b.key === "hear") pendingAutoHear = true;
        stopAudio();
        renderWordChrome();
        renderWordPanel();
      });
      tabs.appendChild(btn);
    });
    var idx = ALL.findIndex(function (w) { return w.id === word.id; });
    var prev = idx > 0 ? ALL[idx - 1] : null;
    var next = idx >= 0 && idx < ALL.length - 1 ? ALL[idx + 1] : null;
    var pv = el("wPrev"), nx = el("wNext");
    pv.disabled = !prev;
    pv.textContent = prev ? "← " + prev.translit : "←";
    nx.disabled = !next;
    nx.textContent = next ? next.translit + " →" : "→";
    pv.onclick = function () { if (prev) openWord(prev.id); };
    nx.onclick = function () { if (next) openWord(next.id); };
    el("wDoneNote").textContent = doneBeats.size >= BEATS.length ? "Word lesson done! ⭐" : "";
    var headSay = el("wHeadSay");
    if (headSay) headSay.addEventListener("click", function () {
      wToggle(headSay, wordSaidSteps(word));
    });
  }
  function renderWordPanel() {
    var word = wordById(view.wordId);
    var e = entryFor(word.id);
    var doneBeats = beatSet(e);
    var panel = el("wPanel");
    stopAudio();
    if (wordTab === "meet") { panel.innerHTML = meetHTML(word, doneBeats.has("meet")); wireMeet(word); }
    else if (wordTab === "hear") { panel.innerHTML = hearHTML(word, doneBeats.has("hear")); wireHear(word); }
    else if (wordTab === "build") { panel.innerHTML = buildHTML(word, doneBeats.has("build")); wireBuild(word); }
    else if (wordTab === "read") { panel.innerHTML = readHTML(word, doneBeats.has("read")); wireRead(word, doneBeats.has("read")); }
    else if (wordTab === "play") { panel.innerHTML = '<div class="panel"><div id="wPlayBody"></div></div>'; wirePlay(word); }
  }
  function meetHTML(word, done) {
    var meta = SOURCES[word.source];
    var h = '<div class="panel"><p class="hebrew w-giant" dir="rtl" lang="he">' + word.hebrew + "</p>" +
      '<p class="w-big-tr">' + word.translit + "</p>" +
      '<p class="w-mean-lg">means “' + word.meaning + '”</p>' +
      '<p class="w-pill">' + meta.icon + " A " + meta.label + " word from " + WEEK.weekLabel + "</p>" +
      '<div style="margin-top:1rem"><p class="w-partlabel">It is built from these parts:</p>' +
      '<div class="w-reader">' + syllableReaderHTML(word) + "</div></div>";
    h += done ? doneBanner("You met " + word.translit + "!") : completeBtnHTML("We met " + word.translit + "! ✓", false);
    return h + "</div>";
  }
  function wireMeet(word) {
    wireSyllableReader(el("wPanel"), word);
    /* Tap-to-hear: the giant word itself — the word, then after the
       quiet pause, what it means. */
    var giant = el("wPanel").querySelector(".w-giant");
    if (giant) {
      giant.classList.add("taphear");
      giant.setAttribute("role", "button");
      giant.setAttribute("tabindex", "0");
      giant.setAttribute("aria-label", "Hear the word " + word.translit + ", then what it means");
      giant.addEventListener("click", function () { wToggle(giant, wordSaidSteps(word)); });
      giant.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wToggle(giant, wordSaidSteps(word)); }
      });
    }
    var cb = el("wPanel").querySelector("[data-wcomplete]");
    if (cb) cb.addEventListener("click", function () {
      completeWord({ wordId: word.id, beat: "meet" }).then(function () { renderWordChrome(); renderWordPanel(); });
    });
  }
  function hearHTML(word, done) {
    var refs = wordLetters(word);
    var h = '<div class="panel"><p class="w-panel-title">Hear ' + word.translit + '</p>' +
      '<p class="w-instr">Tap the word to hear every letter\'s name and sound, in reading order — then the whole word, and after a little quiet pause, what it means in English: “' +
      (word.spokenMeaning || word.meaning) + '”. Tap a letter to hear just that letter — or sweep across the letters. Say them along!</p>' +
      '<p class="hebrew w-head-he taphear" id="wHearWord" dir="rtl" lang="he" style="margin-top:.6rem" role="button" tabindex="0" aria-label="Hear the letters of ' + word.translit + ', then the word and its English meaning">' + word.hebrew + "</p>" +
      '<div class="w-letterchips" dir="rtl">' +
      refs.map(function (ref, i) {
        return '<button type="button" class="w-letterchip taphear" data-chip="' + i + '" aria-label="Hear the letter ' + letterName(ref) + '"><span class="hebrew w-letterchip-g">' + glyphForRef(ref) + '</span> <span class="w-letterchip-n">' + letterName(ref) + "</span></button>";
      }).join("") + "</div>";
    h += done ? doneBanner("You heard " + word.translit + "!") : completeBtnHTML("I listened! ✓", true);
    return h + "</div>";
  }
  function wireHear(word) {
    var panel = el("wPanel");
    var cb = panel.querySelector("[data-wcomplete]");
    var refs = wordLetters(word);
    var formsList = [];
    eachLetterForm(word, function (ref, form) { formsList.push(form); });
    /* Registration only (2026-12-22, Serg's Hear fix): heard letters
       accumulate for this word. A letter joins when its name+sound
       finishes (chip tap, sweep, or inside the word flow); the whole
       word clip joins when it finishes once. Once every letter is
       heard the "I listened!" button opens — exactly once, and no
       later tap closes it again. The meaning clip is a bonus and
       never gates completion. */
    var heardLetters = {}, wordHeard = false, flowActive = false, enabled = false;
    function markStep(step) {
      if (!step) return;
      if (typeof step._hearLetter === "number") heardLetters[step._hearLetter] = true;
      if (step._hearWord) wordHeard = true;
      maybeEnable();
    }
    function maybeEnable() {
      if (enabled) return;
      for (var i = 0; i < refs.length; i++) if (!heardLetters[i]) return;
      /* A word-flow listen waits for the whole-word clip once; a
         letter-by-letter listen (or a flow the child stopped) does
         not need it. */
      if (flowActive && !wordHeard) return;
      enabled = true;
      if (cb) cb.disabled = false;
    }
    var wordEl = el("wHearWord");
    var chipsBox = panel.querySelector(".w-letterchips");
    function playWordFlow() {
      var steps = wordHearSteps(word);
      flowActive = true;
      wToggle(wordEl, steps, null, stepDoneHooks(steps, markStep)).then(function () {
        flowActive = false;
        maybeEnable();
      });
    }
    if (wordEl) wordEl.addEventListener("click", function () { playWordFlow(); });
    panel.querySelectorAll("[data-chip]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        if (window.BOLK_AUDIO && window.BOLK_AUDIO.wasDrag(chipsBox)) return;
        var i = Number(chip.getAttribute("data-chip"));
        var ref = refs[i];
        if (!ref) return;
        var snd = soundStep(ref, formsList[i], 0);
        snd._hearLetter = i;
        var steps = [{ url: clipUrl(ref, "name"), gapAfter: 120 }, snd];
        wToggle(chip, steps, null, stepDoneHooks(steps, markStep));
      });
    });
    /* Drag-to-hear: sweep the letters, hear the span in order. */
    if (chipsBox && window.BOLK_AUDIO && window.BOLK_AUDIO.dragHear) {
      window.BOLK_AUDIO.dragHear(chipsBox, "[data-chip]", function (chips) {
        var steps = [];
        chips.forEach(function (chip) {
          var i = Number(chip.getAttribute("data-chip"));
          var ref = refs[i];
          if (!ref) return;
          steps.push({ url: clipUrl(ref, "name"), gapAfter: 120 });
          var snd = soundStep(ref, formsList[i], 160);
          snd._hearLetter = i;
          steps.push(snd);
        });
        if (steps.length) runSteps(steps, stepDoneHooks(steps, markStep));
      });
    }
    if (cb) cb.addEventListener("click", function () {
      completeWord({ wordId: word.id, beat: "hear" }).then(function () { renderWordChrome(); renderWordPanel(); });
    });
    /* Arriving at Hear, the teacher reads the flow once — the same
       steps a tap on the word plays (and the same tap stops it). */
    if (pendingAutoHear) {
      pendingAutoHear = false;
      if (wordEl && window.BOLK_AUDIO && window.BOLK_AUDIO.voiceAllowed()) {
        playWordFlow();
      }
    }
  }
  function buildHTML(word, done) {
    var h = '<div class="panel"><p class="w-panel-title">Build ' + word.translit + ' 🧩</p>' +
      '<p class="w-instr">Drag or tap the letter tiles in reading order to build the word. Look at the word up top if you need a peek!</p>' +
      '<div id="wBuilder" style="margin-top:1rem"></div>';
    if (done) h += doneBanner("You built " + word.translit + "!");
    return h + "</div>";
  }
  function wireBuild(word) {
    mountTileBuilder(el("wBuilder"), word, function () {
      completeWord({ wordId: word.id, beat: "build" }).then(function () { renderWordChrome(); });
    });
  }
  function readHTML(word, done) {
    var h = '<div class="panel"><p class="w-panel-title">Read ' + word.translit + ' 📖</p>' +
      '<p class="w-instr">First listen, then tap each syllable in reading order to read the word out loud — with your own voice, right there at home.</p>' +
      '<div class="w-reader" style="margin-top:1rem">' + syllableReaderHTML(word) + "</div>" +
      '<p class="w-partlabel" style="margin-top:1.2rem">Now you read it — tap the syllables in order:</p>' +
      '<div class="w-sylrow" dir="rtl">' +
      word.syllables.map(function (syl, i) {
        return '<button type="button" class="w-syl tap" data-read="' + i + '" aria-label="Read syllable ' + syl.translit + '">' +
          '<span class="hebrew w-syl-he" lang="he">' + syl.hebrew + '</span><span class="w-syl-tr">' + syl.translit + "</span></button>";
      }).join("") + "</div>" +
      '<div id="wReadFoot"></div></div>';
    return h;
  }
  function wireRead(word, doneAtStart) {
    wireSyllableReader(el("wPanel"), word);
    var panel = el("wPanel");
    var foot = el("wReadFoot");
    var nextTap = 0, wrongTap = null, finished = false;
    function renderFoot() {
      if (finished || doneAtStart) foot.innerHTML = doneBanner("You read " + word.translit + "!");
      else foot.innerHTML = '<p class="w-note" role="status">Syllable ' + Math.min(nextTap + 1, word.syllables.length) + " of " + word.syllables.length + " — tap the glowing one.</p>";
    }
    function paint() {
      panel.querySelectorAll("[data-read]").forEach(function (btn) {
        var i = Number(btn.getAttribute("data-read"));
        btn.classList.toggle("read", i < nextTap);
        btn.classList.toggle("next", i === nextTap && !finished);
        btn.classList.toggle("w-shake", wrongTap === i);
        btn.disabled = i < nextTap || finished;
        var tr = btn.querySelector(".w-syl-tr");
        if (tr) tr.textContent = (i < nextTap ? "✓ " : "") + word.syllables[i].translit;
      });
      renderFoot();
    }
    panel.querySelectorAll("[data-read]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var i = Number(btn.getAttribute("data-read"));
        if (finished) return;
        if (i === nextTap) {
          playSyllableSounds(word, i);
          nextTap++;
          if (nextTap >= word.syllables.length) {
            finished = true;
            paint();
            completeWord({ wordId: word.id, beat: "read", correct: true }).then(function () { renderWordChrome(); });
            return;
          }
          paint();
        } else {
          wrongTap = i;
          paint();
          setTimeout(function () { wrongTap = null; paint(); }, 450);
        }
      });
    });
    paint();
  }
  function buildPlayRounds(word) {
    var idx = ALL.findIndex(function (w) { return w.id === word.id; });
    var others = [ALL[(idx + 3) % ALL.length], ALL[(idx + 7) % ALL.length], ALL[(idx + 11) % ALL.length]];
    var types = ["meaning", "build", "hear", "meaning", "build"];
    var targets = [word, others[0], word, others[1], others[2]];
    return types.map(function (type, i) {
      var target = targets[i];
      if (type === "build") return { type: type, target: target };
      return { type: type, target: target, options: optionsFor(target, ALL, idx * 5 + i * 3) };
    });
  }
  function optCardHTML(opt, target, wrongIds, solved) {
    var cls = "w-optcard";
    if (solved && opt.id === target.id) cls += " right";
    else if (wrongIds.has(opt.id)) cls += " wrong";
    var dis = wrongIds.has(opt.id) || solved;
    return '<button type="button" class="' + cls + '" data-opt="' + opt.id + '"' + (dis ? " disabled" : "") +
      ' aria-label="The word ' + opt.translit + '"><span class="hebrew w-opt-he" dir="rtl" lang="he">' + opt.hebrew + '</span>' +
      '<span class="w-opt-tr">' + opt.translit + "</span></button>";
  }
  function wirePlay(word) {
    var body = el("wPlayBody");
    var rounds = buildPlayRounds(word);
    var idx = 0, score = 0, solved = false, finished = false;
    var hearAutoIdx = -1;
    var wrongIds = new Set();
    function playDone() {
      var e = entryFor(word.id);
      return !!(e && e.beats.indexOf("play") !== -1);
    }
    function render() {
      if (finished) {
        body.innerHTML = '<p style="font-size:3.4rem" aria-hidden="true">🎉</p>' +
          '<p class="w-panel-title">You got ' + score + " out of " + rounds.length + "!</p>" +
          '<p class="w-instr">Wonderful word play — every try teaches your brain the word a little more.</p>' +
          (playDone() ? doneBanner("You played with " + word.translit + "!") : '<p class="donebanner" role="status">⭐ Play beat saved!</p>');
        return;
      }
      var round = rounds[idx];
      var h = '<p class="game-meta">Round ' + (idx + 1) + " of " + rounds.length + " · ⭐ " + score + "</p>";
      if (round.type === "meaning") {
        h += '<p class="game-q">Which word means “' + round.target.meaning + '”?</p><div class="w-optgrid3">';
        round.options.forEach(function (opt) { h += optCardHTML(opt, round.target, wrongIds, solved); });
        h += "</div>";
      } else if (round.type === "hear") {
        h += '<p class="game-q taphear" id="wPlayQ" role="button" tabindex="0" aria-label="Hear the letter parts">Hear the letter parts — which word do they spell?</p><div class="w-optgrid3">';
        round.options.forEach(function (opt) { h += optCardHTML(opt, round.target, wrongIds, solved); });
        h += "</div>";
      } else {
        h += '<p class="game-q">Build this word: <span class="hebrew" dir="rtl" lang="he">' + round.target.hebrew + "</span> " + round.target.translit + '</p><div id="wPlayBuilder"></div>';
      }
      if (wrongIds.size > 0 && !solved) h += '<p class="w-note" role="status">Not that one — try another! You can always try again.</p>';
      if (solved) {
        h += '<div style="margin-top:1rem"><p class="game-fb">🎉 That\'s right!</p>' +
          '<button type="button" class="btn accent" id="wPlayNext">' + (idx + 1 >= rounds.length ? "Finish →" : "Next round →") + "</button></div>";
      }
      body.innerHTML = h;
      if (round.type === "hear") {
        var wq = el("wPlayQ");
        if (wq) {
          var partsSteps = wordPartsSteps(round.target);
          wq.addEventListener("click", function () { wToggle(wq, partsSteps); });
          /* The parts are asked aloud once per round (voice on);
             tapping the question replays or stops them. */
          if (hearAutoIdx !== idx && window.BOLK_AUDIO && window.BOLK_AUDIO.voiceAllowed()) {
            hearAutoIdx = idx;
            wToggle(wq, partsSteps);
          }
        }
      }
      if (round.type === "build") {
        mountTileBuilder(el("wPlayBuilder"), round.target, function () {
          if (solved) return;
          solved = true;
          score++;
          completeWord({ wordId: round.target.id, beat: "play", correct: true }).then(function () { renderWordChrome(); render(); });
        });
      }
      body.querySelectorAll("[data-opt]").forEach(function (btn) {
        btn.addEventListener("click", function () { pick(btn.getAttribute("data-opt")); });
      });
      var nb = el("wPlayNext");
      if (nb) nb.addEventListener("click", advance);
    }
    function pick(optId) {
      var round = rounds[idx];
      if (!round || round.type === "build" || solved) return;
      if (optId === round.target.id) {
        solved = true;
        score++;
        completeWord({ wordId: round.target.id, beat: "play", correct: true }).then(function () { renderWordChrome(); render(); });
      } else {
        wrongIds.add(optId);
        render();
      }
    }
    function advance() {
      wrongIds = new Set();
      solved = false;
      if (idx + 1 >= rounds.length) {
        finished = true;
        completeWord({ wordId: word.id, beat: "play", correct: true }).then(function () { renderWordChrome(); render(); });
      } else {
        idx++;
        render();
      }
    }
    render();
  }

  /* ---------- 0–5 lane: a parent-led set of 3 words ---------- */
  function openSet(setIndex) {
    view = { name: "set", setIndex: setIndex, setState: { phase: "meet", wordIdx: 0, played: false, tapIdx: 0, tapWrong: new Set(), tapDone: false, introPlayed: false, wrapPlayed: false } };
    lastNewBadges = [];
    renderSet();
    scrollToWords();
    /* The teacher's set welcome: once when the set opens, through the governor's gate (voice switch + speakers off). */
    if (!view.setState.introPlayed) {
      view.setState.introPlayed = true;
      var introSteps = littleClipSteps("intro", ALL.slice(setIndex * 3, setIndex * 3 + 3));
      if (introSteps.length) runSteps(introSteps);
    }
  }
  function renderSet() {
    stopAudio();
    var setIndex = view.setIndex;
    var st = view.setState;
    var setWords = ALL.slice(setIndex * 3, setIndex * 3 + 3);
    var sum = summarize();
    var entryMap = {};
    sum.perWord.forEach(function (e) { entryMap[e.wordId] = e; });
    var lt = littleTeacher();
    function hearAttrs(label) { return lt ? ' taphear" role="button" tabindex="0" aria-label="' + label + '"' : '"'; }
    var h = '<div style="margin-bottom:1rem"><button type="button" class="btn ghost" id="wBack">← Words</button></div>' +
      '<h3 class="w-set-title">Set ' + (setIndex + 1) + " — together time 💛</h3>" +
      '<p class="w-instr' + hearAttrs("Hear the set welcome") + ' id="wLittleHello">' +
        (lt ? "👋 Tap to hear " + lt + " say hello — no rushing, no wrong way, just together." : "👋 No rushing, no wrong way — just together.") + '</p>' +
      '<p class="w-panel-title' + hearAttrs("Hear the grown-ups note heading") + ' id="wNoteHeading">' +
        (lt ? lt + "'s note" : "For grown-ups") + '</p>' +
      '<p class="w-instr" style="text-align:left">Grown-ups: read the words aloud, play the letter sounds, and let little hands do the tapping. No scores — just together.</p>' +
      badgeBannerHTML();
    if (st.phase === "meet") {
      var word = setWords[st.wordIdx];
      var e = entryMap[word.id];
      var metDone = !!(e && e.beats.indexOf("meet") !== -1);
      var heardDone = !!(e && e.beats.indexOf("hear") !== -1);
      var meta = SOURCES[word.source];
      h += '<div class="card w-setpanel"><p class="w-source-line">Word ' + (st.wordIdx + 1) + " of " + setWords.length + " · " + meta.icon + " " + meta.label + "</p>" +
        '<p class="hebrew w-giant taphear" id="wSetWord" dir="rtl" lang="he" role="button" tabindex="0" aria-label="Hear the word ' + word.translit + ', then its English meaning, ' + (word.spokenMeaning || word.meaning) + '">' + word.hebrew + "</p>" +
        '<p class="w-big-tr">' + word.translit + "</p>" +
        '<p class="w-mean-lg">means “' + word.meaning + '” — say it together!</p>' +
        '<div class="w-reader">' + syllableReaderHTML(word) + '</div>' +
        '<div class="w-setbtns">' +
        '<button type="button" class="btn ' + (metDone ? "w-done-btn" : "accent") + ' completebtn" id="wSetMeet">' + (metDone ? "👋 We met this word ✓" : "👋 We met this word") + "</button>" +
        '<button type="button" class="btn ' + (heardDone ? "w-done-btn" : "w-heard-btn") + ' completebtn" id="wSetHeard"' + ((!st.played && !heardDone) ? " disabled" : "") + ">" +
        (heardDone ? "👂 Heard it together ✓" : "👂 Heard it (parent button)") + "</button>" +
        "</div>" +
        '<div class="lesson-nav"><button type="button" class="btn ghost" id="wSetPrev"' + (st.wordIdx === 0 ? " disabled" : "") + ">← Back</button><span></span>" +
        (st.wordIdx + 1 < setWords.length
          ? '<button type="button" class="btn ghost" id="wSetNext">Next word →</button>'
          : '<button type="button" class="btn accent" id="wSetTap">Now let\'s tap! 🎯</button>') +
        "</div></div>";
    } else if (!st.tapDone) {
      var target = setWords[st.tapIdx];
      h += '<div class="card w-setpanel"><p class="w-source-line">Tap game · ' + (st.tapIdx + 1) + " of " + setWords.length + "</p>" +
        '<p class="w-panel-title taphear" id="wTapTitle" role="button" tabindex="0" aria-label="Hear its letter parts">Find the word that means “' + target.meaning + '”</p>' +
        '<div class="w-optgrid3">' +
        setWords.map(function (opt) {
          var wrong = st.tapWrong.has(opt.id);
          return '<button type="button" class="w-optcard big' + (wrong ? " wrong" : "") + '" data-tap="' + opt.id + '"' + (wrong ? " disabled" : "") +
            ' aria-label="The word ' + opt.translit + '"><span class="hebrew w-opt-he big" dir="rtl" lang="he">' + opt.hebrew + '</span><span class="w-opt-tr">' + opt.translit + "</span></button>";
        }).join("") + "</div>" +
        (st.tapWrong.size > 0 ? '<p class="w-note" role="status">Almost — try another card!</p>' : "") +
        "</div>";
    } else {
      h += '<div class="card w-setpanel" style="text-align:center"><p style="font-size:3.4rem" aria-hidden="true">🎉</p>' +
        '<p class="w-panel-title' + hearAttrs("Hear the wrap-up heading") + ' id="wWrapHeading">' +
          (lt ? lt + "'s wrap-up" : "Wrap-up") + '</p>' +
        '<p class="w-panel-title">Set ' + (setIndex + 1) + " all done!</p>" +
        '<p class="w-instr">When every word in the set has been met, heard, and tapped, the set earns its star ⭐ — check the Words home to see it shine.</p>' +
        '<button type="button" class="btn accent" id="wBack2">Back to Words →</button></div>';
    }
    BODY.innerHTML = h;
    el("wBack").addEventListener("click", goHome);
    var b2 = el("wBack2");
    if (b2) b2.addEventListener("click", goHome);
    /* Younger-lane helper surfaces: tap to hear the set welcome (little-1,
       little-2), the note heading (note-heading) and the wrap-up heading
       (wrap-heading). URL always from the ONE resolver; sound always via
       the governor. */
    var hello = el("wLittleHello");
    if (hello) {
      var introTap = littleClipSteps("intro", setWords);
      hello.addEventListener("click", function () { wToggle(hello, introTap); });
      hello.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wToggle(hello, introTap); } });
    }
    var noteHeading = el("wNoteHeading");
    if (noteHeading) {
      var noteTap = littleClipSteps("note");
      noteHeading.addEventListener("click", function () { wToggle(noteHeading, noteTap); });
      noteHeading.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wToggle(noteHeading, noteTap); } });
    }
    var wrapHeading = el("wWrapHeading");
    if (wrapHeading) {
      var wrapTap = littleClipSteps("wrap");
      wrapHeading.addEventListener("click", function () { wToggle(wrapHeading, wrapTap); });
      wrapHeading.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wToggle(wrapHeading, wrapTap); } });
      if (!st.wrapPlayed && wrapTap.length) { st.wrapPlayed = true; runSteps(wrapTap); }
    }
    if (st.phase === "meet") {
      var word2 = setWords[st.wordIdx];
      el("wSetMeet").addEventListener("click", function () {
        completeWord({ wordId: word2.id, beat: "meet" }).then(function () { renderSet(); });
      });
      /* Tap-to-hear (Piece 2): tap the word to hear it and its
         meaning; tap its syllables to hear its letters. Either one,
         heard to the end, opens the parent's "Heard it" button —
         the same rule the deleted Hear buttons enforced. */
      function markPlayed() {
        st.played = true;
        var hb = el("wSetHeard");
        if (hb) hb.disabled = false;
      }
      var setWord = el("wSetWord");
      if (setWord) setWord.addEventListener("click", function () {
        wToggle(setWord, wordSaidSteps(word2), markPlayed);
      });
      wireSyllableReader(BODY, word2, markPlayed);
      el("wSetHeard").addEventListener("click", function () {
        completeWord({ wordId: word2.id, beat: "hear" }).then(function () { renderSet(); });
      });
      var prev = el("wSetPrev");
      if (prev) prev.addEventListener("click", function () { st.wordIdx--; st.played = false; renderSet(); });
      var next = el("wSetNext");
      if (next) next.addEventListener("click", function () { st.wordIdx++; st.played = false; renderSet(); });
      var tap = el("wSetTap");
      if (tap) tap.addEventListener("click", function () { st.phase = "tap"; renderSet(); });
    } else if (!st.tapDone) {
      var target2 = setWords[st.tapIdx];
      var wtt = el("wTapTitle");
      if (wtt) wtt.addEventListener("click", function () { wToggle(wtt, wordPartsSteps(target2)); });
      BODY.querySelectorAll("[data-tap]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var optId = btn.getAttribute("data-tap");
          if (optId === target2.id) {
            completeWord({ wordId: target2.id, beat: "play", correct: true }).then(function () {
              st.tapWrong = new Set();
              if (st.tapIdx + 1 >= setWords.length) st.tapDone = true;
              else st.tapIdx++;
              renderSet();
            });
          } else {
            st.tapWrong.add(optId);
            renderSet();
          }
        });
      });
    }
  }

  /* ---------- Friday Test ---------- */
  function childSeed() {
    var p = profile();
    if (!p) return 1;
    var s = keyOf(p.name, p.birthDate);
    var hash = 0;
    for (var i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return hash % 1000;
  }
  function buildTestItems(seed, attempt) {
    var start = (seed + attempt * 3) % ALL.length;
    var taught = [];
    for (var i = 0; i < 4; i++) taught.push(ALL[(start + i * 4) % ALL.length]);
    var review = REVIEW[(seed + attempt) % REVIEW.length];
    var now = new Date();
    var dayOfYear = Math.floor((Date.now() - new Date(now.getFullYear(), 0, 0).getTime()) / 86400000);
    var decode = DECODE[(dayOfYear + seed + attempt) % DECODE.length];
    return [
      { kind: "read", word: taught[0] },
      { kind: "meaning", word: taught[1] },
      { kind: "build", word: taught[2] },
      { kind: "read", word: taught[3] },
      { kind: "review", word: review },
      { kind: "decode", word: decode }
    ];
  }
  function freshTestState(attempt) {
    return {
      attempt: attempt, idx: 0, wrongIds: new Set(), solved: false, showHelp: false,
      decodePassed: false, finished: false, finishFailed: false, finishPayload: null, completing: false
    };
  }
  function openTest() {
    if (!isFriday()) { goHome(); return; }
    view = { name: "test", testState: freshTestState(0) };
    lastNewBadges = [];
    renderTest();
    scrollToWords();
  }
  function testOptions(item) {
    var st = view.testState;
    var seed = childSeed();
    if (item.kind === "review") return optionsFor(item.word, ALL, seed + st.idx);
    if (item.kind === "decode") return optionsFor(item.word, DECODE, seed * 7 + st.idx * 11 + st.attempt);
    return optionsFor(item.word, ALL, seed * 7 + st.idx * 11 + st.attempt);
  }
  function optionGridHTML(item, options) {
    var st = view.testState;
    var h = '<div class="w-optlist">';
    options.forEach(function (opt) {
      var cls = "w-optrow";
      if (st.solved && opt.id === item.word.id) cls += " right";
      else if (st.wrongIds.has(opt.id)) cls += " wrong";
      var dis = st.wrongIds.has(opt.id) || st.solved;
      h += '<button type="button" class="' + cls + '" data-testopt="' + opt.id + '"' + (dis ? " disabled" : "") +
        ' aria-label="Option ' + opt.translit + ", " + opt.meaning + '">' + opt.translit +
        '<span class="w-optrow-mean">' + opt.meaning + "</span></button>";
    });
    return h + "</div>";
  }
  function meaningOptionsHTML(item, options) {
    var st = view.testState;
    var h = '<div class="w-optlist">';
    options.forEach(function (opt) {
      var cls = "w-optrow";
      if (st.solved && opt.id === item.word.id) cls += " right";
      else if (st.wrongIds.has(opt.id)) cls += " wrong";
      var dis = st.wrongIds.has(opt.id) || st.solved;
      h += '<button type="button" class="' + cls + '" data-testopt="' + opt.id + '"' + (dis ? " disabled" : "") + ">" + opt.meaning + "</button>";
    });
    return h + "</div>";
  }
  function testFootHTML() {
    var st = view.testState;
    var items = buildTestItems(childSeed(), st.attempt);
    var item = items[st.idx];
    var h = "";
    if (st.showHelp && !st.solved && item.kind !== "decode") {
      h += '<div class="w-help"><p class="w-partlabel">Let\'s read it together, syllable by syllable:</p>' +
        '<div class="w-reader">' + syllableReaderHTML(item.word) + "</div>" +
        '<p class="w-help-line">' + item.word.translit + " — “" + item.word.meaning + "”. Now try the question again!</p></div>";
    }
    if (st.wrongIds.size > 0 && !st.solved) {
      h += '<p class="w-note" role="status">Not quite — have another try. There\'s no failing here!</p>';
    }
    if (st.solved) {
      h += '<div style="text-align:center;margin-top:1rem"><p class="game-fb" role="status">🎉 That\'s right — ' + item.word.translit + '!</p>' +
        '<button type="button" class="btn accent" id="wTestNext"' + (st.completing ? " disabled" : "") + ">" +
        (st.idx + 1 >= items.length ? "Finish the test →" : "Next question →") + "</button></div>";
    }
    return h;
  }
  function renderTest() {
    stopAudio();
    var st = view.testState;
    var p = profile();
    var items = buildTestItems(childSeed(), st.attempt);
    var h = '<div style="margin-bottom:1rem"><button type="button" class="btn ghost" id="wBack">← Words</button></div>';
    if (st.finished) {
      h += '<div class="card" style="text-align:center">' + badgeBannerHTML() +
        '<p style="font-size:3.4rem" aria-hidden="true">🕯️</p>' +
        '<p class="w-panel-title">Friday Test finished, ' + esc(p.name) + "!</p>" +
        '<p class="w-instr">You earned this week\'s test star ⭐. ' +
        (st.decodePassed
          ? "And you decoded a brand-new word all by yourself — that's real reading! 📖"
          : "The new-word decoding gets easier every week — keep blending!") + "</p>" +
        '<p class="w-note">Words you answer correctly today and on another day become Mastered 📅.</p>' +
        '<div style="margin-top:1rem;display:flex;gap:.6rem;justify-content:center;flex-wrap:wrap">' +
        '<button type="button" class="btn ghost" id="wTestAgain">Take it again (new decode word)</button>' +
        '<button type="button" class="btn accent" id="wBack2">Back to Words →</button></div></div>';
      BODY.innerHTML = h;
      el("wBack").addEventListener("click", goHome);
      el("wBack2").addEventListener("click", goHome);
      el("wTestAgain").addEventListener("click", function () {
        view.testState = freshTestState(st.attempt + 1);
        renderTest();
      });
      return;
    }
    if (st.finishFailed) {
      h += '<div class="card" style="text-align:center"><p style="font-size:3.4rem" aria-hidden="true">🕯️</p>' +
        '<p class="w-panel-title">So close, ' + esc(p.name) + "!</p>" +
        '<p class="w-instr" role="status">You finished the whole test — your star just needs one more tap to land in your star jar. ⭐</p>' +
        '<button type="button" class="btn accent completebtn" id="wTestRetry"' + (st.completing ? " disabled" : "") + ">" +
        (st.completing ? "Landing your star…" : "Tap to land my star ⭐") + "</button></div>";
      BODY.innerHTML = h;
      el("wBack").addEventListener("click", goHome);
      el("wTestRetry").addEventListener("click", function () {
        if (st.finishPayload) finishTest(st.finishPayload);
      });
      return;
    }
    var item = items[st.idx];
    var kindLabel = { read: "Read the word", meaning: "Pick the meaning", build: "Build the word", review: "Last week's review", decode: "NEW word — decode it!" }[item.kind];
    h += '<h3 class="w-set-title">🕯️ Friday Test</h3>' +
      '<p class="w-stepline">Question ' + (st.idx + 1) + " of " + items.length + " · " + kindLabel + " · No failing here — wrong answers just show you the word again.</p>" +
      '<div class="w-progress" role="progressbar" aria-valuenow="' + st.idx + '" aria-valuemin="0" aria-valuemax="' + items.length + '" aria-label="Test progress">' +
      '<div class="w-progress-fill" style="width:' + ((st.idx / items.length) * 100) + '%"></div></div>' +
      '<div id="wTestBanner">' + badgeBannerHTML() + "</div>" +
      '<div class="card">';
    if (item.kind === "read") {
      h += '<div class="panel"><p class="w-panel-title">What does this word say?</p>' +
        '<p class="hebrew w-giant" dir="rtl" lang="he">' + item.word.hebrew + "</p>" + optionGridHTML(item, testOptions(item)) + "</div>";
    } else if (item.kind === "meaning") {
      h += '<div class="panel"><p class="w-panel-title">What does this word mean?</p>' +
        '<p class="hebrew w-giant" dir="rtl" lang="he">' + item.word.hebrew + "</p>" +
        '<p class="w-big-tr">' + item.word.translit + "</p>" + meaningOptionsHTML(item, testOptions(item)) + "</div>";
    } else if (item.kind === "review") {
      h += '<div class="panel"><p class="w-panel-title">A word from before — what does it say?</p>' +
        '<p class="hebrew w-giant" dir="rtl" lang="he">' + item.word.hebrew + "</p>" + optionGridHTML(item, testOptions(item)) + "</div>";
    } else if (item.kind === "build") {
      h += '<div class="panel"><p class="w-panel-title">Build: <span class="hebrew" dir="rtl" lang="he">' + item.word.hebrew + "</span> " +
        item.word.translit + " — “" + item.word.meaning + '”</p><div id="wTestBuilder"></div></div>';
    } else if (item.kind === "decode") {
      h += '<div class="panel"><p class="w-panel-title">A word you\'ve never been taught!</p>' +
        '<p class="w-instr taphear" id="wDecodeQ" role="button" tabindex="0" aria-label="Hear the parts">Listen to its letter parts, blend them in your head, and pick what it says. (Tap here to hear the parts.)</p>' +
        (st.showHelp || st.wrongIds.size > 0
          ? '<div style="margin-top:1rem"><p class="w-partlabel">Hint — its syllables:</p><div class="w-reader">' + syllableReaderHTML(item.word) + "</div></div>"
          : "") +
        optionGridHTML(item, testOptions(item)) + "</div>";
    }
    h += '<div id="wTestFoot">' + testFootHTML() + "</div></div>" +
      '<p class="w-note" style="text-align:center">Today is ' + new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) + " · the test can be retaken as many times as you like.</p>";
    BODY.innerHTML = h;
    el("wBack").addEventListener("click", goHome);
    BODY.querySelectorAll("[data-testopt]").forEach(function (btn) {
      btn.addEventListener("click", function () { testPick(btn.getAttribute("data-testopt")); });
    });
    BODY.querySelectorAll(".w-reader").forEach(function (r) { wireSyllableReader(r, item.word); });
    var parts = el("wDecodeQ");
    if (parts) parts.addEventListener("click", function () {
      var wasCurrent = !!(window.BOLK_AUDIO && window.BOLK_AUDIO.isCurrent(SEQ_KEY, parts));
      var started = false;
      wToggle(parts, wordPartsSteps(item.word), null, { onStep: function () { started = true; } }).then(function (played) {
        if (!played && !started && !wasCurrent && !st.showHelp) {
          /* The parts made no sound (the governor was gated, the player
             wedged, a claim died): never leave the child with nothing —
             show the syllable parts, each one tappable to hear. */
          st.showHelp = true;
          renderTest();
        }
      });
    });
    if (item.kind === "build") {
      mountTileBuilder(el("wTestBuilder"), item.word, function () {
        if (st.solved) return;
        st.solved = true;
        completeWord({ wordId: item.word.id, beat: "test", correct: true }).then(function () {
          var banner = el("wTestBanner");
          if (banner) banner.innerHTML = badgeBannerHTML();
          var foot = el("wTestFoot");
          if (foot) { foot.innerHTML = testFootHTML(); wireTestFoot(); }
        });
      });
    }
    wireTestFoot();
  }
  function wireTestFoot() {
    var nb = el("wTestNext");
    if (nb) nb.addEventListener("click", testAdvance);
  }
  function testPick(optId) {
    var st = view.testState;
    var items = buildTestItems(childSeed(), st.attempt);
    var item = items[st.idx];
    if (!item || st.solved || item.kind === "build") return;
    if (optId === item.word.id) {
      if (item.kind === "decode") {
        st.decodePassed = true;
        st.solved = true;
        renderTest();
      } else {
        st.solved = true;
        completeWord({ wordId: item.word.id, beat: "test", correct: true }).then(function () { renderTest(); });
      }
    } else {
      st.wrongIds.add(optId);
      st.showHelp = true;
      renderTest();
    }
  }
  function testAdvance() {
    var st = view.testState;
    var items = buildTestItems(childSeed(), st.attempt);
    st.wrongIds = new Set();
    st.solved = false;
    st.showHelp = false;
    if (st.idx + 1 >= items.length) {
      var decode = null;
      items.forEach(function (i) { if (i.kind === "decode") decode = i.word; });
      st.finishPayload = {
        wordId: "friday-test", beat: "test", correct: st.decodePassed,
        weekSlug: WEEK.weekSlug, decodeWordId: decode ? decode.id : DECODE[0].id
      };
      finishTest(st.finishPayload);
    } else {
      st.idx++;
      renderTest();
    }
  }
  function finishTest(payload) {
    var st = view.testState;
    st.completing = true;
    if (st.finishFailed) renderTest();
    completeWord(payload).then(function (saved) {
      st.completing = false;
      if (saved) { st.finishFailed = false; st.finished = true; }
      else st.finishFailed = true;
      renderTest();
    });
  }

  /* ---------- hooks for classroom.js ---------- */
  window.BOLK_wordStarCount = function () { return profile() ? summarize().wordStars : 0; };
  /* The DATES this child's word stars landed on (period cards,
     2026-12-20): a star lands the day its lesson completed — explorer:
     one per word (all five beats); little: one per completed set of
     three (meet/hear/play) — plus one per Friday test, on its day.
     Mirrors summarize()'s star rules exactly, with dates attached. */
  window.BOLK_wordStarDates = function () {
    var p = profile(); if (!p) return [];
    var r = rec(); if (!r) return [];
    var lane = laneOf(p.birthDate);
    var beats = {};
    r.rows.forEach(function (row) {
      if (!beats[row.w]) beats[row.w] = {};
      if (!beats[row.w][row.b] || row.d < beats[row.w][row.b]) beats[row.w][row.b] = row.d;
    });
    var need = lane === "little" ? ["meet", "hear", "play"] : BEAT_KEYS;
    function completionDate(id) {
      var b = beats[id]; if (!b) return null;
      var ds = [];
      for (var i = 0; i < need.length; i++) {
        if (!b[need[i]]) return null;
        ds.push(b[need[i]]);
      }
      ds.sort();
      return ds[ds.length - 1];
    }
    var dates = [];
    if (lane === "explorer") {
      ALL.forEach(function (w) {
        var d = completionDate(w.id);
        if (d) dates.push(d);
      });
    } else {
      for (var i = 0; i < ALL.length; i += 3) {
        var chunk = ALL.slice(i, i + 3), ds = [], ok = true;
        chunk.forEach(function (w) {
          var d = completionDate(w.id);
          if (!d) ok = false; else ds.push(d);
        });
        if (ok && ds.length) { ds.sort(); dates.push(ds[ds.length - 1]); }
      }
    }
    (r.tests || []).forEach(function (t) { if (t.d) dates.push(t.d); });
    return dates;
  };
  window.BOLK_wordBadgeInfo = function () {
    var earned = profile() ? summarize().badges : [];
    return Object.keys(WBADGES).map(function (k) {
      return { key: k, icon: WBADGES[k].icon, name: WBADGES[k].name, blurb: WBADGES[k].blurb, earned: earned.indexOf(k) !== -1 };
    });
  };
  /* ---------- server sync: word facts join the shared ledger (2026-12-21) ----------
     Same rule as the letters: a word beat finished in any browser is
     recorded once, in Supabase, and every side reads the same truth.
     Facts are tuples — WROW:<word>:<beat>:<date>:<c> and
     WTEST:<week>:<date>:<decode>:<passed> — merged by union. */
  function wPush(items) {
    var p = profile();
    if (!p || !window.BOLK || !window.BOLK.classroomPush || !items.length) return;
    try { window.BOLK.classroomPush(keyOf(p.name, p.birthDate), items); } catch (e) {}
  }
  function wRowItem(row) { return 'WROW:' + row.w + ':' + row.b + ':' + row.d + ':' + (row.c === null || row.c === undefined ? '' : row.c); }
  function wTestItem(t) { return 'WTEST:' + t.week + ':' + t.d + ':' + (t.decode || '') + ':' + (t.passed ? 1 : 0); }
  var wSyncBusy = false;
  function syncWords() {
    var p = profile();
    if (!p || wSyncBusy) return;
    if (!window.BOLK || !window.BOLK.classroomPullAll || !window.BOLK.classroomPush) return;
    var r = rec(); if (!r) return;
    wSyncBusy = true;
    var doneSync = function () { wSyncBusy = false; };
    window.BOLK.classroomPullAll().then(function (rows) {
      var key = keyOf(p.name, p.birthDate);
      var serverHas = {};
      (rows || []).forEach(function (row) {
        if (row.child_key !== key) return;
        serverHas[row.item] = true;
        var parts = (row.item || '').split(':');
        if (parts[0] === 'WROW' && parts.length >= 5) {
          var nr = { w: parts[1], b: parts[2], d: parts[3], c: parts[4] === '' ? null : parseInt(parts[4], 10) };
          var found = null;
          r.rows.forEach(function (x) { if (x.w === nr.w && x.b === nr.b && x.d === nr.d) found = x; });
          if (found) { if (nr.c === 1) found.c = 1; }
          else r.rows.push(nr);
        } else if (parts[0] === 'WTEST' && parts.length >= 5) {
          var nt = { week: parts[1], d: parts[2], decode: parts[3] || null, passed: parts[4] === '1' };
          var tf = null;
          r.tests.forEach(function (x) { if (x.week === nt.week && x.d === nt.d) tf = x; });
          if (!tf) r.tests.push(nt);
        }
      });
      saveStore();
      var push = [];
      r.rows.forEach(function (x) { var it = wRowItem(x); if (!serverHas[it]) push.push({ item: it, done_on: x.d }); });
      r.tests.forEach(function (x) { var it = wTestItem(x); if (!serverHas[it]) push.push({ item: it, done_on: x.d }); });
      if (push.length) wPush(push);
      if (window.BOLK_refreshSummary) window.BOLK_refreshSummary();
    }).then(doneSync, doneSync);
  }
  function syncWordsWhenReady(tries) {
    if (window.BOLK && window.BOLK.classroomPullAll) { syncWords(); return; }
    if ((tries || 0) < 12) setTimeout(function () { syncWordsWhenReady((tries || 0) + 1); }, 700);
  }

  window.BOLK_onProfileChange = function () {
    view = { name: "home" };
    lastNewBadges = [];
    stopAudio();
    renderHome();
    syncWordsWhenReady(0);
  };

  /* ---------- init ---------- */
  renderHome();
  if (window.BOLK_refreshSummary) window.BOLK_refreshSummary();
})();
