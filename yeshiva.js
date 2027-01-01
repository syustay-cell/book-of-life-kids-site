/* Yeshiva Loop — this week's Parasha (Va'era): learn inside the scroll, then
   take the weekly test. Integrated from the staged Yeshiva Loop v1 prototype
   (hidden_files/yeshiva-loop-v1-2026-12-19/index.html) with the same content
   and rules — verses byte-exact from the site's content/portion-data.js,
   questions composed from the Va'era portion text (Exodus 6:2–9:35). Two changes from the
   prototype: (1) the learner name comes from the Classroom page's picker
   above (window.BOLK_setYeshivaProfile); progress still saves per name in
   localStorage. (2) Little Ones Game 1 speaks through the grown-up, not the
   device speech voice — this page never uses speech synthesis. */
"use strict";
/* ===== Scroll data: embedded byte-exact from the site's scroll text (Va'era, portion_texts; formerly content/portion-data.js) ===== */
const VERSES = [{"ref": "6:2", "he": "וַיְדַבֵּ֥ר אֱלֹהִ֖ים אֶל־מֹשֶׁ֑ה וַיֹּ֥אמֶר אֵלָ֖יו אֲנִ֥י יְהֹוָֽה׃", "tr": "", "en": "And God spoke unto Moses, and said unto him: ‘I am the LORD;"}, {"ref": "6:3", "he": "וָאֵרָ֗א אֶל־אַבְרָהָ֛ם אֶל־יִצְחָ֥ק וְאֶֽל־יַעֲקֹ֖ב בְּאֵ֣ל שַׁדָּ֑י וּשְׁמִ֣י יְהֹוָ֔ה לֹ֥א נוֹדַ֖עְתִּי לָהֶֽם׃", "tr": "", "en": "and I appeared unto Abraham, unto Isaac, and unto Jacob, as God Almighty, but by My name יהוה I made Me not known to them."}, {"ref": "6:6", "he": "לָכֵ֞ן אֱמֹ֥ר לִבְנֵֽי־יִשְׂרָאֵל֮ אֲנִ֣י יְהֹוָה֒ וְהוֹצֵאתִ֣י אֶתְכֶ֗ם מִתַּ֙חַת֙ סִבְלֹ֣ת מִצְרַ֔יִם וְהִצַּלְתִּ֥י אֶתְכֶ֖ם מֵעֲבֹדָתָ֑ם וְגָאַלְתִּ֤י אֶתְכֶם֙ בִּזְר֣וֹעַ נְטוּיָ֔ה וּבִשְׁפָטִ֖ים גְּדֹלִֽים׃", "tr": "", "en": "Wherefore say unto the children of Israel: I am the LORD, and I will bring you out from under the burdens of the Egyptians, and I will deliver you from their bondage, and I will redeem you with an outstretched arm, and with great judgments;"}, {"ref": "6:7", "he": "וְלָקַחְתִּ֨י אֶתְכֶ֥ם לִי֙ לְעָ֔ם וְהָיִ֥יתִי לָכֶ֖ם לֵֽאלֹהִ֑ים וִֽידַעְתֶּ֗ם כִּ֣י אֲנִ֤י יְהֹוָה֙ אֱלֹ֣הֵיכֶ֔ם הַמּוֹצִ֣יא אֶתְכֶ֔ם מִתַּ֖חַת סִבְל֥וֹת מִצְרָֽיִם׃", "tr": "", "en": "and I will take you to Me for a people, and I will be to you a God; and ye shall know that I am the LORD your God, who brought you out from under the burdens of the Egyptians."}];

/* ===== Words of the Week: composed from the Va'era portion text (Exodus 6:2-9:35) ===== */
const WORDS = [
  {he:"וארא", name:"Va'era", gloss:"Va'era — “And I appeared,” the name of this week's Parasha", act:"From the workbook: Match and trace — Hebrew word to picture and English"},
  {he:"מטה", name:"Mateh", gloss:"Staff — Aharon's staff", act:"From the workbook: Trace, then write the Hebrew word"},
  {he:"תנין", name:"Tanin", gloss:"Serpent — what the staff became before Pharaoh", act:"From the workbook: Matching — Hebrew word to picture and English"},
  {he:"דם", name:"Dam", gloss:"Blood — the first plague", act:"From the workbook: Count, match, and trace — short phrase practice"},
  {he:"צפרדע", name:"Tzefarde'a", gloss:"Frog — the second plague", act:"From the workbook: Match and trace — the frogs that came up over all of Egypt"}
];

/* ===== Flagship test, ages 5–12: story, words, and plagues from the Va'era
         portion text, plus exactly ONE review question from last week's Parsha, Shemot ===== */
const KIDS_Q = [
  {skill:"The Story of Va'era",
   q:"Which of these is one of the four big promises Hashem made to the children of Israel in Va'era?",
   options:["I will give Pharaoh a brand-new palace","I will bring you out from under the burdens of Egypt","I will make the Egyptians your best friends"],
   answer:1,
   model:"“I will bring you out from under the burdens of the Egyptians, and I will deliver you from their bondage, and I will redeem you… and I will take you to Me for a people” (Exodus 6:6–7). Four promises!",
   hint:"Hashem had heard the groaning of His people. The promises are all about bringing them OUT."},
  {skill:"The Story of Va'era",
   q:"What happened when Aharon threw down his staff before Pharaoh?",
   options:["It turned into a tree","It stood up like a flag","It became a serpent"],
   answer:2,
   model:"Aharon cast down his staff before Pharaoh and before his servants, and it became a serpent (Exodus 7:10).",
   hint:"Hashem had told Moshe: “cast it down before Pharaoh, that it become a serpent.”"},
  {skill:"The Story of Va'era",
   q:"Pharaoh's magicians threw down their staffs too, and theirs also became serpents. Then what happened?",
   options:["Aharon's staff swallowed up their staffs","All the serpents ran away","Pharaoh said sorry and let the people go"],
   answer:0,
   model:"Aharon's staff swallowed up their staffs (Exodus 7:12) — but Pharaoh's heart was hardened, and he would not listen.",
   hint:"One staff was stronger than all the others. What does a big serpent do to smaller ones?"},
  {skill:"Counting the Plagues",
   q:"How many plagues come in this week's Parsha, Va'era?",
   options:["Three","Seven","Ten"],
   answer:1,
   model:"Seven plagues in Va'era: blood, frogs, lice, swarms, pestilence, boils, and hail. Three more come in next week's Parsha — ten in all.",
   hint:"Count them in the story: the river, the frogs, the dust, the swarms, the cattle, the soot, the hail."},
  {skill:"Hebrew Words of Va'era", bighe:"דם",
   q:"What does this Hebrew word mean?",
   options:["Frog","Staff","Blood"],
   answer:2,
   model:"Dam means blood — the first plague, when all the waters in the river turned to blood (Exodus 7:20).",
   hint:"It is one of the Words of the Week — the very first plague, in the river."},
  {skill:"Hebrew Words of Va'era", bighe:"צפרדע",
   q:"What does this Hebrew word mean?",
   options:["Frog","Blood","Hail"],
   answer:0,
   model:"Tzefarde'a means frog — the second plague. The frogs came up and covered the land of Egypt (Exodus 8:2).",
   hint:"It is one of the Words of the Week. This creature hopped into houses, beds, and even ovens!"},
  {skill:"The Story of Va'era",
   q:"When the great hail fell on Egypt, where was there NO hail at all?",
   options:["In Pharaoh's palace","In the land of Goshen, where the children of Israel lived","On the river"],
   answer:1,
   model:"“Only in the land of Goshen, where the children of Israel were, was there no hail” (Exodus 9:26).",
   hint:"Hashem kept His own people apart and safe, just as He had promised."},
  {skill:"Last Week — Shemot",
   q:"Last week, in Shemot, what wondrous thing did Moshe see in the desert?",
   options:["A bush that burned with fire, but was not burned up","A river that turned to blood","A ladder reaching up to the sky"],
   answer:0,
   model:"In Shemot, Moshe saw the bush burning with fire, and the bush was not consumed — and Hashem called to him from the bush (Exodus 3:2).",
   hint:"It was the wonder that made Moshe turn aside and look — the Sneh."}
];

/* ===== Grown-ups' test: Va'era — scroll, vocabulary, understanding, reflection ===== */
const ADULT_Q = [
  {skill:"Reading the Scroll",
   q:"Va'era opens with Hashem telling Moshe how He appeared to the fathers (Exodus 6:3): “and I appeared unto Abraham, unto Isaac, and unto Jacob, as…” — as what?",
   options:["God Almighty — El Shaddai","The God of the Mountain","The LORD, by the name Y-H-V-H"], answer:0,
   model:"“As God Almighty, but by My name the LORD I made Me not known to them” (Exodus 6:3)."},
  {skill:"Reading the Scroll",
   q:"Moshe spoke Hashem's promises to the children of Israel (Exodus 6:9), but “they hearkened not unto Moses.” Why not?",
   options:["Because Pharaoh had forbidden them to listen","Because they had not yet seen a single sign","For impatience of spirit, and for cruel bondage"], answer:2,
   model:"“But they hearkened not unto Moses for impatience of spirit, and for cruel bondage” (Exodus 6:9)."},
  {skill:"Va'era Vocabulary",
   q:"What does the word דם mean?",
   options:["Blood","Dust","Frog"], answer:0,
   model:"Dam — blood, the first plague: “all the waters that were in the river were turned to blood” (Exodus 7:20)."},
  {skill:"Va'era Vocabulary",
   q:"What does the word מטה mean?",
   options:["A serpent","A staff","A sign"], answer:1,
   model:"Mateh — the staff Aharon cast down before Pharaoh, which became a serpent (Exodus 7:10)."},
  {skill:"Va'era Vocabulary",
   q:"The name וָאֵרָא — Va'era — means…",
   options:["Let My people go","I will redeem","And I appeared"], answer:2,
   model:"Va'era — “and I appeared”: “and I appeared unto Abraham, unto Isaac, and unto Jacob” (Exodus 6:3)."},
  {skill:"Understanding the Story",
   q:"According to the family list in Exodus 6, who were the parents of Aharon and Moshe?",
   options:["Kehat and Yokheved","Amram and Yokheved","Gershon and Yokheved"], answer:1,
   model:"“And Amram took him Jochebed his father's sister to wife; and she bore him Aaron and Moses” (Exodus 6:20)."},
  {skill:"Understanding the Story",
   q:"How old were Moshe and Aharon when they spoke to Pharaoh (Exodus 7:7)?",
   options:["Moshe was 70, and Aharon 73","Moshe was 90, and Aharon 93","Moshe was 80, and Aharon 83"], answer:2,
   model:"“And Moses was fourscore years old, and Aaron fourscore and three years old, when they spoke unto Pharaoh” (Exodus 7:7)."},
  {skill:"Understanding the Story",
   q:"At which plague could Pharaoh's magicians no longer copy what Hashem did — and what did they say to Pharaoh?",
   options:["At the lice (gnats); “This is the finger of God”","At the blood; “This is the finger of God”","At the frogs; “This is the finger of God”"], answer:0,
   model:"The magicians tried to bring forth gnats “but they could not” — and said, “This is the finger of God” (Exodus 8:14–15)."},
  {skill:"Understanding the Story",
   q:"After the hail, Pharaoh called Moshe and Aharon and said something he had never said before. What was it?",
   options:["“Your God is stronger than my magicians”","“I have sinned this time; the LORD is righteous, and I and my people are wicked”","“I will never let the people go”"], answer:1,
   model:"“I have sinned this time; the LORD is righteous, and I and my people are wicked” (Exodus 9:27) — yet when the hail ceased, his heart hardened again."}
];
const ADULT_REFLECTION = "One question to sit with, from this week's book: Hashem's promises came before a single plague — “I will bring you out… I will redeem you… I will take you to Me for a people.” What promise are you still waiting to see kept, and what helps you keep trusting it?";

/* ===== Profile + mastery state (localStorage) ===== */
const LS_KEY = "yeshivaLoopV1.v1";
let store = {};
try { store = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch(e) { store = {}; }
if (!store.profiles) store.profiles = {};
/* Privacy gate (2026-12-21): the Classroom's rule — no verified
   session, no child data. A signed-out visitor's yeshiva store is
   wiped and memory-only; the public Torah content still shows. */
function bolkSessionActiveY() {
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
const GUEST_LOCK_Y = !bolkSessionActiveY();
if (GUEST_LOCK_Y) { try { localStorage.removeItem(LS_KEY); } catch(e){} store = { profiles: {} }; }
let profile = GUEST_LOCK_Y ? "" : (store.lastProfile || "");
function save(){ if (GUEST_LOCK_Y) return; store.lastProfile = profile; try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch(e){} }
function prof(){ if(!profile) return null; if(!store.profiles[profile]) store.profiles[profile] = {kids:{}, adult:{}, little:{heard:{}}}; return store.profiles[profile]; }
function todayStr(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function skillLevel(rec){
  if(!rec || !rec.seen) return "Not started";
  if((rec.proficientDays||[]).length >= 2) return "Mastered";
  if((rec.proficientDays||[]).length === 1) return "Proficient";
  if(rec.familiar) return "Familiar";
  return "Introduced";
}
function recordSkill(bucket, skill, allFirstTry){
  const p = prof(); if(!p) return;
  if(!p[bucket][skill]) p[bucket][skill] = {seen:false, familiar:false, proficientDays:[]};
  const rec = p[bucket][skill];
  rec.seen = true;
  if(allFirstTry){ const t = todayStr(); if(!rec.proficientDays.includes(t)) rec.proficientDays.push(t); }
  else { rec.familiar = true; }
  save();
}
window.BOLK_setYeshivaProfile = function(name, birthDate){
  var v = (name || "").trim();
  if (!v) return;
  /* Same identity key as the Classroom ledger: name + birthdate. */
  profile = v.toLowerCase() + "|" + (birthDate || "");
  prof(); save(); renderResults("kids"); renderResults("adult");
};
var pageProfile = window.BOLK_getProfile ? window.BOLK_getProfile() : null;
if (pageProfile) {
  profile = pageProfile.name.trim().toLowerCase() + "|" + (pageProfile.birthDate || "");
  prof(); save();
}

/* ===== Tabs (scoped to this section) ===== */
document.querySelectorAll("#yeshivaLoop .yv-tabs button").forEach(function(b){
  b.addEventListener("click", function(){
    document.querySelectorAll("#yeshivaLoop .yv-tabs button").forEach(function(x){ x.classList.remove("on"); });
    b.classList.add("on");
    document.querySelectorAll("#yeshivaLoop .yv-view").forEach(function(s){ s.classList.remove("on"); });
    document.getElementById("yvView-" + b.dataset.yvView).classList.add("on");
  });
});

/* ===== Learn view: verses + word cards ===== */
const vwrap = document.getElementById("yvVerses");
VERSES.forEach(function(v){
  const row = document.createElement("div");
  row.className = "verse"; row.tabIndex = 0;
  row.innerHTML = '<span class="ref">Exodus ' + v.ref + '</span>' +
    '<div class="he" lang="he">' + v.he + '</div>' +
    '<div class="en">' + v.en;
  function pick(){ vwrap.querySelectorAll(".verse").forEach(x=>x.classList.remove("active")); row.classList.add("active"); }
  row.addEventListener("click", pick);
  row.addEventListener("keydown", function(e){ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); pick(); } });
  vwrap.appendChild(row);
});
const wwrap = document.getElementById("yvWords");
WORDS.forEach(function(w){
  const c = document.createElement("div");
  c.className = "wordcard"; c.tabIndex = 0;
  c.innerHTML = '<span class="whe" lang="he">' + w.he + '</span><span class="wname">' + w.name + '</span>' +
    '<span class="wgloss">' + w.gloss + '</span><span class="wact">' + w.act + '</span>';
  function flip(){ c.classList.toggle("open"); }
  c.addEventListener("click", flip);
  c.addEventListener("keydown", function(e){ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); flip(); } });
  wwrap.appendChild(c);
});

/* ===== Shared test runner (no fail state; wrong -> narrow and retry; feedback models the answer) ===== */
function runTest(cfg){
  const body = document.getElementById(cfg.bodyId), prog = document.getElementById(cfg.progId);
  let i = 0; const firstTry = cfg.questions.map(()=>true);
  function renderResult(){
    prog.textContent = cfg.doneLabel;
    const skills = [];
    cfg.questions.forEach(q=>{ if(!skills.includes(q.skill)) skills.push(q.skill); });
    let html = "<h2>" + cfg.doneTitle + "</h2><p>" + cfg.doneText + "</p><ul class='skills'>";
    skills.forEach(function(s){
      const idxs = cfg.questions.map((q,j)=>q.skill===s?j:-1).filter(j=>j>=0);
      recordSkill(cfg.bucket, s, idxs.every(j=>firstTry[j]));
      const rec = prof() ? prof()[cfg.bucket][s] : null;
      const lvl = skillLevel(rec);
      html += "<li><span>" + s + "</span><span class='lvl" + (lvl==="Mastered"?" mastered":"") + "'>" + lvl + "</span></li>";
    });
    html += "</ul>";
    if(cfg.reflection){
      html += "<h3>A moment to reflect</h3><p>" + cfg.reflection + "</p>" +
        "<textarea id='reflText' placeholder='Write a few words…'></textarea>" +
        "<div style='margin-top:10px'><button class='yv-btn' id='reflSave' type='button'>Save my reflection</button> <span id='reflMsg'></span></div>";
    }
    html += "<div style='margin-top:16px'><button class='yv-btn' id='againBtn' type='button'>" + cfg.againLabel + "</button></div>";
    body.innerHTML = html;
    body.querySelector("#againBtn").addEventListener("click", function(){ i = 0; cfg.questions.forEach((_,j)=>firstTry[j]=true); renderQ(); });
    if(cfg.reflection){
      const p = prof();
      const ta = body.querySelector("#reflText");
      if(p && p.adultReflection) ta.value = p.adultReflection;
      body.querySelector("#reflSave").addEventListener("click", function(){
        const p2 = prof(); if(p2){ p2.adultReflection = ta.value; save(); }
        body.querySelector("#reflMsg").textContent = "Saved under your name. A blessing written down is a blessing on its way.";
      });
    }
  }
  function renderQ(){
    if(i >= cfg.questions.length){ renderResult(); return; }
    const q = cfg.questions[i];
    prog.textContent = cfg.progLabel + " " + (i+1) + " of " + cfg.questions.length + " · " + q.skill;
    let html = "<div class='qtext'>" + (q.bighe ? "<span class='bighe' lang='he'>" + q.bighe + "</span>" : "") + q.q + "</div><div class='opts'>";
    q.options.forEach(function(o, j){ html += "<button type='button' data-j='" + j + "'>" + o + "</button>"; });
    html += "</div><div class='feedback' aria-live='polite'></div><div class='nextrow'><button class='yv-btn' id='nextBtn' type='button'>Next →</button></div>";
    body.innerHTML = html;
    const fb = body.querySelector(".feedback"), next = body.querySelector(".nextrow");
    body.querySelectorAll(".opts button").forEach(function(btn){
      btn.addEventListener("click", function(){
        const j = Number(btn.dataset.j);
        if(j === q.answer){
          btn.classList.add("right");
          body.querySelectorAll(".opts button").forEach(b=>b.classList.add("off"));
          btn.classList.remove("off");
          fb.className = "feedback show good";
          fb.textContent = "✓ " + q.model;
          next.classList.add("show");
        } else {
          firstTry[i] = false;
          btn.classList.add("off");
          fb.className = "feedback show retry";
          fb.textContent = "Not yet — " + (q.hint || "take another look at the options and try again. There is no penalty for another try.");
        }
      });
    });
    body.querySelector("#nextBtn").addEventListener("click", function(){ i++; renderQ(); });
  }
  window["renderResults_" + cfg.bucket] = function(){ if(i >= cfg.questions.length) renderResult(); };
  renderQ();
}
function renderResults(bucket){
  const f = window["renderResults_" + bucket];
  if(f) f();
}
runTest({bodyId:"yvKidsBody", progId:"yvKidsProg", bucket:"kids", questions:KIDS_Q,
  progLabel:"Question", doneLabel:"Test complete", doneTitle:"You finished the Va'era test! ⭐",
  doneText:"Every question you answered is a skill growing. A skill becomes <b>Mastered</b> when you show it cleanly on two different days — so come back another day and show it again!",
  againLabel:"Take the test again"});
runTest({bodyId:"yvAdultBody", progId:"yvAdultProg", bucket:"adult", questions:ADULT_Q,
  progLabel:"Question", doneLabel:"Assessment complete", doneTitle:"Your Va'era learning, by skill",
  doneText:"This is a mastery record, not a grade. Retake any time — a retake counts fully, and a skill is Mastered when it is shown cleanly on two different days.",
  againLabel:"Retake the assessment", reflection: ADULT_REFLECTION});

/* ===== Little Ones: Show What You Know (oral, parent-scored, no score for the child) ===== */
(function(){
  const body = document.getElementById("yvLittleBody");
  const ITEMS = [
    {type:"hear",
     title:"Game 1 · Hear the Word",
     grown:"Grown-up: say the word out loud yourself: Tzefarde'a!",
     word:"צפרדע", wordName:"Tzefarde'a",
     prompt:"Which picture is the Tzefarde'a?",
     options:[{pic:"🐸", cap:"Frog", right:true},{pic:"🐟", cap:"Fish", right:false},{pic:"🌙", cap:"Moon", right:false}],
     yes:"Yes! The frogs came up all over Egypt! 🐸"},
    {type:"say",
     title:"Game 2 · Say the Word",
     grown:"Grown-up: this one is all voice. Your child says the word out loud — then you tap what you heard.",
     bighe:"דם", bigcap:"Dam — Blood",
     prompt:"Say this word out loud!"},
    {type:"picture",
     title:"Game 3 · Find the Word",
     grown:"Grown-up: read the line out loud, and let your child tap the right word.",
     prompt:"All the water in the river turned to blood. Tap the word that means blood.",
     options:[{pic:"", cap:"דם", right:true},{pic:"", cap:"מטה", right:false},{pic:"", cap:"צפרדע", right:false}],
     yes:"Yes! דם — Dam — blood!"}
  ];
  let step = 0;
  function heard(n, val){
    const p = prof(); if(p){ p.little.heard[n] = val; p.little.lastDate = todayStr(); save(); }
  }
  function delight(){
    body.innerHTML = "<div class='delight show'><div class='burst'>⭐🌟⭐</div>" +
      "<h3>You showed what you know!</h3><p>Kol hakavod — what a learner you are!</p>" +
      "<button class='yv-btn' id='littleAgain' type='button'>Play again</button></div>" +
      "<details class='parentnotes'><summary>For grown-ups — today's showing</summary><div id='littleSummary'></div></details>";
    const p = prof(); const names = {1:"Heard the word Tevah and found the basket", 2:"Said the word Esh out loud", 3:"Found the word Esh in the Parasha line"};
    let s = "<ul style='margin:8px 0;padding-left:20px'>";
    [1,2,3].forEach(function(n){ s += "<li>" + names[n] + ": " + (p && p.little.heard[n] ? "Heard it ✓" : "Not yet — a good thing to practice together") + "</li>"; });
    s += "</ul><p style='font-size:14px'>Saved under the learning name above. Nothing here is a score — it is a note of what to celebrate and what to practice.</p>";
    document.getElementById("littleSummary").innerHTML = s;
    document.getElementById("littleAgain").addEventListener("click", function(){ step = 0; render(); });
  }
  function parentRow(n){
    return "<div class='parentrow show'><p style='margin:0 0 6px'><b>Grown-up:</b> did your child say it or show it?</p>" +
      "<button class='yv-btn' data-h='1' type='button'>Heard it ✓</button>" +
      "<button class='yv-btn ghost' data-h='0' type='button'>Not yet — let's practice</button></div>";
  }
  function wireParent(n){
    body.querySelectorAll(".parentrow [data-h]").forEach(function(b){
      b.addEventListener("click", function(){
        if(b.dataset.h === "1"){ heard(n, true); step++; (step >= ITEMS.length) ? delight() : render(); }
        else { heard(n, false); render(); }
      });
    });
  }
  function render(){
    const it = ITEMS[step];
    let html = "<p class='progress'>Game " + (step+1) + " of 3</p><h3>" + it.title + "</h3><p>" + it.grown + "</p>";
    if(it.type === "say"){
      html += "<span class='bighe' lang='he' style='font-size:56px;font-family:\"Times New Roman\",serif;text-align:center;display:block'>" + it.bighe + "</span>" +
        "<p style='text-align:center;font-weight:800;font-size:19px'>" + it.bigcap + "</p><p style='text-align:center' class='qtext'>" + it.prompt + "</p>" + parentRow(step+1);
      body.innerHTML = html; wireParent(step+1); return;
    }
    html += "<p class='qtext'>" + it.prompt + "</p><div class='picgrid'>";
    it.options.forEach(function(o, j){
      html += "<button class='piccard' type='button' data-j='" + j + "'>" + (o.pic ? "<span class='pic'>" + o.pic + "</span>" : "") + "<span class='cap' " + (o.pic ? "" : "lang='he' style='font-size:30px;font-family:\"Times New Roman\",serif'") + ">" + o.cap + "</span></button>";
    });
    html += "</div><div class='feedback' aria-live='polite'></div><div id='prow'></div>";
    body.innerHTML = html;
    const fb = body.querySelector(".feedback");
    body.querySelectorAll(".piccard").forEach(function(c, j){
      c.addEventListener("click", function(){
        if(it.options[j].right){
          c.classList.add("right");
          fb.className = "feedback show good"; fb.textContent = it.yes;
          document.getElementById("prow").innerHTML = parentRow(step+1);
          wireParent(step+1);
        } else {
          fb.className = "feedback show retry";
          fb.textContent = "Not yet — listen again, and try another one. You can do it!";
        }
      });
    });
  }
  render();
})();
