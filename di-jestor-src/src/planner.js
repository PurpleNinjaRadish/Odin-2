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
  close: { label: "Wrap-up and exit ticket", short: "Wrap-up", color: "warm" },
  assess: { label: "Assessment", short: "Assessment", color: "check" }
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
// input: { cls, subject, start, weekdays, schedule, minutes, skillMin, postAfter, pieces, focus: [skill ids], checkSkill, needs, roadmap }
// With a roadmap (djParseRoadmap), each plan day is that roadmap day: its text, its steps and skill, its standard, and the
// pages and slides it names, found in the teacher's own files. Without one, Odin's roadmap lessons and the best-fitting content.
function djMakePlan(input) {
  const { cls, subject, needs, pieces } = input, RM = input.roadmap || null;
  const rdays = RM ? djRoadmapDays(RM) : [];
  const offset = RM && RM.pacing && input.start > RM.pacing.start ? djSchoolDays(RM.pacing.start, input.weekdays, 40, input.off || []).filter(d => d < input.start).length : 0;
  const nDays = RM ? Math.max(5, Math.min(15, (RM.days || rdays.length) - offset)) : 10;
  const days = djSchoolDays(input.start, input.weekdays, nDays, input.off || []);
  const M = Math.max(30, input.minutes | 0), S = Math.max(0, Math.min(M - 15, input.skillMin | 0));
  const rows = input.schedule.filter(r => r.subject === subject).sort((a, b) => djMin(a.start) - djMin(b.start));
  const focus = needs.groups.filter(g => (input.focus || []).includes(g.skill));
  const stds = RM ? djRoadmapStandards(RM, cls, subject) : needs.standards;
  const checkSkill = input.checkSkill || (RM ? djCheckSkill({ standards: stds, groups: needs.groups, grade: cls.grade }, subject) : djCheckSkill(needs, subject));
  const used = new Set(), byLesson = {};
  const allWords = stds.map(s => s.label).join(" ") + " " + needs.lessons.map(l => l.title).join(" ");
  // Odin's roadmap lessons, each on its own date (or the next plan day): marked taught in Odin when the day is
  needs.lessons.forEach(l => { const d = days.find(x => x >= l.date) || days[days.length - 1]; (byLesson[d] = byLesson[d] || []).push(l); });
  const coreMemo = {};
  if (!RM) days.filter(d => byLesson[d]).forEach(d => { coreMemo[d] = coreFor(d); });
  function coreFor(date, i) {
    if (coreMemo[date]) return coreMemo[date];
    const ls = byLesson[date] || [];
    if (RM) {
      const rd = rdays.find(x => x.day === i + 1 + offset) || null;
      if (rd) {
        const found = djRoadmapPieces(rd, pieces);
        const target = { skill: checkSkill, standards: rd.items.map(x => x.standard).filter(Boolean), words: rd.items.map(x => x.label).join(" ") + " " + (rd.seg.title || "") };
        if (!found.length) { const f = djBestFits(pieces.filter(p => !used.has(p.id)), target, 1)[0]; if (f) found.push(f.p); }
        found.forEach(p => used.add(p.id));
        return { lessons: ls, rd, target, pieces: found, piece: found[0] || null, why: found.length ? ["named by the roadmap"] : [], titles: rd.items.map(x => x.label) };
      }
    }
    const target = ls.length ? { skill: (stds.find(s => ls[0].standards.includes(s.code)) || {}).skill || checkSkill, standards: ls.flatMap(l => l.standards), words: ls.map(l => l.title + " " + (l.activity || "")).join(" ") }
      : { skill: checkSkill, standards: stds.map(s => s.code), words: allWords };
    const fits = djBestFits(pieces.filter(p => !used.has(p.id)), target, 3);
    const next = pieces.find(p => !used.has(p.id) && djScore(p, target).score > 1) || pieces.find(p => !used.has(p.id));
    const pick = ls.length ? fits[0] || (next ? { p: next, why: ["next in your content"] } : null) : next ? { p: next, why: ["next in your content"].concat(djScore(next, target).why) } : null;
    if (pick) used.add(pick.p.id);
    return { lessons: ls, target, piece: pick ? pick.p : null, pieces: pick ? [pick.p] : [], why: pick ? pick.why : [], titles: ls.map(l => l.title) };
  }
  // two cycles, each half of the days: a pre-check, 2 or 3 lessons, the post-check, then reteach and the next lessons
  const half = Math.ceil(days.length / 2), cyc = [[0, half - 1], [half, days.length - 1]];
  const postAfter = input.postAfter === 2 ? 2 : 3;
  const roleOf = i => {
    const c = i < half ? 0 : 1, k = i - cyc[c][0], len = cyc[c][1] - cyc[c][0] + 1, pk = Math.min(postAfter, len - 1);
    return k === 0 ? "pre" : k === pk ? "post" : k < pk ? (k === pk - 1 ? "practice" : "lesson") : k === pk + 1 ? "reteach" : "lesson";
  };
  const cycleSkills = {};
  [1, 2].forEach(cy => {
    const ids = days.map((d, i) => i).filter(i => (i < half ? 1 : 2) === cy);
    const codes = RM ? ids.flatMap(i => { const rd = rdays.find(x => x.day === i + 1 + offset); return rd ? rd.items.map(x => x.standard).filter(Boolean) : []; }) : [];
    const count = {}; codes.forEach(c => { const t = (stds.find(s => s.code === c) || {}).skill; if (t) count[t] = (count[t] || 0) + 1; });
    cycleSkills[cy] = input.checkSkill || (Object.entries(count).sort((a, b) => b[1] - a[1])[0] || [checkSkill])[0];
  });
  const dayList = days.map((date, i) => {
    const role = roleOf(i), core = coreFor(date, i), cycle = i < half ? 1 : 2;
    const prev = RM ? rdays.find(x => x.day === i + offset) : null;
    const parts = djParts({ role, M, S, core, focus, needs, subject, checkSkill: cycleSkills[cycle], cycle, pieces, cls, dayNo: i + 1, RM, week: RM ? djRoadmapWeek(RM, i + 1 + offset) : 0, prev });
    const rd = core.rd;
    return { n: i + 1, date, weekday: DJ_DAYS[new Date(date + "T12:00:00Z").getUTCDay()], cycle, role, lessons: core.lessons.map(l => l.id),
      lessonTitles: core.titles || [], piece: core.piece ? core.piece.id : null, why: core.why, blocks: djBlocks(parts, rows, M), done: false,
      roadmap: rd ? { day: rd.day, text: rd.seg.title, kind: rd.seg.kind, items: rd.items.map(x => ({ phase: x.phase, label: x.label, refs: x.refs, standard: x.standard })), outcome: rd.outcome, week: djRoadmapWeek(RM, rd.day) } : null };
  });
  const usedPieces = new Set(dayList.flatMap(d => d.blocks.flatMap(b => b.parts.flatMap(p => [p.piece].concat(p.pieces || [], (p.groups || []).map(g => g.piece))))).filter(Boolean));
  const unit = RM ? [RM.unit, (RM.segments.find(x => x.title) || {}).title].filter(Boolean).join(" · ") : needs.lessons.length ? needs.lessons[0].unitTitle || needs.lessons[0].title : "Two weeks";
  return {
    v: DJ_VERSION_PLAN, id: `dj-${cls.id}-${subject[0]}-${days[0] || input.start}`, classId: cls.id, subject, grade: cls.grade,
    title: `${subject === "math" ? "Math" : "Reading"} · ${unit}`.slice(0, 120),
    start: days[0], end: days[days.length - 1], weekdays: input.weekdays, schedule: input.schedule, minutes: M, skillMin: S, postAfter,
    checkSkill, cycleSkills, focus: focus.map(g => ({ skill: g.skill, name: g.name, codes: g.codes, format: g.format })),
    standards: stds, lessons: needs.lessons.map(l => ({ id: l.id, date: l.date, title: l.title, standards: l.standards })),
    roadmap: RM ? { unit: RM.unit, essentialQuestion: RM.essentialQuestion, pacing: RM.pacing, writingTask: RM.writingTask, weeks: RM.weeks, resource: RM.resource, offset } : null,
    pieces: pieces.filter(p => usedPieces.has(p.id)).map(p => ({ id: p.id, file: p.file, where: p.where, title: p.title, topic: p.topic, text: p.text.slice(0, 1500), standards: p.standards })),
    days: dayList, checks: [], made: new Date().toISOString().slice(0, 10), writer: "Di-Jestor (built in)"
  };
}
// The roadmap's standards, each with Odin's skill tier (from the class's standards list, or the standard's strand).
function djRoadmapStandards(RM, cls, subject) {
  const cat = typeof catalog === "function" ? catalog(cls, subject) : [];
  const strand = c => { const m = c.match(/\.(F|R|V|C)\.(\d)\.(\d)$/); if (!m) return null; if (m[1] === "F") return m[3] === "2" ? "PA" : m[3] === "4" ? "HFW" : "PH"; if (m[1] === "V") return "VOC"; if (m[1] === "R") return m[2] === "1" ? "LIT" : m[2] === "2" ? "INF" : "AG"; return null; };
  return RM.standards.filter(s => !/\.C\.\d/.test(s.code) || subject !== "reading").map(s => ({ code: s.code, label: (s.skills[0] || s.text).slice(0, 80), skill: ((cat.find(x => x.code === s.code) || {}).rung) || strand(s.code), skills: s.skills }));
}
// The pages and slides a roadmap day names, from the teacher's files: slides by number (from the slide show named like the
// text, or the only one), and teacher's edition pages by their page labels (T16, T17...).
function djRoadmapPieces(rd, pieces) {
  const out = [], refs = rd.items.map(x => x.refs || {}).concat(rd.outcome ? [rd.outcome.refs || {}] : []);
  const slideFiles = [...new Set(pieces.filter(p => /^Slide \d+$/.test(p.where)).map(p => p.file))];
  const words = (rd.seg.title || "").toLowerCase().split(/\W+/).filter(w => w.length > 3);
  const deck = slideFiles.find(f => words.some(w => f.toLowerCase().includes(w))) || slideFiles.find(f => pieces.some(p => p.file === f && words.some(w => p.text.toLowerCase().includes(w)))) || (slideFiles.length === 1 ? slideFiles[0] : null);
  refs.forEach(r => {
    if (r.slides && deck) pieces.filter(p => p.file === deck).forEach(p => { const n = +p.where.split(" ")[1]; if (n >= r.slides[0] && n <= r.slides[1] && !out.includes(p)) out.push(p); });
    if (r.te) {
      const m = r.te.match(/T(\d+)(?:-T(\d+))?/), a = +m[1], b = +(m[2] || m[1]);
      pieces.forEach(p => { if (out.includes(p)) return; const labels = (p.text.match(/(?:^|\s)T(\d{1,3})(?=\s|$)/gm) || []).map(x => +x.trim().slice(1)); if (labels.some(n => n >= a && n <= b) && !/Instructional Framework|ROADMAP/i.test(p.text)) out.push(p); });
    }
  });
  return out.slice(0, 8);
}

// The parts of one day, in minutes, before they are cut into 30-minute blocks.
function djParts(o) {
  const { role, M, S, core, focus, needs, subject, checkSkill, cycle } = o;
  const P = core.piece, where = P ? `${P.where} of ${P.file}` : "today's lesson in your teacher's guide";
  const rd = core.rd || null, RM = o.RM;
  const topic = rd ? (rd.seg.title || rd.seg.kind) : core.lessons.length ? core.lessons.map(l => l.title).join(" and ") : P ? P.topic || P.title : djSkillName(subject, checkSkill);
  const words = P ? djKeyWords(P.text, 5) : [];
  const acts = P ? djActivities(P) : [];
  const lib = LIBRARY[checkSkill] || {};
  const skillName = djSkillName(subject, checkSkill);
  const C = M - S, parts = [];
  const part = (kind, min, title, steps, extra) => parts.push(Object.assign({ id: "", kind, min: Math.max(3, Math.round(min)), title, steps: steps.filter(Boolean), piece: P ? P.id : null }, extra || {}));
  const stdLine = core.lessons.length ? `Standards: ${[...new Set(core.lessons.flatMap(l => l.standards))].join(", ")}.` : "";
  const teach = (min, prefix) => rd ? teachRoadmap(min) : teachContent(min, prefix);
  // A roadmap day: each of its items (prereading, read, a reread skill, comparative reading, the assessment) gets its time,
  // with the roadmap's own steps, its standard and its pages, and the slides and pages it names from the teacher's files.
  const teachRoadmap = min => {
    const its = rd.items, w = it => (it.assessment ? 3 : it.skill ? 2 : 1.5), tot = its.reduce((a, it) => a + w(it), 0) + (rd.outcome ? 0.6 : 0);
    const ofItem = it => (core.pieces || []).filter(pc => djRoadmapPieces({ items: [it], seg: rd.seg, outcome: null }, [pc]).length);
    const show = (it, pcs) => pcs.length ? [`Show ${pcs.map(x => x.where).join(", ")} of ${pcs[0].file}.`, `From the ${/^Slide/.test(pcs[0].where) ? "slides" : "pages"}: “${djExcerpt(pcs.map(x => x.text).join(" "), 220)}”`] : (djRefText(it.refs || {}) ? [`Use ${djRefText(it.refs)}${RM && RM.resource ? ` (${RM.resource})` : ""}.`] : []);
    const stdOf = it => it.standard ? ` (${it.standard})` : "";
    its.forEach(it => {
      const m = min * w(it) / tot, pcs = ofItem(it), first = pcs[0] || P;
      const keyWords = first ? djKeyWords(pcs.map(x => x.text).join(" ") || first.text, 5) : [];
      const extra = { piece: first ? first.id : null, pieces: pcs.map(x => x.id), refs: it.refs, standard: it.standard };
      if (it.assessment) return part("assess", m, it.label, [`Give the ${it.label}. Students work alone.`, "Collect it; it is the roadmap's own assessment for this text set."], extra);
      if (it.phase === "Prereading") return part("model", m, it.label, it.steps.map(st => /concept|topic/i.test(st) && RM && RM.essentialQuestion ? `${st}: ask the essential question, “${RM.essentialQuestion}”` : /vocabulary/i.test(st) && keyWords.length ? `${st}: ${keyWords.join(", ")}` : /genre/i.test(st) ? `${st}: ${rd.seg.kind || "the text"}${/anchor|shared|paired/i.test(rd.seg.kind) ? " (informational text)" : ""}` : st).concat(show(it, pcs)), extra);
      if (/^Read/.test(it.phase)) return part("guided", m, it.label + stdOf(it), [it.purpose ? `Purpose: ${it.purpose}.` : "First read: understand the text."].concat(it.steps, show(it, pcs)), extra);
      if (it.phase === "Comparative reading") return part("guided", m, "Comparative reading", [it.question || it.steps[0], ...show(it, pcs), "Students compare the two texts on a T-chart, then share one similarity and one difference."], extra);
      // a reread skill: I do, we do, you do
      const a = m * 0.35, b = m * 0.35, c = m - a - b, acts = pcs.flatMap(x => djActivities(x)).slice(0, 2);
      part("model", a, `Reread: ${it.label}${stdOf(it)}`, [`Reread a chunk of ${rd.seg.title || "the text"} and model ${it.label.toLowerCase()} out loud.`].concat(it.steps, show(it, pcs)), extra);
      part("guided", b, `Together: ${it.label}`, [acts[0] ? `From your content: ${acts[0]}` : `Find the next example of ${it.label.toLowerCase()} in the text together; students explain on whiteboards.`, "Call on 3 or 4 students; fix one mistake out loud."], extra);
      part("independent", c, `On your own: ${it.label}`, [it.refs && it.refs.rwc ? `Students complete RWC ${it.refs.rwc}.` : `Students answer two questions about ${it.label.toLowerCase()} in their own words.`, "Pull a small group to the table for anyone who is stuck."], extra);
    });
    if (rd.outcome) part("close", Math.max(3, min * 0.6 / tot), "Student desired outcome", [rd.outcome.text && !/^(RWC|Your Turn|Anchor)/i.test(rd.outcome.text) ? `Students answer: “${rd.outcome.text}”` : `Students complete ${djRefText(rd.outcome.refs || {}) || rd.outcome.text}.`, "Collect it as an exit ticket."], { refs: rd.outcome.refs });
  };
  const teachContent = (min, prefix) => {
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
      RM && RM.essentialQuestion ? `Ask the essential question: “${RM.essentialQuestion}” Students turn and talk for one minute about what they already know.` : `Ask: “What do you already know about ${topic.toLowerCase()}?” Students turn and talk for one minute.`,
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
    const was = o.prev ? o.prev.items.map(x => x.label).join(" and ") : "";
    part("activate", 5, was ? `Warm-up: remember ${was}` : `Warm-up: remember ${djLower(skillName)}`, [
      was ? `Ask: “What did we learn yesterday about ${was.toLowerCase()}?” Students answer on whiteboards, then explain to a partner.` : "Show one question from yesterday. Students answer on whiteboards, then explain to a partner how they got it.",
      rd ? `Connect it: “Today: ${rd.items.map(x => x.label).join(" and ")}.”` : P ? `Connect it: “Today we use the same skill with ${(P.topic || P.title).toLowerCase()}.”` : ""]);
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
        djRoadmapSkillLink(o, g.skill),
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
// With a roadmap, skill time uses what the roadmap teaches: this week's phonics and spelling for foundational skills, the
// day's text for vocabulary and comprehension, so the remediation and the required content go together.
function djRoadmapSkillLink(o, skill) {
  if (!o.RM || !o.core.rd) return "";
  const wk = o.RM.weeks[o.week] || {}, rd = o.core.rd, title = rd.seg.title || "today's text";
  const skillItem = rd.items.find(x => x.skill);
  if (["PA", "PH", "HFW"].includes(skill)) {
    const f = (wk.foundations || []).map(x => x.name), sp = (wk.spelling || []).map(x => x.name + (x.te ? ` (TE ${x.te})` : ""));
    return f.length || sp.length ? `This week's roadmap: ${f.length ? "phonics " + f.join(", ") : ""}${f.length && sp.length ? "; " : ""}${sp.length ? "spelling " + sp.join(", ") : ""}. Build today's words from it, then find them in ${title}.` : "";
  }
  if (skill === "VOC") return `Words from ${title}: ${skillItem && /meaning|vocab|word/i.test(skillItem.label) ? skillItem.label.toLowerCase() + ", then " : ""}the text's critical vocabulary, with context clues.`;
  return `Reread a short chunk of ${title} with the group${skillItem ? ` and practice ${skillItem.label.toLowerCase()}` : ""}.`;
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
  const subject = plan.subject, skill = (plan.cycleSkills || {})[cycle] || plan.checkSkill, band = Math.max(0, Math.min(5, plan.grade | 0));
  const seed = `${plan.id}|${role}|${cycle}`, n = role === "practice" ? 8 : 6;
  const taught = new Set(plan.days.filter(d => d.cycle === cycle && d.roadmap).flatMap(d => d.roadmap.items.map(x => x.standard)).filter(Boolean));
  let stds = plan.standards.filter(s => s.skill === skill).map(s => s.code);
  if (taught.size && stds.some(c => taught.has(c))) stds = stds.filter(c => taught.has(c));
  const code = stds[0] || "";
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
  return { role, cycle, skill, title: djCheckTitle(plan, role, cycle), items, passage, writer: "Odin's questions", standards: stds.slice(0, 20) };
}
function djCheckTitle(plan, role, cycle) {
  return `${role === "pre" ? "Pre-check" : role === "post" ? "Post-check" : "Practice"} ${cycle} · ${djSkillName(plan.subject, (plan.cycleSkills || {})[cycle] || plan.checkSkill)}`.slice(0, 80);
}
// With AI: questions written from the content the class is taught that cycle.
function djAiCheckPrompt(plan, role, cycle) {
  const days = plan.days.filter(d => d.cycle === cycle), pieces = days.map(d => plan.pieces.find(p => p.id === d.piece)).filter(Boolean);
  const cs = (plan.cycleSkills || {})[cycle] || plan.checkSkill;
  const skill = djSkillName(plan.subject, cs), passage = plan.subject === "reading" && ["LIT", "INF", "AG"].includes(cs);
  const taught = [...new Set(days.flatMap(d => d.roadmap ? d.roadmap.items.filter(x => x.phase === "Reread" || x.phase === "Comparative reading").map(x => x.label + (x.standard ? ` (${x.standard})` : "")) : []))];
  const topic = [...new Set(days.flatMap(d => d.lessonTitles))].join("; ").slice(0, 200) || "the unit's content below";
  const pr = aiPromptQuestions({ subject: plan.subject, band: Math.max(0, Math.min(5, plan.grade | 0)), skill, topic, n: role === "practice" ? 8 : 6, choices: 4, kind: role === "practice" ? "practice" : "test", passage });
  const excerpt = pieces.map(p => djExcerpt(p.text, 900)).join("\n---\n").slice(0, 5000);
  const stds = plan.standards.filter(s => s.skill === cs).map(s => `${s.code} (${s.label})`).join("; ");
  pr.user += `\n${role === "pre" ? "This is a pre-check, before the lessons" : role === "post" ? "This is a post-check, after the lessons: ask about the same skill as the pre-check with new questions" : "This is a practice sheet during the lessons"}.`
    + (stds ? `\nStandards: ${stds}.` : "") + (taught.length ? `\nThis cycle teaches: ${taught.join("; ")}. Ask about these.` : "") + (excerpt ? `\nBase the questions on this curriculum content the class is learning (use its topics and words, not its exact questions):\n${DJ_CONTENT}` : "");
  pr.content = excerpt;
  return pr;
}

// ---------- AI: one day's steps rewritten from the content ----------
function djAiDayPrompt(plan, day, needsText) {
  const pieces = [...new Set(day.blocks.flatMap(b => b.parts.flatMap(p => [p.piece].concat(p.pieces || [], (p.groups || []).map(g => g.piece)))))].filter(Boolean)
    .map(id => plan.pieces.find(p => p.id === id)).filter(Boolean);
  const parts = [], seen = new Set();
  day.blocks.forEach(b => b.parts.forEach(p => { if (seen.has(p.id)) return; seen.add(p.id); parts.push(p); }));
  const grade = aiGradeWord(Math.max(0, Math.min(5, plan.grade | 0)));
  const lines = [
    `Plan day ${day.n} of a two-week ${plan.subject} unit for a ${grade} class. ${day.role === "pre" ? "Today starts with activating prior knowledge, then a pre-check." : day.role === "post" ? "Today has the post-check." : ""}`,
    `Today's lesson: ${day.lessonTitles.join("; ") || "continue the unit"}.`,
    day.roadmap ? `The roadmap for today (day ${day.roadmap.day}): ${day.roadmap.kind} ${day.roadmap.text ? "“" + day.roadmap.text + "”" : ""}: ${day.roadmap.items.map(x => x.label + (x.standard ? ` (${x.standard})` : "") + (djRefText(x.refs || {}) ? ` [${djRefText(x.refs)}]` : "")).join("; ")}${day.roadmap.outcome ? `. Desired outcome: ${day.roadmap.outcome.text}` : ""}. Keep to it: teach exactly these steps and skills, with these pages and slides.` : "",
    plan.roadmap && plan.roadmap.essentialQuestion ? `Essential question: ${plan.roadmap.essentialQuestion}` : "",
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
  const done = days.filter(d => d.n < post.n && d.done).length, need = Math.min(plan.postAfter, post.n - days[0].n);
  return { ready: done >= need || post.done, done, need, preDone: !!(pre && pre.done) };
}

if (typeof module !== "undefined") module.exports = Object.assign(module.exports || {}, { djMakePlan, djNeeds, djSchoolDays, djBlocks, djBuiltInCheck, djCheckSkill, djPostReady, djAiDayPrompt, djAiMergeDay, djAiCheckPrompt, djAiJoin, djNeedsText, djSubjectMinutes, DJ_KIND });
