// =====================================================================================================
// Di-Jestor: the two-week plan. It reads the class's needs with Odin's own engine (weekPlan: each student's primary
// need (focus of interventions) and secondary need), lays the teacher's schedule out in 30-minute blocks, puts the
// roadmap's lessons and the best-fitting content in them, adds time each day for the skills that need remediation,
// and places the pre-check, practice and post-check (two cycles: a pre-check, 2 or 3 lessons, then the post-check).
// Everything here works without AI. With an AI, each day's steps are rewritten from the content (djAiDay), and the
// checks can be written from the content (djAiCheck). The AI is told only the grade, subject, skills, standards, the
// curriculum content and how many students need each skill: never a student's name or code.
// =====================================================================================================
const DJ_VERSION_PLAN = 1;
const DJ_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DJ_KIND = {
  activate: { label: "Activate prior knowledge", short: "Warm-up", color: "warm" },
  precheck: { label: "Pre-check", short: "Pre-check", color: "check" },
  model: { label: "Teach: I do", short: "I do", color: "core" },
  guided: { label: "Guided practice: we do", short: "We do", color: "core" },
  independent: { label: "Practice: you do", short: "You do", color: "core" },
  practice: { label: "Practice sheet", short: "Practice", color: "check" },
  skill: { label: "Skill time: remediation and enrichment", short: "Skill time", color: "skill" },
  postcheck: { label: "Post-check", short: "Post-check", color: "check" },
  reteach: { label: "Reteach and enrich", short: "Reteach", color: "skill" },
  review: { label: "Review game", short: "Review", color: "warm" },
  close: { label: "Wrap-up and exit ticket", short: "Wrap-up", color: "warm" }
};
const djMin = t => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
const djClock = m => { const h = Math.floor(m / 60), mm = m % 60, h12 = ((h + 11) % 12) + 1; return `${h12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const djSkillName = (subject, id) => ((subject === "reading" ? READING_LADDER.find(r => r.id === id) : MATH_RUNGS[id]) || {}).name || id;
const djLower = s => s.charAt(0).toLowerCase() + s.slice(1);

// The school days of the plan: from the start date, on the teaching weekdays chosen, skipping dates marked off.
function djSchoolDays(start, weekdays, n = 10, off = []) {
  const out = [];
  for (let d = start, k = 0; out.length < n && k < 60; d = addDaysISO(d, 1), k++) {
    const wd = new Date(d + "T12:00:00Z").getUTCDay();
    if (weekdays.includes(wd) && !off.includes(d)) out.push(d);
  }
  return out;
}
// Minutes for a subject from the schedule rows ({ subject, start, end }), unless the teacher typed minutes.
function djSubjectMinutes(schedule, subject) {
  return schedule.filter(r => r.subject === subject).reduce((a, r) => a + Math.max(0, djMin(r.end) - djMin(r.start)), 0);
}

// ---------- the class's needs, from Odin's engine ----------
function djNeeds(cls, subject, start) {
  const week = mondayOf(start), wp = weekPlan(cls, subject, week), n = cls.students.length;
  const groups = wp.groups.filter(g => g.id !== "none").map(g => {
    const codes = g.members.map(x => x.s.code), seconds = {};
    g.members.forEach(x => { if (x.f.second) seconds[x.f.second.id] = (seconds[x.f.second.id] || 0) + 1; });
    return { skill: g.id, name: djSkillName(subject, g.id), codes, n: codes.length, format: recommendFormat(codes.length, n), preteach: g.preteach,
      stuck: g.members.filter(x => x.f.status === "stuck").length, seconds };
  });
  const atGrade = (wp.groups.find(g => g.id === "none") || { members: [] }).members.map(x => x.s.code);
  const end = addDaysISO(start, 13), cat = catalog(cls, subject);
  const lessons = ((cls.roadmap || {})[subject] || { lessons: [] }).lessons.filter(l => l.date >= start && l.date <= end && lessonStatus(cls, l) !== "nottaught")
    .sort((a, b) => a.date.localeCompare(b.date));
  const codes = [...new Set(lessons.flatMap(l => l.standards))];
  const standards = codes.map(c => { const s = cat.find(x => x.code === c) || { code: c, label: c, rung: null }; return { code: c, label: s.label, skill: s.rung }; });
  return { week, groups, atGrade, lessons, standards, classSize: n, grade: cls.grade };
}
// The skill the plan's pre- and post-checks measure: the tier most of the two weeks' standards belong to; failing that,
// the biggest primary-need group.
function djCheckSkill(needs, subject) {
  const count = {};
  needs.standards.forEach(s => { if (s.skill) count[s.skill] = (count[s.skill] || 0) + 1; });
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  const g = [...needs.groups].sort((a, b) => b.n - a.n)[0];
  return g ? g.skill : ladderFor(subject, needs.grade)[0].id;
}

// ---------- building the plan ----------
// input: { cls, subject, start, weekdays, schedule, minutes, skillMin, postAfter, pieces, focus: [skill ids], checkSkill, needs }
function djMakePlan(input) {
  const { cls, subject, needs, pieces } = input;
  const days = djSchoolDays(input.start, input.weekdays, 10, input.off || []);
  const M = Math.max(30, input.minutes | 0), S = Math.max(0, Math.min(M - 15, input.skillMin | 0));
  const rows = input.schedule.filter(r => r.subject === subject).sort((a, b) => djMin(a.start) - djMin(b.start));
  const focus = needs.groups.filter(g => (input.focus || []).includes(g.skill));
  const checkSkill = input.checkSkill || djCheckSkill(needs, subject);
  const used = new Set(), byLesson = {};
  const allWords = needs.standards.map(s => s.label).join(" ") + " " + needs.lessons.map(l => l.title).join(" ");
  // the roadmap's lessons, each on its own date (or the next plan day when its date isn't a teaching day)
  needs.lessons.forEach(l => { const d = days.find(x => x >= l.date) || days[days.length - 1]; (byLesson[d] = byLesson[d] || []).push(l); });
  // roadmap days first (the best fit for each lesson), then the other days take the remaining content in its own order
  const coreMemo = {};
  days.filter(d => byLesson[d]).forEach(d => { coreMemo[d] = coreFor(d); });
  function coreFor(date) {
    if (coreMemo[date]) return coreMemo[date];
    const ls = byLesson[date] || [];
    const target = ls.length ? { skill: (needs.standards.find(s => ls[0].standards.includes(s.code)) || {}).skill || checkSkill, standards: ls.flatMap(l => l.standards), words: ls.map(l => l.title + " " + (l.activity || "")).join(" ") }
      : { skill: checkSkill, standards: needs.standards.map(s => s.code), words: allWords };
    const fits = djBestFits(pieces.filter(p => !used.has(p.id)), target, 3);
    const next = pieces.find(p => !used.has(p.id) && djScore(p, target).score > 1) || pieces.find(p => !used.has(p.id));
    const pick = ls.length ? fits[0] || (next ? { p: next, why: ["next in your content"] } : null) : next ? { p: next, why: ["next in your content"].concat(djScore(next, target).why) } : null;
    if (pick) used.add(pick.p.id);
    return { lessons: ls, target, piece: pick ? pick.p : null, why: pick ? pick.why : [], also: fits.slice(1).map(x => x.p.id) };
  }
  const cycles = [[0, 4], [5, 9]];
  const postAfter = input.postAfter === 2 ? 2 : 3;
  const roleOf = i => { const c = i < 5 ? 0 : 1, k = i - cycles[c][0]; return k === 0 ? "pre" : k === postAfter ? "post" : k < postAfter ? (k === postAfter - 1 ? "practice" : "lesson") : "reteach"; };
  const dayList = days.map((date, i) => {
    const role = roleOf(i), core = coreFor(date, i), cycle = i < 5 ? 1 : 2;
    const parts = djParts({ role, M, S, core, focus, needs, subject, checkSkill, cycle, pieces, cls, dayNo: i + 1, postDay: cycles[cycle - 1][0] + postAfter + 1 });
    return { n: i + 1, date, weekday: DJ_DAYS[new Date(date + "T12:00:00Z").getUTCDay()], cycle, role, lessons: core.lessons.map(l => l.id),
      lessonTitles: core.lessons.map(l => l.title), piece: core.piece ? core.piece.id : null, why: core.why, blocks: djBlocks(parts, rows, M), done: false };
  });
  const usedPieces = new Set(dayList.flatMap(d => d.blocks.flatMap(b => b.parts.map(p => p.piece).concat(b.parts.flatMap(p => (p.groups || []).map(g => g.piece))))).filter(Boolean));
  return {
    v: DJ_VERSION_PLAN, id: `dj-${cls.id}-${subject[0]}-${days[0] || input.start}`, classId: cls.id, subject, grade: cls.grade,
    title: `${subject === "math" ? "Math" : "Reading"} · ${needs.lessons.length ? needs.lessons[0].unitTitle || needs.lessons[0].title : "Two weeks"}`.slice(0, 120),
    start: days[0], end: days[days.length - 1], weekdays: input.weekdays, schedule: input.schedule, minutes: M, skillMin: S, postAfter,
    checkSkill, focus: focus.map(g => ({ skill: g.skill, name: g.name, codes: g.codes, format: g.format })),
    standards: needs.standards, lessons: needs.lessons.map(l => ({ id: l.id, date: l.date, title: l.title, standards: l.standards })),
    pieces: pieces.filter(p => usedPieces.has(p.id)).map(p => ({ id: p.id, file: p.file, where: p.where, title: p.title, topic: p.topic, text: p.text.slice(0, 1500), standards: p.standards })),
    days: dayList, checks: [], made: new Date().toISOString().slice(0, 10), writer: "Di-Jestor (built in)"
  };
}

// The parts of one day, in minutes, before they are cut into 30-minute blocks.
function djParts(o) {
  const { role, M, S, core, focus, needs, subject, checkSkill, cycle } = o;
  const P = core.piece, where = P ? `${P.where} of ${P.file}` : "today's lesson in your teacher's guide";
  const topic = core.lessons.length ? core.lessons.map(l => l.title).join(" and ") : P ? P.topic || P.title : djSkillName(subject, checkSkill);
  const words = P ? djKeyWords(P.text, 5) : [];
  const acts = P ? djActivities(P) : [];
  const lib = LIBRARY[checkSkill] || {};
  const skillName = djSkillName(subject, checkSkill);
  const C = M - S, parts = [];
  const part = (kind, min, title, steps, extra) => parts.push(Object.assign({ id: "", kind, min: Math.max(3, Math.round(min)), title, steps: steps.filter(Boolean), piece: P ? P.id : null }, extra || {}));
  const stdLine = core.lessons.length ? `Standards: ${[...new Set(core.lessons.flatMap(l => l.standards))].join(", ")}.` : "";
  const teach = (min, prefix) => {
    const m1 = Math.round(min * 0.35), m2 = Math.round(min * 0.35), m3 = min - m1 - m2;
    part("model", m1, `${prefix || ""}${topic}`, [
      `Show ${where}.`, P ? `Read or show this part with the class: “${djExcerpt(P.text, 180)}”` : "",
      "Model it: think aloud as you work through the first example, and name each step out loud as you use it.",
      words.length ? `Words to teach: ${words.join(", ")}. Say each one, point to it, and use it in a sentence.` : "", stdLine]);
    part("guided", m2, `Try it together: ${topic}`, [
      acts[0] ? `From your content: ${acts[0]}` : (lib.strategies ? lib.strategies[0] + "." : "Work the next example together: students answer on whiteboards, you check every board."),
      "Call on 3 or 4 students to explain their thinking. Fix one mistake out loud so everyone hears how.",
      "Students who show it right on the boards can start the next part early."]);
    part("independent", m3, `On your own: ${topic}`, [
      acts[1] ? `From your content: ${acts[1]}` : `Students try 3 or 4 problems or questions from ${where} on their own or with a partner.`,
      "Walk the room. Pull a small group to the table for anyone who is stuck.",
      "Fast finishers: write one question of their own about today's work and trade with a partner."]);
  };
  if (role === "pre") {
    part("activate", 8, `What do we already know about ${topic}?`, [
      `Ask: “What do you already know about ${topic.toLowerCase()}?” Students turn and talk for one minute.`,
      "Write 3 or 4 of their ideas on chart paper. Keep it: the class comes back to it after the post-check.",
      P ? `Show the first picture or heading in ${where} and ask what they think they'll learn.` : ""]);
    part("precheck", 15, `Pre-check ${cycle}: ${skillName}`, [
      `Hand out the pre-check sheets (Checks › Pre-check ${cycle}). Read the directions aloud.`,
      "Students work alone, in pencil, one bubble per question. This shows what they know before you teach: it isn't graded.",
      "Collect the sheets. Scan them with DI-ana: the scores go to Odin, next to each student's weekly focus."]);
    teach(Math.max(10, C - 23), "First look: ");
  } else if (role === "post") {
    part("review", 7, `Review game: ${skillName}`, [
      "Quick review: show 3 questions like the ones from this week, one at a time. Students answer on whiteboards and hold them up.",
      `Go back to the chart paper from the pre-check day: what do students know now that they didn't then?`]);
    part("postcheck", 15, `Post-check ${cycle}: ${skillName}`, [
      `Hand out the post-check sheets (Checks › Post-check ${cycle}). Read the directions aloud.`,
      "Students work alone. Scan the sheets with DI-ana: Odin compares each student's pre-check and post-check, and a student at 80% or more has met the skill.",
      "Tomorrow's skill time reteaches anyone under 80%."]);
    teach(Math.max(8, C - 22), "Next: ");
  } else if (role === "practice") {
    teach(Math.max(12, C - 15), "");
    part("practice", 15, `Practice sheet ${cycle}: ${skillName}`, [
      `Hand out the practice sheets (Checks › Practice ${cycle}). Each question has a hint: students read the hint before asking for help.`,
      "Students work alone or in pairs. Scan them with DI-ana, or go over the answers together."]);
  } else if (role === "reteach") {
    part("activate", 5, `Warm-up: ${topic}`, ["Two quick questions on the board from yesterday's work. Students answer on whiteboards.", "Praise one strategy you saw a student use."]);
    teach(Math.max(10, C - 5), "");
  } else {
    part("activate", 5, `Warm-up: remember ${djLower(skillName)}`, [
      "Show one question from yesterday. Students answer on whiteboards, then explain to a partner how they got it.",
      P ? `Connect it: “Today we use the same skill with ${(P.topic || P.title).toLowerCase()}.”` : ""]);
    teach(Math.max(10, C - 5), "");
  }
  if (S > 0) parts.push(djSkillPart(o, role === "reteach" ? "reteach" : "skill"));
  parts.forEach((p, i) => { p.id = `d${o.dayNo}p${i + 1}`; });
  return parts;
}
// Skill time: each focus group gets an activity for its primary need, tied to today's content; everyone else gets enrichment.
function djSkillPart(o, kind) {
  const { S, focus, needs, subject, core, pieces } = o;
  const groups = focus.map(g => {
    const lib = LIBRARY[g.skill] || { iv: {}, strategies: [] };
    const fit = djBestFits(pieces, { skill: g.skill, standards: [], words: core.target.words }, 6).filter(x => x.why.some(w => w.startsWith("about ")))[0];
    const fitWhy = fit ? fit.why.filter(w => !w.startsWith("has an activity")).join("; ") : "";
    const act = fit ? djActivities(fit.p)[0] : null;
    return { skill: g.skill, name: g.name, codes: g.codes, format: g.format, piece: fit ? fit.p.id : null,
      steps: [`${g.format === "whole" ? "Whole class" : g.format === "small" ? "Small group" : "One-on-one"}: ${lib.iv[g.format] || lib.strategies[0] || "targeted practice"}.`,
        fit ? `Use ${fit.p.where} of ${fit.p.file} (${fitWhy}).` + (act ? ` Its activity: ${act}` : "") : "Use words and examples from today's lesson so the skill and the content go together.",
        lib.strategies && lib.strategies[1] ? `Then: ${lib.strategies[1]}.` : "",
        `Odin's practice packet for ${djLower(g.name)} (Practice tab) fits this group too.`].filter(Boolean) };
  });
  const others = needs.atGrade.length ? { name: "Everyone else (at grade level or skill met)", codes: needs.atGrade,
    steps: ["Enrichment: reread today's content with a partner and write two questions a classmate would have to think hard about.",
      "Or: teach today's skill to a partner using a new example of their own."] } : null;
  const rot = groups.filter(g => g.format !== "whole").length;
  const rotate = rot > 1 ? [`Rotate: ${rot} groups at the table, about ${Math.max(5, Math.floor(S / rot))} minutes each. Groups not at the table work on their activity or Odin's practice packet.`] : [];
  return { id: "", kind, min: S, title: kind === "reteach" ? "Reteach for students under 80% on the post-check; enrich the rest" : `Skill time: ${focus.length ? focus.map(g => g.name).join(", ") : "practice and enrichment"}`,
    steps: kind === "reteach" ? ["Look at the post-check scores in Odin (Weekly focus). Students under 80% come to the table; reteach the questions most of them missed, with a new example.", "Everyone else: enrichment below."].concat(rotate) : rotate,
    groups: groups.concat(others ? [others] : []), piece: null };
}
// Cut the day's parts into 30-minute blocks on the schedule's clock (a part longer than a block carries over).
function djBlocks(parts, rows, M) {
  const slots = [];
  (rows.length ? rows : [{ start: "09:00", end: djClock(540 + M) }]).forEach(r => { for (let t = djMin(r.start), e = djMin(r.end); t < e; t += 30) slots.push([t, Math.min(t + 30, e)]); });
  let total = slots.reduce((a, s) => a + s[1] - s[0], 0);
  if (!slots.length || total < M) { const base = slots.length ? slots[slots.length - 1][1] : 540; for (let t = base; total < M; t += 30) { slots.push([t, t + Math.min(30, M - total)]); total += Math.min(30, M - total); } }
  // scale the parts so they fill exactly the subject's minutes
  const sum = parts.reduce((a, p) => a + p.min, 0);
  if (sum !== M) { const flex = parts.filter(p => ["model", "guided", "independent"].includes(p.kind)); const add = M - sum; if (flex.length) flex[flex.length - 1].min = Math.max(3, flex[flex.length - 1].min + add); }
  const blocks = slots.map(([a, b]) => ({ start: a, end: b, parts: [] }));
  let bi = 0, room = blocks.length ? blocks[0].end - blocks[0].start : 0;
  parts.forEach(p => {
    let left = p.min, first = true;
    while (left > 0 && bi < blocks.length) {
      const take = Math.min(left, room);
      blocks[bi].parts.push(Object.assign({}, p, { min: take, cont: !first }));
      left -= take; room -= take; first = false;
      if (room <= 0) { bi++; room = bi < blocks.length ? blocks[bi].end - blocks[bi].start : 0; }
    }
  });
  return blocks.filter(b => b.parts.length).map(b => ({ start: djClock(b.start), end: djClock(b.end), min: b.end - b.start, parts: b.parts }));
}

// ---------- checks: pre-check, practice and post-check for each cycle ----------
// Built in: Odin's own questions for the skill (the same ones as Odin's sheets); passages for reading comprehension.
function djBuiltInCheck(plan, role, cycle) {
  const subject = plan.subject, skill = plan.checkSkill, band = Math.max(0, Math.min(5, plan.grade | 0));
  const seed = `${plan.id}|${role}|${cycle}`, n = role === "practice" ? 8 : 6;
  const stds = plan.standards.filter(s => s.skill === skill).map(s => s.code), code = stds[0] || "";
  let items, passage = null;
  if (subject === "reading" && SH_PASSAGE_SKILLS.includes(skill)) {
    const ps = shPassagesFor({ skill, band, concepts: "", week: addDaysISO(plan.start, (cycle - 1) * 7) });
    const p = role === "pre" ? ps.pre : role === "post" ? ps.post : ps.p1;
    passage = { title: p.title, text: p.text };
    items = shPassageItems(p, seed).slice(0, 6);
  } else {
    items = shStream(subject, skill, band, [], seed, n * 3, []).slice(0, n);
  }
  items = items.map(it => ({ stem: it.stem, choices: it.choices.slice(0, 5), key: it.key, hint: role === "practice" ? it.hint || "" : "", fig: it.fig || null, code }));
  return { role, cycle, skill, title: djCheckTitle(plan, role, cycle), items, passage, writer: "Odin's questions", standards: stds };
}
function djCheckTitle(plan, role, cycle) {
  return `${role === "pre" ? "Pre-check" : role === "post" ? "Post-check" : "Practice"} ${cycle} · ${djSkillName(plan.subject, plan.checkSkill)}`.slice(0, 80);
}
// With AI: questions written from the content the class is taught that cycle.
function djAiCheckPrompt(plan, role, cycle) {
  const days = plan.days.filter(d => d.cycle === cycle), pieces = days.map(d => plan.pieces.find(p => p.id === d.piece)).filter(Boolean);
  const skill = djSkillName(plan.subject, plan.checkSkill), passage = plan.subject === "reading" && ["LIT", "INF", "AG"].includes(plan.checkSkill);
  const topic = [...new Set(days.flatMap(d => d.lessonTitles))].join("; ").slice(0, 200) || "the unit's content below";
  const pr = aiPromptQuestions({ subject: plan.subject, band: Math.max(0, Math.min(5, plan.grade | 0)), skill, topic, n: role === "practice" ? 8 : 6, choices: 4, kind: role === "practice" ? "practice" : "test", passage });
  const excerpt = pieces.map(p => djExcerpt(p.text, 900)).join("\n---\n").slice(0, 5000);
  const stds = plan.standards.filter(s => s.skill === plan.checkSkill).map(s => `${s.code} (${s.label})`).join("; ");
  pr.user += `\n${role === "pre" ? "This is a pre-check, before the lessons" : role === "post" ? "This is a post-check, after the lessons: ask about the same skill as the pre-check with new questions" : "This is a practice sheet during the lessons"}.`
    + (stds ? `\nStandards: ${stds}.` : "") + (excerpt ? `\nBase the questions on this curriculum content the class is learning (use its topics and words, not its exact questions):\n${DJ_CONTENT}` : "");
  pr.content = excerpt;
  return pr;
}

// ---------- AI: one day's steps rewritten from the content ----------
function djAiDayPrompt(plan, day, needsText) {
  const pieces = [...new Set(day.blocks.flatMap(b => b.parts.flatMap(p => [p.piece].concat((p.groups || []).map(g => g.piece)))))].filter(Boolean)
    .map(id => plan.pieces.find(p => p.id === id)).filter(Boolean);
  const parts = [], seen = new Set();
  day.blocks.forEach(b => b.parts.forEach(p => { if (seen.has(p.id)) return; seen.add(p.id); parts.push(p); }));
  const grade = aiGradeWord(Math.max(0, Math.min(5, plan.grade | 0)));
  const lines = [
    `Plan day ${day.n} of a two-week ${plan.subject} unit for a ${grade} class. ${day.role === "pre" ? "Today starts with activating prior knowledge, then a pre-check." : day.role === "post" ? "Today has the post-check." : ""}`,
    `Today's lesson: ${day.lessonTitles.join("; ") || "continue the unit"}.`,
    `Class needs (counts only): ${needsText}.`,
    "Below are today's parts, with minutes (keep every id and the minutes), then the content. Rewrite each part's steps so a teacher can follow them without preparing: short numbered actions, what to say, what students do, and which part of the content to use. Use the content: its activities, examples and words. In skill-time parts, keep each group's activity on its skill, using today's content.",
    "Reply with JSON in exactly this shape:",
    '{"parts": [{"id": "...", "title": "...", "steps": ["...", "..."], "say": "one sentence the teacher can say", "materials": ["..."], "groups": [{"skill": "...", "steps": ["..."]}]}]}',
    DJ_CONTENT
  ];
  // The parts (their titles and steps quote the content) and the teacher's content go separately: checked for students'
  // codes and full names, not every name (stories have characters).
  const partsJson = JSON.stringify(parts.map(p => ({ id: p.id, kind: DJ_KIND[p.kind].label, minutes: p.min, title: p.title, steps: p.steps, groups: (p.groups || []).map(g => ({ skill: g.name, students: g.codes.length, format: g.format })) })));
  return { system: AI_SYSTEM.replace("classroom materials", "lesson plans and classroom materials"), user: lines.join("\n").slice(0, 7800),
    content: (partsJson + "\nContent:\n" + pieces.map(p => `[${p.where} of ${p.file}] ${djExcerpt(p.text, 900)}`).join("\n")).slice(0, 6000), maxTokens: 3000 };
}
function djAiMergeDay(day, text) {
  const j = aiJSON(text), byId = {};
  (Array.isArray(j.parts) ? j.parts : []).forEach(p => { if (p && p.id) byId[p.id] = p; });
  let n = 0;
  day.blocks.forEach(b => b.parts.forEach(p => {
    const a = byId[p.id];
    if (!a) return;
    n++;
    if (a.title && !p.cont) p.title = aiClean(a.title).slice(0, 120);
    if (Array.isArray(a.steps) && a.steps.length) p.steps = a.steps.map(aiClean).filter(Boolean).slice(0, 8);
    if (a.say) p.say = aiClean(a.say).slice(0, 240);
    if (Array.isArray(a.materials)) p.materials = a.materials.map(aiClean).filter(Boolean).slice(0, 6);
    if (Array.isArray(a.groups) && p.groups) a.groups.forEach(g => { const t = p.groups.find(x => x.name === g.skill || x.skill === g.skill); if (t && Array.isArray(g.steps) && g.steps.length) t.steps = g.steps.map(aiClean).filter(Boolean).slice(0, 6); });
  }));
  if (!n) throw new Error("The AI's plan for this day didn't match its parts. Try again, or try another model.");
  return n;
}
// What the AI may know about the class: how many students need each skill. Never names or codes.
function djNeedsText(plan) {
  return plan.focus.map(g => `${g.codes.length} students: primary need ${g.name.toLowerCase()} (${g.format === "whole" ? "whole class" : g.format === "small" ? "small group" : "one-on-one"})`).join("; ") || "most students at grade level";
}
// The AI's request in two parts: Di-Jestor's own words (system, user), checked against every student name and code with
// Odin's aiGuard, and the teacher's content, checked only for students' codes and full names (djContentGuard). The content
// takes the place of DJ_CONTENT in user. Odin's server checks both again.
const DJ_CONTENT = "[[CONTENT]]";
function djAiTexts(prompt) { return [prompt.system, prompt.user]; }
function djAiJoin(prompt) { return Object.assign({}, prompt, { user: prompt.user.split(DJ_CONTENT).join(prompt.content || ""), content: undefined }); }

// ---------- post-check lock: open after 2 or 3 lessons of the cycle are marked taught ----------
function djPostReady(plan, cycle) {
  const days = plan.days.filter(d => d.cycle === cycle), pre = days.find(d => d.role === "pre"), post = days.find(d => d.role === "post");
  if (!post) return { ready: false, done: 0, need: plan.postAfter };
  const done = days.filter(d => d.n < post.n && d.done).length;
  return { ready: done >= plan.postAfter || post.done, done, need: plan.postAfter, preDone: !!(pre && pre.done) };
}

if (typeof module !== "undefined") module.exports = Object.assign(module.exports || {}, { djMakePlan, djNeeds, djSchoolDays, djBlocks, djBuiltInCheck, djCheckSkill, djPostReady, djAiDayPrompt, djAiMergeDay, djAiCheckPrompt, djAiJoin, djNeedsText, djSubjectMinutes, DJ_KIND });
