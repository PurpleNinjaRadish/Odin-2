// =====================================================================================================
// Di-Jestor: the page. Two ways to run, from one build:
//  - connected: served by Odin's server at /di-jestor/ (the teacher is signed in to Odin). Classes, needs and the
//    roadmap come from api/school; plans are saved in Odin (api/unitplans); checks are made as Odin sets
//    (api/sets, with the plan, the role and the skill), so DI-ana scans them and Odin scores them; days marked taught
//    mark the roadmap's lessons taught (api/lesson); the AI is Odin's (api/ai/chat).
//  - standalone demo (GitHub Pages): Odin's invented school, plans kept in this browser, AI called from the page.
// Nothing about students is kept on the device in connected mode.
// =====================================================================================================
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SUBJ = { reading: "Reading", math: "Math" };
  const OTHER_SUBJECTS = ["science", "social studies", "writing", "other"];
  const store = {
    get(k, d) { try { const v = localStorage.getItem("dijestor:" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("dijestor:" + k, JSON.stringify(v)); } catch (e) {} }
  };
  const S = {
    mode: "loading", data: null, odin: null, names: true, view: "home", msg: null, plans: [], plan: null, day: 0,
    ai: store.get("ai", { use: "builtin" }), aiKey: "", aiLinked: store.get("aiLinked", []), odinAi: null,
    wiz: null, busy: null, showPiece: null, editCheck: null
  };
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const fmtDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const cls = id => S.data.classes.find(c => c.id === (id || (S.plan && S.plan.classId)));
  const who = (c, code) => { const s = (c.students || []).find(x => x.code === code); return S.names && s ? s.name : code; };
  const say = (text, kind) => { S.msg = { text, kind: kind || "" }; };

  // ---------- Odin's server, when Di-Jestor is served by it ----------
  async function api(path, body) {
    const r = await fetch("../" + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" } : { credentials: "same-origin" });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (r.status === 401) { S.mode = "signin"; render(); throw new Error("Sign in to Odin again."); }
    if (!r.ok) throw new Error(j.error || `Odin answered ${r.status}.`);
    return j;
  }
  async function boot() {
    let health = null;
    if (!/github\.io$/.test(location.hostname)) {
      try { const r = await fetch("../api/health", { credentials: "same-origin" }); if (r.status === 401) { S.mode = "signin"; return render(); } if (r.ok) health = await r.json(); } catch (e) {}
    }
    if (health && health.app === "Odin") {
      S.mode = "server"; S.odin = health.version;
      try { S.data = await api("api/school"); } catch (e) { return; }
      S.plans = S.data.classes.flatMap(c => (c.unitPlans || []).map(p => Object.assign(p.plan, { saved: true })));
      try { S.odinAi = await api("api/ai/settings"); } catch (e) { S.odinAi = null; }
      if (S.ai.use !== "builtin") S.ai = { use: "odin" };
    } else {
      S.mode = "demo"; S.odin = DJ.odin.odinVersion;
      S.data = JSON.parse(JSON.stringify(DEMO));
      S.plans = store.get("demoPlans", []);
      if (S.ai.use === "odin") S.ai = { use: "builtin" };
      if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
    }
    render();
  }
  const savePlans = () => { if (S.mode === "demo") store.set("demoPlans", S.plans); };
  async function savePlan(p) {
    if (S.mode === "server") {
      await api("api/unitplans", { classId: p.classId, plan: Object.assign({}, p, { saved: undefined }) });
      p.saved = true;
    }
    const i = S.plans.findIndex(x => x.id === p.id);
    if (i >= 0) S.plans[i] = p; else S.plans.push(p);
    savePlans();
  }

  // ---------- AI ----------
  const aiName = () => S.ai.use === "builtin" ? "Built in (no AI)" : S.ai.use === "odin" ? (S.odinAi && S.odinAi.provider ? `Odin's AI (${(AI_BY_ID[S.odinAi.provider] || {}).name || S.odinAi.provider}${S.odinAi.model ? ", " + S.odinAi.model : ""})` : "Odin's AI")
    : `${(AI_BY_ID[S.ai.provider] || {}).name || "AI"} · ${S.ai.model || (AI_BY_ID[S.ai.provider] || {}).model || ""}`;
  // Di-Jestor's own words never carry any student's name or code; the teacher's content (stories have characters) never
  // carries a student's code or full name, and was checked for student data when it was added. Odin's server checks again.
  const schoolRoster = () => S.data.classes.flatMap(c => c.students || []);
  async function askAI(prompt) {
    aiGuard(djAiTexts(prompt), schoolRoster());
    djContentGuard(prompt.content, schoolRoster());
    if (S.ai.use === "odin") return (await api("api/ai/chat", { system: prompt.system, user: prompt.user, content: prompt.content || "", maxTokens: Math.min(4000, prompt.maxTokens || 2000) })).text;
    return aiChat({ provider: S.ai.provider, url: S.ai.url, model: S.ai.model, key: S.aiKey }, djAiJoin(prompt));
  }

  // ---------- the wizard: a new plan ----------
  function nextMonday(iso) { const m = mondayOf(iso); return m >= iso ? m : addDaysISO(m, 7); }
  function newWizard(classId) {
    const c = classId ? cls(classId) : null;
    S.wiz = { step: 1, classId: c ? c.id : "", subject: "reading", start: nextMonday(S.data.today || new Date().toISOString().slice(0, 10)),
      weekdays: [1, 2, 3, 4, 5], schedule: null, minutes: {}, skillMin: 30, postAfter: 3, off: [], files: [], focus: null, checkSkill: "", err: "" };
    S.view = "new"; S.msg = null;
  }
  function wizSchedule(W) {
    if (!W.schedule) W.schedule = store.get("schedule:" + W.classId, [{ subject: "reading", start: "08:30", end: "10:00" }, { subject: "math", start: "10:15", end: "11:15" }, { subject: "science", start: "13:00", end: "13:45" }]);
    return W.schedule;
  }
  const wizMinutes = W => W.minutes[W.subject] || djSubjectMinutes(wizSchedule(W), W.subject) || 60;
  const wizPieces = W => W.files.filter(f => !f.roadmapDoc).flatMap(f => f.parts);
  const wizRoadmap = W => (W.files.find(f => f.roadmapDoc) || {}).roadmapDoc || null;
  function wizNeeds(W) {
    const c = cls(W.classId), extra = W.files.filter(f => f.roadmap).flatMap(f => f.roadmap);
    const copy = extra.length ? Object.assign({}, c, { roadmap: Object.assign({}, c.roadmap, { [W.subject]: { name: "Uploaded roadmap", lessons: ((c.roadmap || {})[W.subject] || { lessons: [] }).lessons.concat(extra) } }) }) : c;
    return { c: copy, needs: djNeeds(copy, W.subject, W.start) };
  }

  function viewWizard() {
    const W = S.wiz, steps = ["Class", "Time", "Content", "Needs", "Make"];
    const bar = `<ol class="steps">${steps.map((s, i) => `<li class="${i + 1 === W.step ? "on" : i + 1 < W.step ? "done" : ""}">${i + 1}. ${s}</li>`).join("")}</ol>`;
    let body = "";
    if (W.step === 1) {
      body = `<h2>What class is this for?</h2>
        <div class="cards">${S.data.classes.map(c => `<button class="pick ${W.classId === c.id ? "on" : ""}" data-act="wclass" data-id="${esc(c.id)}"><b>${esc(c.teacher)}</b><span>Room ${esc(c.room)} · ${esc(gradeName(c.grade))} · ${plural(c.students.length, "student")}</span></button>`).join("")}</div>
        <div class="grid2">
          <label class="field">Subject<select id="w-subject">${Object.entries(SUBJ).map(([k, v]) => `<option value="${k}" ${W.subject === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
          <label class="field">First day of the two weeks<input type="date" id="w-start" value="${esc(W.start)}"></label>
        </div>`;
    } else if (W.step === 2) {
      const sch = wizSchedule(W), subjects = ["reading", "math"].concat(OTHER_SUBJECTS);
      const mins = [...new Set(sch.map(r => r.subject))].map(s => [s, djSubjectMinutes(sch, s)]);
      body = `<h2>Teaching time</h2>
        <p class="muted small">Your daily schedule. Each subject's time is cut into 30-minute blocks.</p>
        <div class="days">${[1, 2, 3, 4, 5, 6].map(d => `<label class="chipbox"><input type="checkbox" data-act="wday" data-d="${d}" ${W.weekdays.includes(d) ? "checked" : ""}> ${DJ_DAYS[d]}</label>`).join("")}</div>
        <div class="sched"><div class="srow shead small muted"><span>Subject</span><span>Starts</span><span>Ends</span><span></span></div>
          ${sch.map((r, i) => `<div class="srow"><select data-sch="${i}" data-k="subject" aria-label="Subject">${subjects.map(s => `<option value="${s}" ${r.subject === s ? "selected" : ""}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`).join("")}</select>
            <input type="time" data-sch="${i}" data-k="start" value="${esc(r.start)}" aria-label="Starts"><input type="time" data-sch="${i}" data-k="end" value="${esc(r.end)}" aria-label="Ends">
            <button class="btn ghost sm" data-act="schdel" data-i="${i}" aria-label="Remove">✕</button></div>`).join("")}
        </div>
        <div><button class="btn ghost sm" data-act="schadd">+ Add a time</button></div>
        <h3>Time that must be spent on each subject, each day</h3>
        <div class="mins">${mins.map(([s, m]) => `<label class="field">${s.charAt(0).toUpperCase() + s.slice(1)}<span class="row"><input type="number" min="0" max="300" step="5" data-min="${s}" value="${W.minutes[s] || m}"> min</span></label>`).join("")}</div>
        <div class="grid2">
          <label class="field">How much time each day for the skill that needs remediation? <span class="muted small">(inside the ${SUBJ[W.subject].toLowerCase()} time)</span>
            <select id="w-skillmin">${[0, 15, 20, 30, 45, 60].map(m => `<option value="${m}" ${W.skillMin === m ? "selected" : ""}>${m ? m + " minutes" : "None"}</option>`).join("")}</select></label>
          <label class="field">Post-check after
            <select id="w-post"><option value="2" ${W.postAfter === 2 ? "selected" : ""}>2 lessons</option><option value="3" ${W.postAfter === 3 ? "selected" : ""}>3 lessons</option></select></label>
        </div>
        <label class="field">Days with no school in these two weeks<span class="row"><input type="date" id="w-off"> <button class="btn ghost sm" data-act="offadd">Add</button></span></label>
        <div class="row">${W.off.map(d => `<span class="chip">${fmtDate(d)} <button class="x" data-act="offdel" data-d="${d}" aria-label="Remove">✕</button></span>`).join("")}</div>`;
    } else if (W.step === 3) {
      const { needs } = wizNeeds(W);
      body = `<h2>Your content</h2>
        <p class="muted small">Add the roadmap, slide shows, textbook pages and anything else for these two weeks. Files are read on this device and never uploaded. Each one is checked first: anything that looks like student data (scores, rosters, student IDs) isn't added.${S.ai.use !== "builtin" ? " Only the pieces the plan uses go to the AI you chose." : ""}</p>
        <div class="row"><label class="btn upl">Add files<input type="file" id="w-files" multiple accept=".pdf,.pptx,.docx,.txt,.md,.csv"></label>
          ${S.mode === "demo" ? `<button class="btn ghost" data-act="sample">Use the sample unit</button>` : ""}</div>
        <p class="small muted">PDF, PowerPoint (.pptx), Word (.docx), text, or a roadmap as CSV (date, title, standards).</p>
        <details><summary>Paste text instead</summary><div class="grid"><input id="w-ptitle" placeholder="Title (for example: Unit 3 teacher's guide)"><textarea id="w-ptext" rows="6" placeholder="Paste a lesson, a slide's notes or a textbook page"></textarea><button class="btn ghost sm" data-act="paste">Add this text</button></div></details>
        ${W.busyFile ? `<p class="notice">Reading ${esc(W.busyFile)}…</p>` : ""}
        ${(W.held || []).map((f, i) => `<div class="notice bad held"><span><b>${esc(f.name)} might be student data:</b> ${esc(f.check.reasons.join("; "))}. Add it only if it is curriculum content (a lesson, a story, a worksheet), with no students' scores or names.</span>
          <span class="row"><button class="btn ghost sm" data-act="heldno" data-i="${i}">Don't add it</button><button class="btn sm" data-act="heldyes" data-i="${i}">It's curriculum: add it</button></span></div>`).join("")}
        <ul class="files">${W.files.map((f, i) => `<li><b>${esc(f.name)}</b> <span class="muted small">${f.roadmapDoc ? `roadmap · ${plural(f.roadmapDoc.days, "day")}` : f.roadmap ? plural(f.roadmap.length, "roadmap lesson") : plural(f.parts.length, f.kind === "slides" ? "slide" : f.kind === "pdf" ? "page" : "piece")}</span> <button class="btn ghost sm" data-act="fdel" data-i="${i}">Remove</button></li>`).join("") || `<li class="muted">No content yet.</li>`}</ul>
        ${wizRoadmap(W) ? viewRoadmapRead(wizRoadmap(W)) : ""}
        <h3>${wizRoadmap(W) ? "Odin's roadmap lessons (marked taught when a day is)" : "The roadmap for these two weeks"}</h3>
        ${needs.lessons.length ? `<ul class="lessons">${needs.lessons.map(l => `<li><span class="mono">${fmtDate(l.date)}</span> ${esc(l.title)} <span class="muted small">${esc(l.standards.join(", "))}</span></li>`).join("")}</ul>` : `<p class="muted small">No roadmap lessons in these two weeks${S.mode === "server" ? " in Odin" : ""}. Add a roadmap CSV, or Di-Jestor follows your content in order.</p>`}`;
    } else if (W.step === 4) {
      const { c, needs } = wizNeeds(W), pieces = wizPieces(W);
      if (!W.focus) W.focus = [...needs.groups].sort((a, b) => b.n - a.n).slice(0, 3).map(g => g.skill);
      if (!W.checkSkill && !wizRoadmap(W)) W.checkSkill = djCheckSkill(needs, W.subject);
      const ladder = ladderFor(W.subject, c.grade);
      body = `<h2>What the class needs</h2>
        <p class="muted small">From Odin: each student's primary need (focus of interventions) this week. Pick the skills for skill time; Odin's sheets cover each student's own focus.</p>
        <div class="needs">${needs.groups.map(g => `<label class="need"><input type="checkbox" data-act="focus" data-s="${g.skill}" ${W.focus.includes(g.skill) ? "checked" : ""}>
          <span><b>${esc(g.name)}</b> <span class="muted small">primary need for ${plural(g.n, "student")} · ${g.format === "whole" ? "whole class" : g.format === "small" ? "small group" : "one-on-one"}${g.stuck ? ` · ${g.stuck} not responding yet` : ""}${g.preteach ? ` · ${g.preteach} pre-teach` : ""}</span>
          <span class="small names">${g.codes.map(k => esc(who(c, k))).join(", ")}</span></span></label>`).join("") || `<p class="muted">Every student is at grade level or has met their skill.</p>`}
          ${needs.atGrade.length ? `<p class="small muted">${plural(needs.atGrade.length, "student")} at grade level or met: enrichment during skill time.</p>` : ""}</div>
        <label class="field">The skill the pre-check and post-check measure
          <select id="w-checkskill">${wizRoadmap(W) ? `<option value="" ${!W.checkSkill ? "selected" : ""}>Each cycle's skill, from the roadmap</option>` : ""}${ladder.map(r => `<option value="${r.id}" ${W.checkSkill === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></label>
        <h3>Best fits in your content</h3>
        ${pieces.length ? [...new Set([W.checkSkill].concat(W.focus))].filter(Boolean).map(sk => {
          const fits = djBestFits(pieces, { skill: sk, standards: needs.standards.filter(s => s.skill === sk).map(s => s.code), words: needs.lessons.map(l => l.title).join(" ") }, 8).filter(x => x.why.some(w => /^(about|names) /.test(w))).slice(0, 3);
          return `<div class="fit"><b>${esc(djSkillName(W.subject, sk))}</b>${fits.length ? `<ol>${fits.map(x => `<li><b>${esc(x.p.where)}</b> · ${esc(x.p.file)} <span class="muted small">(${esc(x.why.join("; "))})</span>${djActivities(x.p).slice(0, 1).map(a => `<div class="small act">Activity: ${esc(a)}</div>`).join("")}</li>`).join("")}</ol>` : `<p class="small muted">Nothing in your content is clearly about this skill: the plan uses Odin's activities for it.</p>`}</div>`;
        }).join("") : `<p class="muted small">Add content in step 3 to see which pages, slides and activities fit best.</p>`}`;
    } else {
      const pieces = wizPieces(W);
      body = `<h2>Make the plan</h2>
        <p>${esc(cls(W.classId).teacher)} · ${SUBJ[W.subject]} · from ${fmtDate(W.start)} · ${wizMinutes(W)} minutes a day (${W.skillMin} for skill time) · ${plural(pieces.length, "piece")} of content</p>
        <label class="field">Who writes the steps<select id="w-ai">${aiOptions()}</select></label>
        <p class="small muted">${S.ai.use === "builtin" ? "Built in: Di-Jestor builds the plan from your content and Odin's activities, with no AI. Fast, and works offline." : "The AI rewrites each day's steps from your content (about a minute a day). It is told the grade, skills, standards, your content and how many students need each skill: never a name or code."}</p>
        ${S.busy ? `<div class="notice"><b>${esc(S.busy)}</b><progress></progress></div>` : `<button class="btn big" data-act="make">Make the two-week plan</button>`}`;
    }
    return `<section class="panel">${bar}${W.err ? `<p class="notice bad">${esc(W.err)}</p>` : ""}${body}
      <div class="row nav">${W.step > 1 ? `<button class="btn ghost" data-act="wback">Back</button>` : `<button class="btn ghost" data-act="home">Cancel</button>`}
      ${W.step < 5 ? `<button class="btn" data-act="wnext">Next</button>` : ""}</div></section>`;
  }
  // What Di-Jestor read from a roadmap: the text and the steps and skills of each day, with their pages and slides.
  function viewRoadmapRead(rm) {
    const days = djRoadmapDays(rm), wk = Object.entries(rm.weeks);
    return `<div class="rmread"><h3>Read from the roadmap: ${esc(rm.unit || "the unit")}</h3>
      <p class="small">${rm.pacing ? `${fmtDate(rm.pacing.start)} to ${fmtDate(rm.pacing.end)} · ` : ""}${plural(rm.days, "instructional day")}${rm.essentialQuestion ? ` · Essential question: ${esc(rm.essentialQuestion)}` : ""}</p>
      <ol class="rmdays">${days.map(d => `<li><b>Day ${d.day}</b> · ${esc(d.seg.title || d.seg.kind)}: ${d.items.map(it => `${esc(it.label)}${it.standard ? ` <span class="mono small">${esc(it.standard)}</span>` : ""}${djRefText(it.refs || {}) ? ` <span class="muted small">(${esc(djRefText(it.refs))})</span>` : ""}`).join("; ")}${d.outcome ? ` <span class="small">· outcome: ${esc(d.outcome.text)}</span>` : ""}</li>`).join("")}</ol>
      ${wk.length ? `<p class="small">${wk.map(([n, w]) => `<b>Week ${n}:</b> ${esc([w.foundations.length ? "phonics " + w.foundations.map(x => x.name).join(", ") : "", w.grammar.length ? "grammar " + w.grammar.map(x => x.name).join(", ") : "", w.spelling.length ? "spelling " + w.spelling.map(x => x.name).join(", ") : "", w.writing ? "writing: " + w.writing.title : ""].filter(Boolean).join(" · "))}`).join("<br>")}</p>` : ""}
      <p class="small muted">Add the slide shows and teacher's edition pages it names: each day uses the slides and pages listed for it.</p></div>`;
  }
  function aiOptions() {
    const o = [`<option value="builtin" ${S.ai.use === "builtin" ? "selected" : ""}>Built in (no AI)</option>`];
    if (S.mode === "server") o.push(`<option value="odin" ${S.ai.use === "odin" ? "selected" : ""}>${esc(S.odinAi && S.odinAi.provider ? "Odin's AI · " + ((AI_BY_ID[S.odinAi.provider] || {}).name || S.odinAi.provider) : "Odin's AI (set it in Odin)")}</option>`);
    else S.aiLinked.forEach((m, i) => o.push(`<option value="linked:${i}" ${S.ai.use === "linked" && S.ai.i === i ? "selected" : ""}>${esc((AI_BY_ID[m.provider] || {}).name || m.provider)} · ${esc(m.model)}</option>`));
    return o.join("");
  }
  function readWizard() {
    const W = S.wiz; if (!W) return;
    const v = id => { const e = document.getElementById(id); return e ? e.value : null; };
    if (v("w-subject")) W.subject = v("w-subject");
    if (v("w-start")) W.start = v("w-start");
    if (v("w-skillmin") != null) W.skillMin = +v("w-skillmin");
    if (v("w-post")) W.postAfter = +v("w-post");
    if (v("w-checkskill") != null) W.checkSkill = v("w-checkskill");
    document.querySelectorAll("[data-sch]").forEach(e => { W.schedule[+e.dataset.sch][e.dataset.k] = e.value; });
    document.querySelectorAll("[data-min]").forEach(e => { const n = +e.value; if (n > 0) W.minutes[e.dataset.min] = n; });
    if (v("w-ai")) setAi(v("w-ai"));
  }
  function setAi(val) {
    if (val === "builtin" || val === "odin") S.ai = { use: val };
    else if (val.startsWith("linked:")) { const i = +val.split(":")[1], m = S.aiLinked[i]; if (m) S.ai = Object.assign({ use: "linked", i }, m); }
    store.set("ai", S.ai.use === "odin" ? { use: "odin" } : S.ai);
  }
  function wizNext() {
    const W = S.wiz; readWizard(); W.err = "";
    if (W.step === 1) { if (!W.classId) { W.err = "Pick the class."; return render(); } if (!/^\d{4}-\d{2}-\d{2}$/.test(W.start)) { W.err = "Pick the first day."; return render(); } W.focus = null; W.checkSkill = ""; }
    if (W.step === 2) {
      if (!W.weekdays.length) { W.err = "Pick the days you teach."; return render(); }
      if (W.schedule.some(r => djMin(r.end) <= djMin(r.start))) { W.err = "Each time needs to end after it starts."; return render(); }
      if (wizMinutes(W) < 30) { W.err = `Give ${SUBJ[W.subject].toLowerCase()} at least 30 minutes a day.`; return render(); }
      if (W.skillMin > wizMinutes(W) - 15) { W.err = "Skill time has to leave at least 15 minutes for the lesson."; return render(); }
      store.set("schedule:" + W.classId, W.schedule);
    }
    if (W.step === 3 && (W.held || []).length) { W.err = "First decide about the file that might be student data."; return render(); }
    W.step++; render(); window.scrollTo({ top: 0 });
  }
  async function addFiles(list) {
    const W = S.wiz;
    for (const f of list) {
      W.busyFile = f.name; render();
      try { takeContent(await djReadFile(f, schoolRoster())); } catch (e) { W.err = e.message || String(e); }
    }
    W.busyFile = null; render();
  }
  // The safety check: content that looks like student data (scores, rosters, IDs) is never added; content that only
  // might be waits for the teacher to say it really is curriculum.
  function takeContent(file) {
    const W = S.wiz, why = file.check.reasons.join("; ");
    if (file.check.level === "block") { W.err = `${file.name} looks like student data, not curriculum content: ${why}. It wasn't added. Student data belongs in Odin on the school's server, never in a plan or an AI.`; return; }
    if (file.check.level === "warn") { W.held = W.held || []; W.held.push(file); return; }
    W.files.push(file);
    const rm = file.roadmapDoc;
    if (rm) {   // the plan follows the roadmap's dates and subject
      const c = cls(W.classId), notes = [];
      if (rm.pacing && rm.pacing.start !== W.start) { W.start = rm.pacing.start; notes.push(`The plan now starts on the roadmap's first day, ${fmtDate(rm.pacing.start)}.`); }
      if (rm.subject && rm.subject !== W.subject) { W.subject = rm.subject; W.focus = null; notes.push(`Subject set to ${SUBJ[rm.subject]}.`); }
      if (rm.grade != null && c && rm.grade !== c.grade) notes.push(`This roadmap is for ${gradeName(rm.grade)}; the class is ${gradeName(c.grade)}.`);
      W.checkSkill = "";
      if (notes.length) say(notes.join(" "));
    }
  }
  async function makePlan() {
    const W = S.wiz; readWizard(); W.err = "";
    const { c, needs } = wizNeeds(W), pieces = wizPieces(W);
    S.busy = "Building the plan…"; render();
    try {
      const plan = djMakePlan({ cls: c, subject: W.subject, start: W.start, weekdays: W.weekdays, off: W.off, schedule: W.schedule, minutes: wizMinutes(W), skillMin: W.skillMin, postAfter: W.postAfter, pieces, focus: W.focus || [], checkSkill: W.checkSkill, needs, roadmap: wizRoadmap(W) });
      const warn = [];
      if (S.ai.use !== "builtin") {
        plan.writer = aiName();
        for (const d of plan.days) {
          S.busy = `The AI is writing day ${d.n} of ${plan.days.length}…`; render();
          try { djAiMergeDay(d, await askAI(djAiDayPrompt(plan, d, djNeedsText(plan)))); }
          catch (e) { warn.push(`Day ${d.n}: ${e.message}`); if (/never told anything about a student|wasn't sent to the AI|key|reach|address/i.test(e.message)) break; }
        }
      }
      S.busy = "Making the checks…"; render();
      for (const cy of [1, 2]) for (const role of ["pre", "practice", "post"]) plan.checks.push(djBuiltInCheck(plan, role, cy));
      await savePlan(plan);
      S.plan = plan; S.view = "plan"; S.wiz = null; S.busy = null;
      say(warn.length ? `The plan is ready. Some days kept the built-in steps: ${warn.slice(0, 2).join(" ")}` : `The plan is ready${S.mode === "server" ? " and saved in Odin" : ""}. Next: Checks, then Today.`, warn.length ? "" : "ok");
    } catch (e) { S.busy = null; W.err = e.message || String(e); }
    render(); window.scrollTo({ top: 0 });
  }

  // ---------- the plan ----------
  function viewPlan() {
    const P = S.plan, c = cls();
    if (!c) return `<section class="panel"><p>This plan's class isn't in ${S.mode === "server" ? "Odin" : "the demo"} any more.</p></section>`;
    const wk = [P.days.filter(d => d.cycle === 1), P.days.filter(d => d.cycle === 2)];
    return `<section class="panel">
      <div class="head"><div><h2>${esc(P.title)}</h2><p class="muted small">${esc(c.teacher)} · Room ${esc(c.room)} · ${fmtDate(P.start)} to ${fmtDate(P.end)} · ${P.minutes} min a day, ${P.skillMin} for skill time · steps by ${esc(P.writer)}</p></div>
        <div class="row"><button class="btn" data-act="today">Teach today</button><button class="btn ghost" data-act="print">Print plan</button><button class="btn ghost" data-act="pdel">Delete</button></div></div>
      ${P.focus.length ? `<p class="small">Skill time: ${P.focus.map(g => `<span class="chip">${esc(g.name)} · ${g.codes.length}</span>`).join(" ")} · checks measure <b>${esc([...new Set([1, 2].map(c => djSkillName(P.subject, (P.cycleSkills || {})[c] || P.checkSkill)))].join(", then "))}</b></p>` : ""}
      ${wk.map((days, w) => `<h3>Week ${w + 1}</h3><div class="week">${days.map(d => `<button class="daycard ${d.done ? "done" : ""}" data-act="openday" data-i="${d.n - 1}">
        <span class="dh"><b>Day ${d.n}</b> ${fmtDate(d.date)} ${d.done ? "✓" : ""}</span>
        <span class="role r-${d.role}">${{ pre: "Pre-check", post: "Post-check", practice: "Practice", lesson: "Lesson", reteach: "Reteach" }[d.role]}</span>
        ${d.roadmap ? `<span class="small muted">Roadmap day ${d.roadmap.day} · ${esc(d.roadmap.text || d.roadmap.kind)}</span>` : ""}
        <span class="small">${esc(d.lessonTitles.join("; ") || (P.pieces.find(p => p.id === d.piece) || {}).title || "")}</span>
        <span class="blocks">${d.blocks.map(b => `<span class="bk">${esc(b.start)} ${b.parts.map(p => `<i class="k-${DJ_KIND[p.kind].color}">${esc(DJ_KIND[p.kind].short)}</i>`).join("")}</span>`).join("")}</span></button>`).join("")}</div>`).join("")}
    </section>${viewChecks()}`;
  }
  function viewChecks() {
    const P = S.plan, c = cls(), sets = (c.sets || []).filter(s => s.planId === P.id);
    const rows = [1, 2].map(cy => `<div class="cycle"><h3>Cycle ${cy}</h3>${["pre", "practice", "post"].map(role => {
      const k = P.checks.find(x => x.cycle === cy && x.role === role), lock = role === "post" ? djPostReady(P, cy) : null;
      const st = sets.find(s => s.role === role && s.cycle === cy) || (k && k.setId ? sets.find(s => s.id === k.setId) : null);
      const done = st ? st.sheets.filter(x => x.status === "done") : [], scored = done.filter(x => x.right != null);
      const avg = scored.length ? Math.round(100 * scored.reduce((a, x) => a + x.right, 0) / (scored.length * st.total)) : null;
      return `<div class="check"><div><b>${esc(k ? k.title : role)}</b> <span class="muted small">${k ? `${plural(k.items.length, "question")}${k.passage ? " with a passage" : ""} · ${esc(k.writer)}` : ""}</span>
          ${lock && !lock.ready && !(k && k.open) ? `<div class="small warn">Opens after ${lock.need} lessons of this cycle are taught (${lock.done} so far).</div>` : ""}
          ${st ? `<div class="small">In Odin as set ${st.id}: ${done.length} of ${st.sheets.length} scanned${avg != null ? `, average ${avg}%` : ""}.</div>` : k && k.demoSet ? `<div class="small muted">Demo sheets ${k.demoSet.keySheet}–${k.demoSet.keySheet + k.demoSet.sheets.length}.</div>` : ""}</div>
        <div class="row">${k ? `<button class="btn ghost sm" data-act="ckview" data-c="${cy}" data-r="${role}">Questions</button>` : ""}
          ${S.ai.use !== "builtin" ? `<button class="btn ghost sm" data-act="ckai" data-c="${cy}" data-r="${role}">Write from content (AI)</button>` : ""}
          ${lock && !lock.ready && !(k && k.open) ? `<button class="btn ghost sm" data-act="ckopen" data-c="${cy}">Open it now</button>`
            : `<button class="btn sm" data-act="ckmake" data-c="${cy}" data-r="${role}">${S.mode === "server" ? (st || (k && k.setId) ? "Print again" : "Make in Odin and print") : "Print sheets (PDF)"}</button>`}</div>
        ${S.editCheck === `${cy}${role}` && k ? viewCheckItems(k) : ""}</div>`;
    }).join("")}</div>`).join("");
    return `<section class="panel"><div class="head"><h2>Checks</h2><span class="muted small">Linked to this plan's content · scanned with DI-ana</span></div>
      <p class="small muted">Each cycle: a pre-check on day 1, a practice sheet, then the post-check after ${P.postAfter} lessons. ${S.mode === "server" ? "Made in Odin, they print with Odin's corner squares: scan them with DI-ana or Odin's Scan sheets, and the pre- and post-check scores go on each student's weekly focus and on the standards they cover." : "In the demo the sheets print with demo numbers. At school they are made in Odin, scanned with DI-ana, and scored by Odin."}</p>
      ${rows}</section>`;
  }
  function viewCheckItems(k) {
    return `<div class="items">${k.passage ? `<div class="psg"><b>${esc(k.passage.title)}</b><p class="small">${esc(djExcerpt(k.passage.text, 500))}</p></div>` : ""}<ol>${k.items.map(it => `<li>${esc(it.stem)}${it.fig ? ` <span class="muted small">(with a picture)</span>` : ""}<div class="small">${it.choices.map((ch, i) => `<span class="${i === it.key ? "key" : ""}">${SH_LETTERS[i]}. ${esc(ch)}</span>`).join(" · ")}</div>${it.code ? `<div class="muted small">${esc(it.code)}</div>` : ""}</li>`).join("")}</ol></div>`;
  }
  async function checkAI(cy, role) {
    const P = S.plan, c = cls(), i = P.checks.findIndex(x => x.cycle === cy && x.role === role);
    S.busy = "The AI is writing the questions…"; render();
    try {
      const cs = (P.cycleSkills || {})[cy] || P.checkSkill, pr = djAiCheckPrompt(P, role, cy), passage = P.subject === "reading" && ["LIT", "INF", "AG"].includes(cs);
      const out = aiParseQuestions(await askAI(pr), { choices: 4, passage });
      const code = (P.standards.find(s => s.skill === cs) || {}).code || "";
      P.checks[i] = Object.assign({}, P.checks[i], { items: out.items.map(it => Object.assign(it, { code, hint: role === "practice" ? it.hint : "" })), passage: out.passage, writer: aiName(), setId: null, demoSet: null });
      await savePlan(P); S.editCheck = `${cy}${role}`;
      say(`New questions written. Read every question and its answer before printing: the AI can be wrong.${out.warnings.length ? " " + out.warnings.join(" ") : ""}`);
    } catch (e) { say(e.message, "bad"); }
    S.busy = null; render();
  }
  async function checkMake(cy, role) {
    const P = S.plan, c = cls(), k = P.checks.find(x => x.cycle === cy && x.role === role);
    const week = mondayOf((P.days.find(d => d.cycle === cy && d.role === (role === "practice" ? "practice" : role)) || P.days[0]).date);
    const content = Object.assign({ items: k.items.map(it => Object.assign({ stem: it.stem, choices: it.choices, hint: it.hint || "" }, it.code ? { code: it.code } : {}, it.fig ? { fig: it.fig } : {})) }, k.passage ? { passage: k.passage } : {});
    const key = k.items.map(it => SH_LETTERS[it.key]).join(""), band = Math.max(0, Math.min(5, P.grade | 0));
    let st;
    try {
      if (S.mode === "server") {
        st = (c.sets || []).find(s => s.id === k.setId);
        if (!st) {
          const body = { classId: c.id, kind: role === "practice" ? "practice" : "test", title: k.title, subject: P.subject, band, week, content, key, codes: c.students.map(s => s.code),
            source: "Di-Jestor: " + k.writer, planId: P.id, role, cycle: cy, skill: k.skill || P.checkSkill, standards: k.standards || [] };
          const j = await api("api/sets", body);
          st = { id: j.id, kind: body.kind, title: k.title, subject: P.subject, band, week, total: k.items.length, content, key, keySheet: j.keySheet, sheets: j.sheets.map(x => ({ id: x.id, code: x.code, status: "ready", right: null })), planId: P.id, role, cycle: cy };
          (c.sets = c.sets || []).push(st); k.setId = st.id; await savePlan(P);
        }
      } else {
        if (!k.demoSet) {
          const top = Math.max(900000, ...S.plans.flatMap(p => p.checks.filter(x => x.demoSet).map(x => x.demoSet.keySheet + x.demoSet.sheets.length)));
          k.demoSet = { keySheet: top + 1, sheets: c.students.map((s, i) => ({ id: top + 2 + i, code: s.code })) }; await savePlan(P);
        }
        st = { id: k.demoSet.keySheet, kind: role === "practice" ? "practice" : "test", title: k.title, subject: P.subject, band, week, content, key, keySheet: k.demoSet.keySheet, sheets: k.demoSet.sheets.map(x => Object.assign({ status: "ready", right: null }, x)) };
      }
      const doc = new OdinPdf(`Di-Jestor · ${k.title} · ${c.teacher}`);
      shSetRecs(st).forEach(rec => { rec.title = st.title; shPdfSheetPage(doc, rec, c, { names: S.names, week: "Week of " + fmtDate(week) }); });
      savePdf(doc.bytes(), `dijestor-${S.mode === "demo" ? "demo-" : ""}${P.subject}-${role}${cy}.pdf`);
      say(`Saved the ${k.title} sheets: the answer key sheet and ${plural(st.sheets.length, "student sheet")}. Print on US Letter at 100% (actual size).${S.mode === "server" && S.names ? " The PDF has students' names on it: delete it once printed." : ""}`, "ok");
    } catch (e) { say(e.message, "bad"); }
    render();
  }
  function savePdf(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  // ---------- today: the simple daily schedule to follow ----------
  function viewToday() {
    const P = S.plan, c = cls(), d = P.days[S.day];
    const lock = d.role === "post" ? djPostReady(P, d.cycle) : null;
    const piece = id => P.pieces.find(p => p.id === id);
    return `<section class="panel today">
      <div class="daypick">${P.days.map((x, i) => `<button class="${i === S.day ? "on" : ""} ${x.done ? "done" : ""}" data-act="day" data-i="${i}">${x.n}<small>${x.weekday}</small></button>`).join("")}</div>
      <div class="head"><div><h2>Day ${d.n} · ${fmtDate(d.date)}</h2><p class="muted small">${esc(d.lessonTitles.join("; ") || "Unit lesson")} · cycle ${d.cycle}</p></div>
        <button class="btn ${d.done ? "ghost" : ""}" data-act="taught">${d.done ? "Taught ✓ (undo)" : "Mark this day taught"}</button></div>
      ${d.roadmap ? viewDayRoadmap(P, d) : ""}
      ${lock && !lock.ready ? `<p class="notice">The post-check opens after ${lock.need} lessons of this cycle are taught (${lock.done} so far). Mark the earlier days taught, or open it from Checks.</p>` : ""}
      ${d.blocks.map(b => `<article class="block"><div class="time"><b>${esc(b.start)}</b><span>${esc(b.end)}</span></div><div class="parts">${b.parts.map(p => `
        <div class="part k-${DJ_KIND[p.kind].color}"><div class="ph"><span class="tag">${esc(DJ_KIND[p.kind].label)}</span><span class="mono small">${p.min} min${p.cont ? " (continued)" : ""}</span></div>
          <h3>${esc(p.title)}</h3>
          ${p.cont ? "" : `${p.say ? `<p class="say">“${esc(p.say)}”</p>` : ""}
          ${p.steps.length ? `<ol>${p.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
          ${p.materials && p.materials.length ? `<p class="small"><b>Materials:</b> ${esc(p.materials.join(", "))}</p>` : ""}
          ${(p.groups || []).map(g => `<div class="grp"><b>${esc(g.name)}</b> <span class="small muted">${g.format ? (g.format === "whole" ? "whole class" : g.format === "small" ? "small group" : "one-on-one") + " · " : ""}${esc(g.codes.map(k => who(c, k)).join(", "))}</span><ul>${g.steps.map(s => `<li class="small">${esc(s)}</li>`).join("")}</ul></div>`).join("")}
          ${p.piece && piece(p.piece) ? `<details ${S.showPiece === p.id ? "open" : ""}><summary class="small">Show ${esc(piece(p.piece).where)} of ${esc(piece(p.piece).file)}</summary><p class="small src">${esc(piece(p.piece).text)}</p></details>` : ""}`}
        </div>`).join("")}</div></article>`).join("")}
      <div class="row nav"><button class="btn ghost" data-act="day" data-i="${Math.max(0, S.day - 1)}" ${S.day ? "" : "disabled"}>Previous day</button><button class="btn ghost" data-act="day" data-i="${Math.min(P.days.length - 1, S.day + 1)}" ${S.day < P.days.length - 1 ? "" : "disabled"}>Next day</button></div>
    </section>`;
  }
  function viewDayRoadmap(P, d) {
    const R = d.roadmap, w = (P.roadmap.weeks || {})[R.week];
    return `<div class="rmday"><p><b>Roadmap day ${R.day}</b> · ${esc(R.kind)}${R.text ? ` “${esc(R.text)}”` : ""}</p>
      <ul class="small">${R.items.map(it => `<li>${esc(it.label)}${it.standard ? ` · <span class="mono">${esc(it.standard)}</span>` : ""}${djRefText(it.refs || {}) ? ` · ${esc(djRefText(it.refs))}` : ""}</li>`).join("")}${R.outcome ? `<li>Student desired outcome: ${esc(R.outcome.text)}</li>` : ""}</ul>
      ${w ? `<p class="small muted">This week also: ${esc([w.foundations.length ? "phonics " + w.foundations.map(x => x.name).join(", ") : "", w.grammar.length ? "grammar " + w.grammar.map(x => x.name + (x.te ? ` (${x.te})` : "")).join(", ") : "", w.spelling.length ? "spelling " + w.spelling.map(x => x.name + (x.te ? ` (${x.te})` : "")).join(", ") : "", w.writing ? "writing: " + w.writing.title : ""].filter(Boolean).join(" · "))}</p>` : ""}</div>`;
  }
  async function markTaught() {
    const P = S.plan, d = P.days[S.day], c = cls();
    d.done = !d.done;
    try {
      if (S.mode === "server") for (const id of d.lessons) if ((((c.roadmap || {})[P.subject] || { lessons: [] }).lessons).some(l => l.id === id)) await api("api/lesson", { classId: c.id, id, status: d.done ? "taught" : null });
      await savePlan(P);
      say(d.done ? `Day ${d.n} marked taught${d.lessons.length && S.mode === "server" ? ": its roadmap lessons are marked taught in Odin" : ""}.` : `Day ${d.n} is no longer marked taught.`, "ok");
    } catch (e) { d.done = !d.done; say(e.message, "bad"); }
    render();
  }

  // ---------- AI models ----------
  function viewAI() {
    const f = S.aiForm || (S.aiForm = { provider: "ollama", url: AI_BY_ID.ollama.url, model: AI_BY_ID.ollama.model, key: "" }), P = AI_BY_ID[f.provider];
    return `<section class="panel"><h2>AI models</h2>
      <p class="small">Di-Jestor works without AI. Link a model to have it write each day's steps and the checks from your content. At school, the plan is for a model on the school's own computer (Ollama or LM Studio), so nothing leaves the building. The AI is never told anything about a student.</p>
      <p>Using now: <b>${esc(aiName())}</b></p>
      ${S.mode === "server" ? `<p class="small">Connected to Odin: Di-Jestor uses the AI chosen in Odin's AI settings, and Odin's server holds its key. ${S.odinAi && S.odinAi.provider ? "" : "No AI is chosen in Odin yet."}</p>
        <div class="row"><button class="btn ${S.ai.use === "odin" ? "" : "ghost"}" data-act="useai" data-v="odin">Use Odin's AI</button><button class="btn ${S.ai.use === "builtin" ? "" : "ghost"}" data-act="useai" data-v="builtin">Built in (no AI)</button></div>`
      : `<h3>Linked models</h3><ul class="files">${S.aiLinked.map((m, i) => `<li><b>${esc((AI_BY_ID[m.provider] || {}).name || m.provider)}</b> · ${esc(m.model)} <span class="muted small">${esc(m.url)}</span>
          <button class="btn sm ${S.ai.use === "linked" && S.ai.i === i ? "" : "ghost"}" data-act="useai" data-v="linked:${i}">${S.ai.use === "linked" && S.ai.i === i ? "In use" : "Use"}</button><button class="btn ghost sm" data-act="unlink" data-i="${i}">Remove</button></li>`).join("") || `<li class="muted">None yet.</li>`}
          <li><button class="btn sm ${S.ai.use === "builtin" ? "" : "ghost"}" data-act="useai" data-v="builtin">Built in (no AI)</button></li></ul>
        <h3>Link a model</h3>
        <div class="grid2"><label class="field">Service<select id="ai-p">${AI_PROVIDERS.map(p => `<option value="${p.id}" ${f.provider === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
          <label class="field">Model<input id="ai-m" value="${esc(f.model)}"></label>
          <label class="field">Address<input id="ai-u" value="${esc(f.url)}"></label>
          ${P.key ? `<label class="field">Key ${P.key === "optional" ? "(if it needs one)" : ""}<input id="ai-k" type="password" autocomplete="off" value="${esc(f.key)}"></label>` : ""}</div>
        <p class="small muted">${esc(P.help)}${P.keyUrl ? ` <a href="${esc(P.keyUrl)}" target="_blank" rel="noopener">Get a key</a>.` : ""} A key is kept only while this page is open; the model and address are remembered on this device.</p>
        <div class="row"><button class="btn" data-act="link">Link and use it</button><button class="btn ghost" data-act="aitest">Test it</button></div>`}
    </section>`;
  }
  function readAiForm() {
    const f = S.aiForm, g = id => { const e = document.getElementById(id); return e ? e.value.trim() : null; };
    if (!f || !document.getElementById("ai-p")) return f;
    const p = g("ai-p");
    if (p !== f.provider) { f.provider = p; f.url = AI_BY_ID[p].url; f.model = AI_BY_ID[p].model; f.key = ""; return f; }
    f.model = g("ai-m"); f.url = g("ai-u"); if (g("ai-k") != null) f.key = g("ai-k");
    return f;
  }

  // ---------- printing the plan ----------
  function printPlan() {
    const P = S.plan, c = cls();
    const html = `<h1>${esc(P.title)}</h1><p>${esc(c.teacher)} · Room ${esc(c.room)} · ${fmtDate(P.start)} to ${fmtDate(P.end)}</p>` + P.days.map(d => `<section class="pday"><h2>Day ${d.n} · ${fmtDate(d.date)} · ${esc(d.lessonTitles.join("; "))}</h2>` +
      d.blocks.map(b => `<div class="pblock"><b>${esc(b.start)}–${esc(b.end)}</b>${b.parts.filter(p => !p.cont).map(p => `<div><b>${esc(DJ_KIND[p.kind].label)} (${p.min} min): ${esc(p.title)}</b><ol>${p.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>${(p.groups || []).map(g => `<p><b>${esc(g.name)}</b> (${esc(g.codes.map(k => who(c, k)).join(", "))}): ${esc(g.steps.join(" "))}</p>`).join("")}</div>`).join("")}</div>`).join("") + `</section>`).join("");
    $("#print").innerHTML = html; window.print();
  }

  // ---------- render ----------
  function viewHome() {
    const mine = S.plans.slice().sort((a, b) => b.start.localeCompare(a.start));
    return `<section class="panel"><h2>Two-week plans from your curriculum, built for your class's needs</h2>
      <p class="small">Add your roadmap, slide shows and textbook pages. Di-Jestor reads what your students need from Odin, picks the content and activities that best reach those skills, and lays out two weeks in 30-minute blocks: activating prior knowledge, a pre-check, lessons with skill time for remediation, practice, and a post-check after 2 or 3 lessons.</p>
      <button class="btn big" data-act="new">New two-week plan</button></section>
      <section class="panel"><h2>Plans</h2>${mine.length ? `<ul class="plans">${mine.map(p => { const c = cls(p.classId); return `<li><button class="pick" data-act="open" data-id="${esc(p.id)}"><b>${esc(p.title)}</b><span>${c ? esc(c.teacher) + " · " : ""}${fmtDate(p.start)} to ${fmtDate(p.end)} · ${p.days.filter(d => d.done).length} of ${p.days.length} days taught</span></button></li>`; }).join("")}</ul>` : `<p class="muted">No plans yet.</p>`}</section>`;
  }
  function render() {
    const app = $("#app");
    if (S.mode === "loading") { app.innerHTML = `<main class="wrap"><p class="muted">Opening…</p></main>`; return; }
    if (S.mode === "signin") { app.innerHTML = `${header()}<main class="wrap"><section class="panel"><h2>Sign in to Odin first</h2><p>Di-Jestor uses Odin's sign-in.</p><a class="btn" href="../">Open Odin</a></section></main>`; return; }
    const main = S.view === "new" ? viewWizard() : S.view === "plan" ? viewPlan() : S.view === "today" ? viewToday() : S.view === "ai" ? viewAI() : viewHome();
    app.innerHTML = `${header()}<main class="wrap">${S.msg ? `<p class="notice ${S.msg.kind}">${esc(S.msg.text)} <button class="x" data-act="msgx" aria-label="Close">✕</button></p>` : ""}${S.busy && S.view !== "new" ? `<p class="notice">${esc(S.busy)} <progress></progress></p>` : ""}${main}</main>
      <footer class="wrap small muted">Di-Jestor ${esc(DJ.version)} · Odin engine ${esc(DJ.odin.odinVersion)}${S.mode === "server" ? ` · connected to Odin ${esc(S.odin)}` : " · demo: every student is invented"} · <a href="https://github.com/PurpleNinjaRadish/Odin-2/tree/main/di-jestor-src" target="_blank" rel="noopener">source</a></footer>`;
  }
  function header() {
    return `<header class="top"><div class="wrap"><button class="brand" data-act="home"><svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--accent)"/><rect x="7" y="7" width="18" height="4" rx="1.5" fill="#fff"/><rect x="7" y="14" width="12" height="4" rx="1.5" fill="#fff" opacity=".8"/><rect x="7" y="21" width="15" height="4" rx="1.5" fill="#fff" opacity=".6"/></svg>
      <span><h1>Di-Jestor</h1><span class="sub">Curriculum to lesson plans, for your class's needs</span></span></button>
      ${S.mode === "demo" ? `<span class="chip demo">Demo · invented students</span>` : S.mode === "server" ? `<span class="chip">Odin ${esc(S.odin)}</span>` : ""}
      <nav class="row">${S.plan ? `<button class="btn ghost sm" data-act="plan">Plan</button><button class="btn ghost sm" data-act="today">Today</button>` : ""}<button class="btn ghost sm" data-act="ai">AI</button>
      <button class="btn ghost sm" data-act="names">${S.names ? "Names" : "Codes"}</button></nav></div></header>`;
  }

  // ---------- events ----------
  document.addEventListener("click", async e => {
    const t = e.target.closest("[data-act]"); if (!t) return;
    const a = t.dataset.act, W = S.wiz;
    if (["wday", "focus"].includes(a)) return;   // checkboxes: handled on change
    if (W && S.view === "new") readWizard();
    if (S.view === "ai") readAiForm();
    if (a === "home") { S.view = "home"; S.msg = null; }
    else if (a === "new") newWizard();
    else if (a === "msgx") S.msg = null;
    else if (a === "names") S.names = !S.names;
    else if (a === "ai") S.view = "ai";
    else if (a === "wclass") { W.classId = t.dataset.id; W.schedule = null; }
    else if (a === "wnext") return wizNext();
    else if (a === "wback") { W.step--; W.err = ""; }
    else if (a === "schadd") wizSchedule(W).push({ subject: "math", start: "12:00", end: "12:30" });
    else if (a === "schdel") W.schedule.splice(+t.dataset.i, 1);
    else if (a === "offadd") { const v = $("#w-off").value; if (v && !W.off.includes(v)) W.off.push(v); }
    else if (a === "offdel") W.off = W.off.filter(d => d !== t.dataset.d);
    else if (a === "sample") { DJ_SAMPLES.filter(s => s.subject === W.subject).forEach(s => { if (!W.files.some(f => f.name === s.name)) W.files.push(Object.assign(djFromPaste(s.name, s.text, schoolRoster()), { kind: "slides" })); }); }
    else if (a === "paste") { const tx = $("#w-ptext").value; if (tx.trim()) takeContent(djFromPaste($("#w-ptitle").value.trim() || "Pasted text", tx, schoolRoster())); }
    else if (a === "heldyes") W.files.push(W.held.splice(+t.dataset.i, 1)[0]);
    else if (a === "heldno") W.held.splice(+t.dataset.i, 1);
    else if (a === "fdel") W.files.splice(+t.dataset.i, 1);
    else if (a === "make") return makePlan();
    else if (a === "open") { S.plan = S.plans.find(p => p.id === t.dataset.id); S.view = "plan"; S.msg = null; }
    else if (a === "plan") S.view = "plan";
    else if (a === "today") { if (!S.plan) return; const today = S.data.today || new Date().toISOString().slice(0, 10); const i = S.plan.days.findIndex(d => d.date >= today); S.day = S.view === "today" ? S.day : i >= 0 ? i : 0; S.view = "today"; }
    else if (a === "openday") { S.day = +t.dataset.i; S.view = "today"; }
    else if (a === "day") S.day = +t.dataset.i;
    else if (a === "taught") return markTaught();
    else if (a === "print") return printPlan();
    else if (a === "pdel") {
      if (!confirm("Delete this plan? Sets already made in Odin stay there.")) return;
      if (S.mode === "server") { try { await api("api/unitplans/delete", { classId: S.plan.classId, id: S.plan.id }); } catch (err) { say(err.message, "bad"); return render(); } }
      S.plans = S.plans.filter(p => p.id !== S.plan.id); savePlans(); S.plan = null; S.view = "home";
    }
    else if (a === "ckview") { const k = t.dataset.c + t.dataset.r; S.editCheck = S.editCheck === k ? null : k; }
    else if (a === "ckai") return checkAI(+t.dataset.c, t.dataset.r);
    else if (a === "ckmake") return checkMake(+t.dataset.c, t.dataset.r);
    else if (a === "ckopen") { const k = S.plan.checks.find(x => x.cycle === +t.dataset.c && x.role === "post"); if (k) { k.open = true; await savePlan(S.plan); } }
    else if (a === "useai") setAi(t.dataset.v);
    else if (a === "unlink") { S.aiLinked.splice(+t.dataset.i, 1); store.set("aiLinked", S.aiLinked); if (S.ai.use === "linked") setAi("builtin"); }
    else if (a === "link" || a === "aitest") {
      const f = S.aiForm;
      if (a === "link") { const m = { provider: f.provider, url: f.url, model: f.model }; S.aiLinked.push(m); store.set("aiLinked", S.aiLinked); setAi("linked:" + (S.aiLinked.length - 1)); S.aiKey = f.key; say(`Linked ${AI_BY_ID[f.provider].name} · ${f.model}.`, "ok"); }
      else {
        S.busy = "Asking the AI…"; render();
        try { const out = await aiChat(f, { system: "Reply with JSON only.", user: 'Reply with {"ok": true}.', maxTokens: 50 }); aiJSON(out); say("The AI answered: it works.", "ok"); }
        catch (err) { say(err.message, "bad"); }
        S.busy = null;
      }
    }
    render();
  });
  document.addEventListener("change", e => {
    const t = e.target, W = S.wiz;
    if (t.id === "w-files") return addFiles([...t.files]);
    if (t.dataset.act === "wday") { const d = +t.dataset.d; W.weekdays = t.checked ? [...new Set(W.weekdays.concat(d))].sort() : W.weekdays.filter(x => x !== d); return; }
    if (t.dataset.act === "focus") { readWizard(); const s = t.dataset.s; W.focus = t.checked ? W.focus.concat(s) : W.focus.filter(x => x !== s); return render(); }
    if (t.id === "w-subject" || t.id === "w-checkskill") { readWizard(); if (t.id === "w-subject") { W.focus = null; W.checkSkill = ""; } return render(); }
    if (t.dataset.sch != null || t.dataset.min != null) { readWizard(); return render(); }
    if (t.id === "w-ai") { setAi(t.value); return render(); }
    if (t.id === "ai-p") { readAiForm(); return render(); }
  });
  render(); boot();
})();
