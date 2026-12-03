// =====================================================================================================
// Di-Jestor: reading an instructional roadmap (for example a district Academic Instructional Roadmap) into what is taught
// on each day: the text read (shared read, anchor text, paired selection), the steps (prereading, read, reread), the
// skill taught in each reread with its standard, the teacher's edition pages (T12-T13), the workbook pages (RWC p. 17),
// the slides (Slides 12-13) and the desired outcomes; plus the standards with their key skills, and each week's
// phonics, grammar, spelling and writing. A PDF's text comes out column by column, with odd spaces ("T 44 - T45",
// "Slide s 14 - 1 6"), so lines are tidied first. Returns null when the document has no day-by-day framework.
// =====================================================================================================
function djTidyLine(l) {
  return String(l || "").replace(/\s+/g, " ").trim()
    .replace(/(\S) s\b(?=[\s:,.?]|$)/g, (m, a) => /[A-Za-z]/.test(a) ? a + "s" : m)       // "Diagram s" → "Diagrams"
    .replace(/(\d|[A-Za-z]) ?- ?(?=\d|[A-Za-z])/g, (m, a) => a + "-")                      // "1 - 2" → "1-2", "grade - level" → "grade-level"
    .replace(/\bT (\d)/g, "T$1").replace(/ +([:;,.?])/g, "$1").replace(/\bES OL\b/, "ESOL").replace(/\bES E\b/, "ESE");
}
const DJ_STD_LINE = /^((?:ELA|MA)\.(?:K|\d{1,2})\.[A-Z]{1,4}\.\d{1,2}\.\d{1,2})\s*:\s*(.*)$/;
const djRefNums = s => String(s || "").replace(/\s+/g, "");
function djRefs(text) {
  const t = String(text || ""), out = {};
  const te = t.match(/\bT\s?(\d{1,3})(?:\s*-\s*T?\s?(\d{1,3}))?\b/);
  if (te) out.te = te[2] ? `T${te[1]}-T${te[2]}` : `T${te[1]}`;
  const rwc = t.match(/\bRWC\s*p?\.?\s*(\d{1,3})(?:\s*-\s*(\d{1,3}))?/i);
  if (rwc) out.rwc = rwc[2] ? `p. ${rwc[1]}-${rwc[2]}` : `p. ${rwc[1]}`;
  const sl = t.match(/\bSlides?\s*([\d\s]+?)(?:-\s*([\d\s]+))?\s*$/i) || t.match(/\bSlides?\s*([\d\s]+?)(?:-\s*([\d\s]+))?(?=\D|$)/i);
  if (sl) { const a = +djRefNums(sl[1]), b = sl[2] ? +djRefNums(sl[2]) : a; if (a && b >= a && b - a < 60) out.slides = [a, b]; }
  return out;
}
const djIsRef = l => /^(•\s*)?((Anchor Text |Instructional )?PPT\s+)?(Slides?\s*\d|RWC\s*p|T\s?\d{1,3}(\s*-\s*T?\s?\d{1,3})?$|Your Turn RWC)/i.test(l) || /^(Anchor Text|Shared Read|Paired Selection)?\s*PPT\s+Slides?/i.test(l);
const djMergeRefs = (a, b) => { const o = Object.assign({}, a); Object.entries(b).forEach(([k, v]) => { if (!o[k]) o[k] = v; else if (k === "slides") o[k] = [Math.min(o[k][0], v[0]), Math.max(o[k][1], v[1])]; }); return o; };

function djParseRoadmap(parts) {
  // lines a narrow column wrapped: "Anchor Text PPT Slides" + "8 - 10", "Student Desired" + "Outcome:"
  const unwrap = L => L.reduce((out, l) => {
    const prev = out[out.length - 1];
    if (prev && ((/(PPT|Slides?)$/i.test(prev) && /^(Slides?\s*)?\d/i.test(l)) || (/Desired$/i.test(prev) && /^Outcome/i.test(l)) || (/^(Student|Assessment Student)$/i.test(prev) && /^Desired/i.test(l)))) out[out.length - 1] = prev + " " + l;
    else out.push(l);
    return out;
  }, []);
  const pages = parts.map(p => unwrap(p.text.split("\n").map(djTidyLine).filter(Boolean)));
  const all = pages.flat(), joined = all.join("\n");
  const fw = pages.findIndex(L => L.some(l => /^Days? \d{1,2}(-\d{1,2})?$/.test(l)) && L.some(l => /instructional framework|instructional days/i.test(l)));
  if (fw < 0) return null;
  const rm = { kind: "roadmap", unit: "", subject: "", grade: null, pacing: null, days: 0, essentialQuestion: "", resource: "", standards: [], weeks: {}, writingTask: "", segments: [] };
  // ---- the header ----
  const after = (rx, n = 1) => { const i = all.findIndex(l => rx.test(l)); return i < 0 ? "" : all.slice(i + 1, i + 1 + n).join(" "); };
  const pace = joined.match(/Pacing Window:?\s*\n?\s*(\d{1,2}\/\d{1,2}\/\d{4})-(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const iso = s => { const [m, d, y] = s.split("/").map(Number); return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; };
  if (pace) rm.pacing = { start: iso(pace[1]), end: iso(pace[2]) };
  rm.subject = /math/i.test(after(/^Department/)) ? "math" : /reading|language arts|ela/i.test(after(/^Department/) + " " + joined.slice(0, 400)) ? "reading" : "";
  const g = after(/^Grade Level/); if (/^(K|\d{1,2})\b/.test(g)) rm.grade = g[0] === "K" ? 0 : parseInt(g, 10);
  rm.unit = (all.find(l => /^Unit \d+/i.test(l)) || "").slice(0, 80);
  const eqi = all.findIndex(l => /^Essential Question/i.test(l));
  if (eqi >= 0) { let q = all[eqi].replace(/^Essential Question\(s\)?:?\s*/i, ""); for (let k = eqi + 1; k < all.length && !/[?]$/.test(q) && k < eqi + 4 && !/:$/.test(all[k]); k++) q += " " + all[k]; rm.essentialQuestion = q.trim(); }
  rm.resource = after(/^Primary Core Resource/);
  // ---- standards, their key skills, and each week's foundations and conventions (section I) ----
  let section = "", cur = null, week = null, weekKind = "";
  const W = n => (rm.weeks[n] = rm.weeks[n] || { foundations: [], grammar: [], spelling: [], writing: null });
  for (const l of pages.slice(0, fw).flat()) {
    if (/^II\.\s|Essential Vocabulary|Achievement Level Descriptors/i.test(l)) { section = "stop"; cur = null; week = null; continue; }   // later sections repeat the standards
    if (section === "stop") continue;
    if (/^(FOUNDATIONS|READING AND VOCABULARY|COMMUNICATING THROUGH WRITING|NUMBER SENSE|ALGEBRAIC|GEOMETRY|MEASUREMENT|DATA)/i.test(l)) { section = l; cur = null; week = null; continue; }
    const m = l.match(DJ_STD_LINE);
    if (m) {
      const [txt, ...more] = m[2].split(/\s*(?:Grade \d+ Benchmark Planning Card|✓)\s*/);
      cur = { code: m[1], text: txt, skills: more.map(x => x.trim()).filter(Boolean), section, pending: /Planning Card\s*$/.test(m[2]) }; rm.standards.push(cur); week = null; continue;
    }
    const wk = l.match(/^Week (\d+)\s*:?\s*(.*)$/);
    if (wk) { week = +wk[1]; weekKind = /FOUNDATIONS/i.test(section) ? "foundations" : cur && /C\.3\.1/.test(cur.code) ? "grammar" : "foundations"; if (wk[2]) W(week)[weekKind].push({ name: wk[2] }); continue; }
    if (week && !/^(II|III|IV|V|VI)\.|MIAMI|ACADEMIC|✓ Tested/.test(l) && l.length < 60) { W(week)[weekKind].push({ name: l }); continue; }
    if (cur) {
      if (/^(Writing Types|Writing Framework|Conventions Chart|Cursive|Common Greek|Affixes|Morph|Fluency Norms|Grade \d+ YAG)/i.test(l)) { cur.done = true; continue; }
      if (/^Grade \d+ Benchmark Planning Card\s*$/i.test(l)) { cur.pending = true; continue; }
      if (cur.pending && !/✓/.test(l)) { cur.skills.push(l.replace(/^Grade \d+ Benchmark Planning Card\s*/i, "")); cur.pending = false; continue; }
      if (cur.done) continue;
      if (/✓/.test(l)) l.split("✓").slice(1).forEach(s => { const t = s.trim(); if (t) cur.skills.push(t); });
      else if (/Planning Card\s+\S/.test(l)) cur.skills.push(l.split(/Planning Card\s+/)[1]);
      else if (cur.skills.length && !/[.:]$/.test(cur.skills[cur.skills.length - 1]) && /^[a-z]/.test(l) && l.length < 60) cur.skills[cur.skills.length - 1] += " " + l;
      else if (!cur.skills.length && /^[a-z(]/.test(l) && !/^[a-z]\. /.test(l)) cur.text += " " + l;
    }
  }
  rm.standards.forEach(s => { delete s.pending; delete s.done; s.skills = s.skills.map(x => x.replace(/\s+/g, " ").trim()).filter(x => x.length > 3 && !/^Tested on/i.test(x)); });
  // ---- the day-by-day framework ----
  const L = pages[fw];
  const tf = L.findIndex(l => /instructional days/i.test(l));
  if (tf >= 0) { rm.days = parseInt(L[tf], 10) || 0; }
  const hdr = []; L.forEach((l, i) => { const m = l.match(/^Days? (\d{1,2})(?:-(\d{1,2}))?$/); if (m) hdr.push({ i, from: +m[1], to: +(m[2] || m[1]) }); });
  const actStart = L.findIndex((l, i) => i > hdr[hdr.length - 1].i && /^(Instructional|Resources|PREREADING)/i.test(l));
  hdr.forEach((h, k) => {
    const end = k + 1 < hdr.length ? hdr[k + 1].i : actStart;
    const lines = L.slice(h.i + 1, end).filter(l => !/^(Instructional|Activities|&|Resources)$/i.test(l));
    const bullets = lines.filter(l => /^•/.test(l)).map(l => l.replace(/^•\s*/, ""));
    const plain = lines.filter(l => !/^•/.test(l) && !djIsRef(l) && !/^(Instructional )?PPT$/i.test(l));
    const quoted = lines.find(l => /^[“"]/.test(l));
    const seg = { from: h.from, to: h.to, kind: bullets.length && !plain.length ? bullets.join(" and ") : plain[0] || "",
      title: (quoted || (plain.length > 1 ? plain[1] : "")).replace(/[“”"]/g, ""), refs: lines.filter(djIsRef).reduce((a, l) => djMergeRefs(a, djRefs(l)), {}),
      ppt: lines.some(l => /PPT/.test(l)), bullets, phases: [], outcome: null, comparative: null };
    rm.segments.push(seg);
  });
  if (!rm.days && rm.segments.length) rm.days = rm.segments[rm.segments.length - 1].to;
  // the activities, column by column: each PREREADING starts the next text's column; COMPARATIVE READING is its own
  const asIdx = L.findIndex((l, i) => i > actStart && /^Assessment$/i.test(l) && /Desired Outcome/i.test(L[i + 1] || ""));
  const act = L.slice(actStart, asIdx > 0 ? asIdx : L.length);
  const cols = []; let col = null, phase = null, item = null;
  const reading = rm.segments.filter(s => s.title), other = rm.segments.filter(s => !s.title);
  for (const raw of act) {
    const l = raw.replace(/^(PREREADING|READ|REREAD)\s*:\s*[a-z]{1,6}$/, "$1:");
    if (/^[a-z]{1,6}$/.test(l)) continue;                                           // stray hidden text ("es", "sourc")
    if (/^PREREADING/i.test(l)) { col = { kind: "read", phases: [] }; cols.push(col); phase = { name: "Prereading", items: [], refs: {}, skills: [] }; col.phases.push(phase); item = null; continue; }
    if (/^COMPARATIVE READING/i.test(l)) { col = { kind: "comparative", phases: [], text: [] }; cols.push(col); phase = { name: "Comparative reading", items: [], refs: {}, skills: [] }; col.phases.push(phase); item = null; continue; }
    if (!col) continue;
    if (/^REREAD\b/i.test(l)) { phase = { name: "Reread", items: [], refs: {}, skills: [], purpose: l.replace(/^REREAD\s*:?\s*/i, "") }; col.phases.push(phase); item = null; continue; }
    if (/^READ\b/i.test(l)) { phase = { name: "Read", items: [], refs: {}, skills: [], purpose: l.replace(/^READ\s*:?\s*/i, "") }; col.phases.push(phase); item = null; continue; }
    if (l === "&") { phase.name = phase.name === "Read" ? "Read and reread" : phase.name; continue; }
    // a wrapped bullet: the last one ended mid-phrase ("Central Idea and" + "Details")
    const lastText = item ? item.name : phase.items[phase.items.length - 1];
    if (lastText && !/^•/.test(l) && !djIsRef(l) && /(\band|\bor|\bof|\bthe|\bto|\ba|&|,|:)$/i.test(lastText) && !(item && (item.note || Object.keys(item.refs).length))) {
      if (item) item.name += " " + l; else phase.items[phase.items.length - 1] += " " + l;
      continue;
    }
    if (djIsRef(l)) { const r = djRefs(l); if (item) item.refs = djMergeRefs(item.refs, r); else phase.refs = djMergeRefs(phase.refs, r); continue; }
    if (/^•/.test(l)) {
      const t = l.replace(/^•\s*/, "");
      if (phase.name.startsWith("Reread") || (phase.name === "Read and reread" && phase.items.length >= 4)) { item = { name: t, refs: {}, note: "" }; phase.skills.push(item); }
      else { phase.items.push(t); item = null; }
      continue;
    }
    // a line that carries on: the purpose, the last bullet, or a note on the skill
    if (item) { if (/^[a-z]/.test(l) && !item.note) item.name += " " + l; else item.note = (item.note + " " + l).trim(); }
    else if (phase.items.length && /^[a-z(]/.test(l)) phase.items[phase.items.length - 1] += " " + l;
    else if (phase.purpose != null && !phase.items.length) phase.purpose += " " + l;
    else if (col.kind === "comparative") col.text.push(l);
    else phase.items.push(l);
  }
  // "Read and reread": the skill bullets came after "&"; take bullets that look like skills (the last ones) out of the items
  cols.forEach(c => c.phases.forEach(p => {
    if (p.name === "Read and reread" && !p.skills.length) {
      const k = p.items.findIndex(x => /perspective|feature|structure|meaning|source|theme|character|point of view|figurative|compare/i.test(x));
      if (k >= 0) { p.skills = p.items.splice(k).map(n => ({ name: n, refs: {}, note: "" })); }
    }
  }));
  // refs written under "& REREAD" belong to its last skill
  cols.forEach(c => c.phases.forEach(p => { if (p.skills.length && Object.keys(p.refs).length && p.name !== "Prereading") { const s = p.skills[p.skills.length - 1]; s.refs = djMergeRefs(s.refs, p.refs); p.refs = {}; } }));
  cols.filter(c => c.kind === "read").forEach((c, k) => { if (reading[k]) reading[k].phases = c.phases; });
  const comp = cols.find(c => c.kind === "comparative");
  if (comp) {
    const target = other[other.length - 1] || rm.segments[rm.segments.length - 1];
    const text = comp.phases[0].items.concat(comp.text).join(" ");
    target.comparative = { text: text.replace(/\s+/g, " ").trim(), refs: comp.phases[0].refs, question: (text.match(/How did[^?]+\?[^?]*\?[^?]*\?/) || text.match(/How did[^?]+\?/) || [""])[0] };
  }
  // the desired outcomes, in the same column order; what is left over is the last column's (the assessment)
  if (asIdx > 0) {
    const rest = L.slice(asIdx + 1), outs = [];
    rest.forEach(l => { if (/Desired Outcome/i.test(l)) outs.push([]); else if (outs.length) outs[outs.length - 1].push(l); });
    outs.forEach((o, k) => {
      const seg = reading[k]; if (!seg) return;
      let keep = o;
      if (k === outs.length - 1 && other.length) { const cut = o.findIndex((l, i) => i > 0 && !djIsRef(l) && !/\?$/.test(l) && !/^[a-z]/.test(l)); if (cut > 0) { other[other.length - 1].assessment = o.slice(cut).join(" "); keep = o.slice(0, cut); } }
      seg.outcome = { text: keep.filter(l => !djIsRef(l) || /\?/.test(l)).join(" ").replace(/^T\d+\s*_\s*/, "").trim(), refs: keep.reduce((a, l) => djMergeRefs(a, djRefs(l)), {}) };
      if (!seg.outcome.text) seg.outcome.text = keep.join(" ");
    });
  }
  // ---- the writing framework and weekly grammar and spelling, with their pages ----
  let wkind = "";
  pages.slice(fw + 1).flat().forEach((l, i, A) => {
    if (/^Extended Writing/i.test(l)) rm.writingTask = A[i + 1] + (A[i + 2] && /^[a-z]/.test(A[i + 2]) ? " " + A[i + 2] : "");
    if (/^Grammar:?$/i.test(l)) wkind = "grammar"; else if (/^Spelling:?$/i.test(l)) wkind = "spelling"; else if (/^(Conventions|Cursive)/i.test(l)) wkind = "";
    const wk = l.match(/^Week (\d+)\s*:\s*(.+)$/);
    if (wk && wkind) { const list = W(+wk[1])[wkind]; const refs = djRefs(A[i + 1] || ""); const have = list.find(x => x.name.toLowerCase() === wk[2].toLowerCase()); if (have) have.te = refs.te; else list.push({ name: wk[2], te: refs.te }); }
    else if (wk && !wkind) { const steps = []; for (let k = i + 1; k < A.length && /^•/.test(A[k]); k++) steps.push(A[k].replace(/^•\s*/, "")); W(+wk[1]).writing = { title: wk[2], steps }; }
  });
  // ---- each reread skill's standard: the standard whose key skills share the most words with it ----
  const words = s => String(s).toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(w => w.length >= 5 && !/^(about|their|which|these|text|texts|using)$/.test(w));
  const stdFor = name => {
    let best = null, top = 0;
    rm.standards.forEach(s => { const sw = new Set(words(s.skills.join(" ") + " " + s.skills.join(" ") + " " + s.text)); const n = words(name).filter(w => sw.has(w) || sw.has(w.replace(/s$/, "")) || sw.has(w + "s")).length + (words(name).some(w => words(s.skills.join(" ")).includes(w)) ? 1 : 0); if (n > top) { top = n; best = s; } });
    return top >= 1 ? best.code : "";
  };
  rm.segments.forEach(s => s.phases.forEach(p => p.skills.forEach(k => { k.standard = stdFor(k.name); })));
  rm.segments.forEach(s => s.phases.forEach(p => { if (p.name.startsWith("Read")) p.standard = stdFor("summarize central idea relevant details " + p.items.join(" ")); }));
  return rm.segments.length ? rm : null;
}

// ---------- the roadmap's days: which steps and skills fall on each day of a text's column ----------
// A text's column has its prereading, its read and one item per reread skill. They are spread over the text's days in
// order: prereading and read start the first day (with the first skill when there are more items than days).
function djRoadmapDays(rm) {
  const out = [];
  rm.segments.forEach(seg => {
    const n = Math.max(1, seg.to - seg.from + 1), items = [];
    seg.phases.forEach(p => {
      if (p.name === "Prereading" || p.name.startsWith("Read")) items.push({ phase: p.name, label: p.name === "Prereading" ? `Prereading: ${seg.title || seg.kind}` : `${p.name}: ${seg.title || seg.kind}`, steps: p.items, purpose: p.purpose || "", refs: p.refs, standard: p.standard || "" });
      p.skills.forEach(k => items.push({ phase: "Reread", label: k.name, steps: k.note ? [k.note] : [], refs: k.refs, standard: k.standard || "", skill: true }));
    });
    if (seg.comparative) items.push({ phase: "Comparative reading", label: "Comparative reading", steps: [seg.comparative.text], refs: seg.comparative.refs, standard: "", question: seg.comparative.question });
    if (seg.assessment || /assessment/i.test(seg.kind)) items.push({ phase: "Assessment", label: (seg.assessment || "Assessment").replace(/\s*Calendar\s*$/i, ""), steps: [], refs: {}, standard: "", assessment: true });
    if (!items.length) items.push({ phase: seg.kind || "Lesson", label: seg.title || seg.kind || "Lesson", steps: seg.bullets, refs: seg.refs, standard: "" });
    // first day: the prereading and the read together when the column is short
    const groups = Array.from({ length: n }, () => []);
    if (items.length <= n) items.forEach((it, i) => groups[Math.min(n - 1, i)].push(it));
    else {
      const per = items.length / n;
      items.forEach((it, i) => groups[Math.min(n - 1, Math.floor(i / per))].push(it));
    }
    groups.forEach((g, k) => { if (!g.length) g.push(Object.assign({}, items[items.length - 1], { label: "Reread and practice: " + items[items.length - 1].label, review: true })); });
    groups.forEach((g, k) => out.push({ day: seg.from + k, seg: { kind: seg.kind, title: seg.title, refs: seg.refs, ppt: seg.ppt }, items: g, outcome: k === n - 1 ? seg.outcome : null }));
  });
  return out.sort((a, b) => a.day - b.day);
}
const djRoadmapWeek = (rm, dayNo) => Math.min(Math.max(1, ...Object.keys(rm.weeks).map(Number).concat(1)), Math.floor((dayNo - 1) / 5) + 1);
const djRefText = r => [r.te ? `TE ${r.te}` : "", r.rwc ? `RWC ${r.rwc}` : "", r.slides ? `slides ${r.slides[0]}${r.slides[1] !== r.slides[0] ? "-" + r.slides[1] : ""}` : ""].filter(Boolean).join(", ");

if (typeof module !== "undefined") module.exports = Object.assign(module.exports || {}, { djParseRoadmap, djRoadmapDays, djTidyLine, djRefs, djRefText, djRoadmapWeek });
