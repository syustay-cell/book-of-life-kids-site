/* Yeshiva Loop — this week's Parsha (Shemot): learn inside the scroll, then
   take the weekly test. Integrated from the staged Yeshiva Loop v1 prototype
   (hidden_files/yeshiva-loop-v1-2026-12-19/index.html) with the same content
   and rules — verses byte-exact from the site's content/portion-data.js,
   questions from the approved Vayechi 5-12 package. Two changes from the
   prototype: (1) the learner name comes from the Classroom page's picker
   above (window.BOLK_setYeshivaProfile); progress still saves per name in
   localStorage. (2) Little Ones Game 1 speaks through the grown-up, not the
   device speech voice — this page never uses speech synthesis. */
"use strict";
/* ===== Scroll data: embedded byte-exact from the site's scroll text (Shemot, portion_texts; formerly content/portion-data.js) ===== */
const VERSES = [{"ref": "1:1", "he": "וְאֵ֗לֶּה שְׁמוֹת֙ בְּנֵ֣י יִשְׂרָאֵ֔ל הַבָּאִ֖ים מִצְרָ֑יְמָה אֵ֣ת יַעֲקֹ֔ב אִ֥ישׁ וּבֵית֖וֹ בָּֽאוּ׃", "tr": "", "en": "NOW THESE are the names of the sons of Israel, who came into Egypt with Jacob; every man came with his household:"}, {"ref": "2:3", "he": "וְלֹא־יָכְלָ֣ה עוֹד֮ הַצְּפִינוֹ֒ וַתִּֽקַּֽח־לוֹ֙ תֵּ֣בַת גֹּ֔מֶא וַתַּחְמְרָ֥ה בַחֵמָ֖ר וּבַזָּ֑פֶת וַתָּ֤שֶׂם בָּהּ֙ אֶת־הַיֶּ֔לֶד וַתָּ֥שֶׂם בַּסּ֖וּף עַל־שְׂפַ֥ת הַיְאֹֽר׃", "tr": "", "en": "And when she could not longer hide him, she took for him an ark of bulrushes, and daubed it with slime and with pitch; and she put the child therein, and laid it in the flags by the river’s brink."}, {"ref": "2:4", "he": "וַתֵּתַצַּ֥ב אֲחֹת֖וֹ מֵרָחֹ֑ק לְדֵעָ֕ה מַה־יֵּעָשֶׂ֖ה לֽוֹ׃", "tr": "", "en": "And his sister stood afar off, to know what would be done to him."}, {"ref": "2:5", "he": "וַתֵּ֤רֶד בַּת־פַּרְעֹה֙ לִרְחֹ֣ץ עַל־הַיְאֹ֔ר וְנַעֲרֹתֶ֥יהָ הֹלְכֹ֖ת עַל־יַ֣ד הַיְאֹ֑ר וַתֵּ֤רֶא אֶת־הַתֵּבָה֙ בְּת֣וֹךְ הַסּ֔וּף וַתִּשְׁלַ֥ח אֶת־אֲמָתָ֖הּ וַתִּקָּחֶֽהָ", "tr": "", "en": "And the daughter of Pharaoh came down to bathe in the river; and her maidens walked along by the river-side; and she saw the ark among the flags, and sent her handmaid to fetch it."}, {"ref": "2:6", "he": "וַתִּפְתַּח֙ וַתִּרְאֵ֣הוּ אֶת־הַיֶּ֔לֶד וְהִנֵּה־נַ֖עַר בֹּכֶ֑ה וַתַּחְמֹ֣ל עָלָ֔יו וַתֹּ֕אמֶר מִיַּלְדֵ֥י הָֽעִבְרִ֖ים זֶֽה׃", "tr": "", "en": "And she opened it, and saw it, even the child; and behold a boy that wept. And she had compassion on him, and said: ‘This is one of the Hebrews’children.’"}, {"ref": "2:10", "he": "וַיִגְדַּ֣ל הַיֶּ֗לֶד וַתְּבִאֵ֙הוּ֙ לְבַת־פַּרְעֹ֔ה וַֽיְהִי־לָ֖הּ לְבֵ֑ן וַתִּקְרָ֤א שְׁמוֹ֙ מֹשֶׁ֔ה וַתֹּ֕אמֶר כִּ֥י מִן־הַמַּ֖יִם מְשִׁיתִֽהוּ׃", "tr": "", "en": "And the child grew, and she brought him unto Pharaoh’s daughter, and he became her son. And she called his name Moses, and said: ‘Because I drew him out of the water.’"}];

/* ===== Words of the Week: the approved Vayechi 5–12 package's workbook pages ===== */
const WORDS = [
  {he:"ברכה", name:"Berakhah", gloss:"Blessing", act:"From the workbook: Match and trace — Hebrew word to picture and English"},
  {he:"אפרים", name:"Ephraim", gloss:"Ephraim — the younger brother", act:"From the workbook: Trace, then write the Hebrew word"},
  {he:"מנשה", name:"Menasheh", gloss:"Menasheh — the firstborn", act:"From the workbook: Matching — Hebrew word to picture and English"},
  {he:"דג", name:"Dag", gloss:"Fish", act:"From the workbook: Count, match, and trace — short phrase practice"},
  {he:"חסד", name:"Khesed", gloss:"Kindness", act:"From the workbook: Match and do — a kindness mitzvah you can do today"}
];

/* ===== Flagship test, ages 5–12: the package's own quiz + workbook + story,
         plus exactly ONE review question from last week's Parsha, Vayigash ===== */
const KIDS_Q = [
  {skill:"The Story of Vayechi",
   q:"Where did Yaakov ask Yosef to bury him?",
   options:["In Mitzrayim, close to Yosef","In Ma'arat HaMakhpelah, in Eretz Yisrael","By a spring, like a fruitful branch"],
   answer:1,
   model:"Yaakov asked to rest with his fathers in Ma'arat HaMakhpelah, in Eretz Yisrael — not in Mitzrayim.",
   hint:"Think about the promise Yaakov asked Yosef to make. Listen again: he did NOT want to stay in Mitzrayim."},
  {skill:"The Story of Vayechi",
   q:"What were the names of Yosef's two sons whom Yaakov blessed?",
   options:["Reuven and Shimon","Dan and Gad","Ephraim and Menasheh"],
   answer:2,
   model:"Ephraim and Menasheh — Yosef's two sons. Yaakov counted them like his own sons.",
   hint:"Yosef brought his two boys to Yaakov's bed. Their names are two of this week's Hebrew words."},
  {skill:"The Story of Vayechi",
   q:"Which son's blessing is pictured with a lion?",
   options:["Yosef — a fruitful branch","Yehudah — a lion","Binyamin — a wolf"],
   answer:1,
   model:"Yehudah! His blessing pictures a lion, and kings would come from him.",
   hint:"Each son got the picture that fit him. One was a lion, one a fruitful branch, one a wolf."},
  {skill:"Finishing the Book",
   q:"What do we call out when we finish Sefer Bereishit?",
   options:["Shabbat Shalom!","Khazak, khazak, v'nitkhazek — be strong!","L'chaim!"],
   answer:1,
   model:"“Khazak, khazak, v'nitkhazek — be strong!” We finish Sefer Bereishit and grow stronger together.",
   hint:"Vayechi is the very last Parsha of Bereishit. We call out words that mean: be strong!"},
  {skill:"Hebrew Words of Vayechi", bighe:"דג",
   q:"What does this Hebrew word mean?",
   options:["Kindness","Blessing","Fish"],
   answer:2,
   model:"Dag means fish — “May they multiply like fish!”",
   hint:"It is one of the Words of the Week. Yaakov blessed the boys to multiply like… this."},
  {skill:"Hebrew Words of Vayechi", bighe:"חסד",
   q:"What does this Hebrew word mean?",
   options:["Fish","Kindness","Blessing"],
   answer:1,
   model:"Khesed means kindness — like Yosef, who fed and forgave his brothers.",
   hint:"It is the word for what Yosef did for his brothers at the end of the story."},
  {skill:"The Story of Vayechi",
   q:"Why do parents bless boys to be like Ephraim and Menasheh?",
   options:["Because they were the oldest brothers","Because they loved each other and were not jealous of the blessing","Because they lived in a palace"],
   answer:1,
   model:"They loved each other and were not jealous of the blessing — that is why parents still bless their boys to be like them.",
   hint:"Yaakov put his right hand on the younger brother. How did the brothers feel about it?"},
  {skill:"Last Week — Vayigash",
   q:"Last week, in Vayigash, what did Yosef finally say to his brothers?",
   options:["“I am Yosef”","“Please leave Mitzrayim”","“Bring me a gift”"],
   answer:0,
   model:"In Vayigash, Yosef said, “I am Joseph” (Genesis 45:3) — and this week we see his kindness to his whole family.",
   hint:"For years the brothers did not know who the ruler of Mitzrayim really was. Last week, he told them."}
];

/* ===== Grown-ups' test: Vayechi — scroll, vocabulary, understanding, reflection ===== */
const ADULT_Q = [
  {skill:"Reading the Scroll",
   q:"In the opening verse of Vayechi (Genesis 47:28), how many years did Yaakov live in Egypt?",
   options:["Twelve","Seventeen","Forty"], answer:1,
   model:"Seventeen — “And Jacob lived in the land of Egypt seventeen years” (Genesis 47:28)."},
  {skill:"Reading the Scroll",
   q:"In his blessing (Genesis 48:16), Yaakov asks that “the angel who redeemed me from all evil” should…",
   options:["carry his bones up to the Land","bow down upon the bed's head","bless the lads"], answer:2,
   model:"“The angel who hath redeemed me from all evil, bless the lads” (Genesis 48:16)."},
  {skill:"Vayechi Vocabulary",
   q:"What does the word דג mean?",
   options:["Blessing","Fish","Kindness"], answer:1,
   model:"Dag — fish. Yaakov blessed the boys to multiply like fish."},
  {skill:"Vayechi Vocabulary",
   q:"What does the word ברכה mean?",
   options:["Blessing","Fish","Kindness"], answer:0,
   model:"Berakhah — a blessing: Hashem's gift passed on with loving words, as Yaakov blessed his children."},
  {skill:"Vayechi Vocabulary",
   q:"Menasheh was…",
   options:["Yosef's younger son","Yaakov's youngest brother","Yosef's firstborn — the older son"], answer:2,
   model:"Menasheh the older, and Ephraim the younger — which is why Yaakov's crossed hands surprised Yosef."},
  {skill:"Understanding the Story",
   q:"Why did Yaakov cross his hands when he blessed the boys?",
   options:["Because his eyes were dim and he could not see","To place his right hand on Ephraim, the younger","So that he could bless Yosef first"], answer:1,
   model:"Yaakov crossed his hands on purpose — his right hand on Ephraim, the younger, and his left on Menasheh."},
  {skill:"Understanding the Story",
   q:"Yaakov was buried in Ma'arat HaMakhpelah, beside…",
   options:["Sarah","Rivkah","Leah"], answer:2,
   model:"Beside Leah — just as he had asked, in the cave where Avraham and Sarah, Yitzchak and Rivkah rested."},
  {skill:"Understanding the Story",
   q:"Which mitzvah do we learn from Yosef hurrying to visit his father when Yaakov was sick?",
   options:["Lo Titor — not holding a grudge","Bikur Kholim — visiting the sick","Khesed Shel Emes — kindness for someone who has died"], answer:1,
   model:"Bikur Kholim. When Yosef heard Yaakov was sick, he hurried to him — and brought his sons along."},
  {skill:"Understanding the Story",
   q:"After Yaakov's death, how did Yosef answer his brothers' fear that he would punish them?",
   options:["He punished them for selling him","He sent them back to the land of Canaan","He comforted them, and promised to provide for them and their little ones"], answer:2,
   model:"“You thought of harm, but Hashem meant it for good… I will provide for you and your little ones.”"}
];
const ADULT_REFLECTION = "One question to sit with, from this week's book: What kind, true blessing would you like to give your family this week?";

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
    '<div class="en">' + v.en + '</div>' +
    '<div class="tr">Sound-out line — coming soon</div>';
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
  progLabel:"Question", doneLabel:"Test complete", doneTitle:"You finished the Vayechi test! ⭐",
  doneText:"Every question you answered is a skill growing. A skill becomes <b>Mastered</b> when you show it cleanly on two different days — so come back another day and show it again!",
  againLabel:"Take the test again"});
runTest({bodyId:"yvAdultBody", progId:"yvAdultProg", bucket:"adult", questions:ADULT_Q,
  progLabel:"Question", doneLabel:"Assessment complete", doneTitle:"Your Vayechi learning, by skill",
  doneText:"This is a mastery record, not a grade. Retake any time — a retake counts fully, and a skill is Mastered when it is shown cleanly on two different days.",
  againLabel:"Retake the assessment", reflection: ADULT_REFLECTION});

/* ===== Little Ones: Show What You Know (oral, parent-scored, no score for the child) ===== */
(function(){
  const body = document.getElementById("yvLittleBody");
  const ITEMS = [
    {type:"hear",
     title:"Game 1 · Hear the Word",
     grown:"Grown-up: say the word out loud yourself: Dag!",
     word:"דג", wordName:"Dag",
     prompt:"Which picture is the Dag?",
     options:[{pic:"🐟", cap:"Fish", right:true},{pic:"🦁", cap:"Lion", right:false},{pic:"🍞", cap:"Bread", right:false}],
     yes:"Yes! Dag is a fish! 🐟"},
    {type:"say",
     title:"Game 2 · Say the Word",
     grown:"Grown-up: this one is all voice. Your child says the word out loud — then you tap what you heard.",
     bighe:"ברכה", bigcap:"Berakhah — Blessing",
     prompt:"Say this word out loud!"},
    {type:"picture",
     title:"Game 3 · Find the Word",
     grown:"Grown-up: read the line out loud, and let your child tap the right word.",
     prompt:"Yaakov blessed the boys to multiply like fish. Tap the word that means fish.",
     options:[{pic:"", cap:"דג", right:true},{pic:"", cap:"חסד", right:false},{pic:"", cap:"ברכה", right:false}],
     yes:"Yes! דג — Dag — fish! 🐟"}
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
    const p = prof(); const names = {1:"Heard the word Dag and found the fish", 2:"Said the word Berakhah out loud", 3:"Found the word Dag in the Parsha line"};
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
