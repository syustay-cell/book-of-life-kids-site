/* Yeshiva Loop — this week's Parsha (Shemot): learn inside the scroll, then
   take the weekly test. Integrated from the staged Yeshiva Loop v1 prototype
   (hidden_files/yeshiva-loop-v1-2026-12-19/index.html) with the same content
   and rules — verses byte-exact from the site's content/portion-data.js,
   questions from the approved Shemot 5-12 package. Two changes from the
   prototype: (1) the learner name comes from the Classroom page's picker
   above (window.BOLK_setYeshivaProfile); progress still saves per name in
   localStorage. (2) Little Ones Game 1 speaks through the grown-up, not the
   device speech voice — this page never uses speech synthesis. */
"use strict";
/* ===== Scroll data: embedded byte-exact from the site's scroll text (Shemot, portion_texts; formerly content/portion-data.js) ===== */
const VERSES = [{"ref": "1:1", "he": "וְאֵ֗לֶּה שְׁמוֹת֙ בְּנֵ֣י יִשְׂרָאֵ֔ל הַבָּאִ֖ים מִצְרָ֑יְמָה אֵ֣ת יַעֲקֹ֔ב אִ֥ישׁ וּבֵית֖וֹ בָּֽאוּ׃", "tr": "", "en": "NOW THESE are the names of the sons of Israel, who came into Egypt with Jacob; every man came with his household:"}, {"ref": "2:3", "he": "וְלֹא־יָכְלָ֣ה עוֹד֮ הַצְּפִינוֹ֒ וַתִּֽקַּֽח־לוֹ֙ תֵּ֣בַת גֹּ֔מֶא וַתַּחְמְרָ֥ה בַחֵמָ֖ר וּבַזָּ֑פֶת וַתָּ֤שֶׂם בָּהּ֙ אֶת־הַיֶּ֔לֶד וַתָּ֥שֶׂם בַּסּ֖וּף עַל־שְׂפַ֥ת הַיְאֹֽר׃", "tr": "", "en": "And when she could not longer hide him, she took for him an ark of bulrushes, and daubed it with slime and with pitch; and she put the child therein, and laid it in the flags by the river’s brink."}, {"ref": "2:4", "he": "וַתֵּתַצַּ֥ב אֲחֹת֖וֹ מֵרָחֹ֑ק לְדֵעָ֕ה מַה־יֵּעָשֶׂ֖ה לֽוֹ׃", "tr": "", "en": "And his sister stood afar off, to know what would be done to him."}, {"ref": "2:5", "he": "וַתֵּ֤רֶד בַּת־פַּרְעֹה֙ לִרְחֹ֣ץ עַל־הַיְאֹ֔ר וְנַעֲרֹתֶ֥יהָ הֹלְכֹ֖ת עַל־יַ֣ד הַיְאֹ֑ר וַתֵּ֤רֶא אֶת־הַתֵּבָה֙ בְּת֣וֹךְ הַסּ֔וּף וַתִּשְׁלַ֥ח אֶת־אֲמָתָ֖הּ וַתִּקָּחֶֽהָ", "tr": "", "en": "And the daughter of Pharaoh came down to bathe in the river; and her maidens walked along by the river-side; and she saw the ark among the flags, and sent her handmaid to fetch it."}, {"ref": "2:6", "he": "וַתִּפְתַּח֙ וַתִּרְאֵ֣הוּ אֶת־הַיֶּ֔לֶד וְהִנֵּה־נַ֖עַר בֹּכֶ֑ה וַתַּחְמֹ֣ל עָלָ֔יו וַתֹּ֕אמֶר מִיַּלְדֵ֥י הָֽעִבְרִ֖ים זֶֽה׃", "tr": "", "en": "And she opened it, and saw it, even the child; and behold a boy that wept. And she had compassion on him, and said: ‘This is one of the Hebrews’children.’"}, {"ref": "2:10", "he": "וַיִגְדַּ֣ל הַיֶּ֗לֶד וַתְּבִאֵ֙הוּ֙ לְבַת־פַּרְעֹ֔ה וַֽיְהִי־לָ֖הּ לְבֵ֑ן וַתִּקְרָ֤א שְׁמוֹ֙ מֹשֶׁ֔ה וַתֹּ֕אמֶר כִּ֥י מִן־הַמַּ֖יִם מְשִׁיתִֽהוּ׃", "tr": "", "en": "And the child grew, and she brought him unto Pharaoh’s daughter, and he became her son. And she called his name Moses, and said: ‘Because I drew him out of the water.’"}];

/* ===== Words of the Week: the approved Shemot 5–12 package's workbook pages ===== */
const WORDS = [
  {he:"שמות", name:"Shemot", gloss:"Names — the name of this week's Parsha", act:"From the workbook: Match and trace — Hebrew word to picture and English"},
  {he:"משה", name:"Moshe", gloss:"Moshe — drawn out of the water", act:"From the workbook: Trace, then write the Hebrew word"},
  {he:"תבה", name:"Teivah", gloss:"Ark — the little ark on the river", act:"From the workbook: Matching — Hebrew word to picture and English"},
  {he:"סנה", name:"Sneh", gloss:"The burning bush", act:"From the workbook: Count, match, and trace — short phrase practice"},
  {he:"אש", name:"Esh", gloss:"Fire", act:"From the workbook: Match and trace — the fire that did not burn up the bush"}
];

/* ===== Flagship test, ages 5–12: the package's own quiz + workbook + story,
         plus exactly ONE review question from last week's Parsha, Vayechi ===== */
const KIDS_Q = [
  {skill:"The Story of Shemot",
   q:"Why did the new Pharaoh make the children of Israel into slaves?",
   options:["Because they had done something wrong","Because they had grown many, and he was afraid of them","Because they asked him for work"],
   answer:1,
   model:"Pharaoh saw how many the children of Israel had grown, and he was afraid — so he made them slaves and worked them hard (Exodus 1:9–11).",
   hint:"Pharaoh was not angry about something they did. He was afraid of how MANY they had become."},
  {skill:"The Story of Shemot",
   q:"What did baby Moshe's mother put him in, to keep him safe?",
   options:["A wooden boat","A little teivah — an ark of reeds, sealed with pitch","A basket of gold"],
   answer:1,
   model:"A teivah — a little ark of bulrushes, daubed with slime and pitch, and laid in the reeds by the river (Exodus 2:3).",
   hint:"It is one of this week's Hebrew words. His sister stood nearby to watch over it."},
  {skill:"The Story of Shemot",
   q:"Who found baby Moshe in the river?",
   options:["Pharaoh himself","Pharaoh's daughter, who had come down to bathe","A fisherman"],
   answer:1,
   model:"Pharaoh's daughter found him. She had compassion on him, and she named him Moshe — “because I drew him out of the water” (Exodus 2:5–10).",
   hint:"Someone from Pharaoh's own house came down to the river to bathe."},
  {skill:"A New Book Begins",
   q:"Shemot is the first Parsha of which book of the Torah?",
   options:["Bereishit — Genesis, the first book","Shemot — Exodus, the second book","Vayikra — Leviticus, the third book"],
   answer:1,
   model:"Shemot — Exodus — the second book of the Torah. Its name means “Names.”",
   hint:"Last week we finished the FIRST book and called out Khazak. This week a new book begins."},
  {skill:"Hebrew Words of Shemot", bighe:"תבה",
   q:"What does this Hebrew word mean?",
   options:["Fire","Ark — the little basket-boat","Names"],
   answer:1,
   model:"Teivah means ark — the little ark that kept baby Moshe safe on the river.",
   hint:"It is one of the Words of the Week — the thing Moshe's mother made for him."},
  {skill:"Hebrew Words of Shemot", bighe:"סנה",
   q:"What does this Hebrew word mean?",
   options:["The burning bush","A shepherd's staff","A river"],
   answer:0,
   model:"Sneh means the bush — the burning bush that burned with fire but was not burned up.",
   hint:"Moshe saw it in the desert, and its fire did not burn it up."},
  {skill:"The Story of Shemot",
   q:"What did Moshe see at the burning bush that was so wondrous?",
   options:["The bush burned with fire, but the bush was not burned up","The bush turned into a tree of gold","The bush spoke with a lion's roar"],
   answer:0,
   model:"The bush burned with fire, and the bush was not consumed — and from the bush, Hashem called to Moshe (Exodus 3:2–4).",
   hint:"The fire was real — but what did NOT happen to the bush?"},
  {skill:"Last Week — Vayechi",
   q:"Last week, in Vayechi, what did we call out when we finished the book of Bereishit?",
   options:["“Khazak, khazak, v'nitkhazek — be strong!”","“Shabbat Shalom!”","“L'chaim!”"],
   answer:0,
   model:"“Khazak, khazak, v'nitkhazek — be strong!” We finished Bereishit strong — and now Shemot begins.",
   hint:"It is the call-out that means: be strong, be strong, and let us grow stronger!"}
];

/* ===== Grown-ups' test: Shemot — scroll, vocabulary, understanding, reflection ===== */
const ADULT_Q = [
  {skill:"Reading the Scroll",
   q:"The scroll opens (Exodus 1:1) with “the names of the sons of Israel, who came into Egypt…” — with whom does the verse say they came?",
   options:["With Moshe","With Yaakov — every man with his household","With Yosef alone"], answer:1,
   model:"“Who came into Egypt with Jacob; every man came with his household” (Exodus 1:1)."},
  {skill:"Reading the Scroll",
   q:"In Exodus 2:10, Pharaoh's daughter names the child Moshe. What reason does she give?",
   options:["“Because he will lead them out”","“Because I drew him out of the water”","“Because he was found among the reeds”"], answer:1,
   model:"“Because I drew him out of the water” (Exodus 2:10) — from the root mashah, to draw out."},
  {skill:"Shemot Vocabulary",
   q:"What does the word תבה mean?",
   options:["Ark — a little vessel that floats","A woven hat","A river reed"], answer:0,
   model:"Teivah — ark. The same word names Noah's ark; here it is the little ark of bulrushes (Exodus 2:3)."},
  {skill:"Shemot Vocabulary",
   q:"What does the word סנה mean?",
   options:["The bush — the burning bush","A burning lamp","A desert well"], answer:0,
   model:"Sneh — the bush that burned with fire and was not consumed (Exodus 3:2)."},
  {skill:"Shemot Vocabulary",
   q:"The name שמות — Shemot — means…",
   options:["Freedom","Names","Journeys"], answer:1,
   model:"Shemot means “Names” — the book opens with the names of the sons of Israel."},
  {skill:"Understanding the Story",
   q:"Why did Moshe's mother hide him for three months, and then place him in the teivah on the river?",
   options:["Because Pharaoh had commanded that Hebrew baby boys be cast into the river","Because there was no room in the house","Because she wanted Pharaoh's daughter to find him"], answer:0,
   model:"Pharaoh had commanded: “Every son that is born ye shall cast into the river” (Exodus 1:22). The teivah was her answer — hiding him on the very river of the decree."},
  {skill:"Understanding the Story",
   q:"Who stood watch over the teivah, and what did she do when Pharaoh's daughter found the baby?",
   options:["His mother; she ran and hid","His sister Miriam; she offered to find a Hebrew nurse — the baby's own mother","An Egyptian maid; she told Pharaoh"], answer:1,
   model:"Miriam stood afar off, to know what would be done to him (Exodus 2:4) — then stepped forward with the offer that brought Moshe back to his own mother, to nurse him."},
  {skill:"Understanding the Story",
   q:"At the burning bush, what did Hashem tell Moshe to do before anything else?",
   options:["Raise his staff","Remove his shoes, for the place was holy ground","Call Aaron to stand with him"], answer:1,
   model:"“Put off thy shoes from off thy feet, for the place whereon thou standest is holy ground” (Exodus 3:5)."},
  {skill:"Understanding the Story",
   q:"When Moshe asked what name he should tell the children of Israel, what name was he given?",
   options:["Ehyeh Asher Ehyeh — “I Will Be What I Will Be”","El Shaddai","The God of the Mountain"], answer:0,
   model:"“Ehyeh Asher Ehyeh” (Exodus 3:14) — “I Will Be What I Will Be”; and “Ehyeh hath sent me unto you.”"}
];
const ADULT_REFLECTION = "One question to sit with, from this week's book: Moshe turned aside to look at the burning bush. What wondrous thing might you be walking past — and what would it mean to stop, turn aside, and look?";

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
  progLabel:"Question", doneLabel:"Test complete", doneTitle:"You finished the Shemot test! ⭐",
  doneText:"Every question you answered is a skill growing. A skill becomes <b>Mastered</b> when you show it cleanly on two different days — so come back another day and show it again!",
  againLabel:"Take the test again"});
runTest({bodyId:"yvAdultBody", progId:"yvAdultProg", bucket:"adult", questions:ADULT_Q,
  progLabel:"Question", doneLabel:"Assessment complete", doneTitle:"Your Shemot learning, by skill",
  doneText:"This is a mastery record, not a grade. Retake any time — a retake counts fully, and a skill is Mastered when it is shown cleanly on two different days.",
  againLabel:"Retake the assessment", reflection: ADULT_REFLECTION});

/* ===== Little Ones: Show What You Know (oral, parent-scored, no score for the child) ===== */
(function(){
  const body = document.getElementById("yvLittleBody");
  const ITEMS = [
    {type:"hear",
     title:"Game 1 · Hear the Word",
     grown:"Grown-up: say the word out loud yourself: Teivah!",
     word:"תבה", wordName:"Teivah",
     prompt:"Which picture is the Teivah?",
     options:[{pic:"🧺", cap:"Basket", right:true},{pic:"🐟", cap:"Fish", right:false},{pic:"🌙", cap:"Moon", right:false}],
     yes:"Yes! The Teivah kept baby Moshe safe! 🧺"},
    {type:"say",
     title:"Game 2 · Say the Word",
     grown:"Grown-up: this one is all voice. Your child says the word out loud — then you tap what you heard.",
     bighe:"אש", bigcap:"Esh — Fire",
     prompt:"Say this word out loud!"},
    {type:"picture",
     title:"Game 3 · Find the Word",
     grown:"Grown-up: read the line out loud, and let your child tap the right word.",
     prompt:"The bush burned with fire, but it did not burn up. Tap the word that means fire.",
     options:[{pic:"", cap:"אש", right:true},{pic:"", cap:"תבה", right:false},{pic:"", cap:"שמות", right:false}],
     yes:"Yes! אש — Esh — fire! 🔥"}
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
    const p = prof(); const names = {1:"Heard the word Teivah and found the basket", 2:"Said the word Esh out loud", 3:"Found the word Esh in the Parsha line"};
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
