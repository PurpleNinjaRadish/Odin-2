// =====================================================================================================
// Di-Jestor: reading the teacher's content (textbook PDFs, slide shows, Word files, text, roadmaps) on the device,
// cutting it into pieces (a page, a slide, a section), and finding which pieces and activities best fit the skills
// students need and the standards the roadmap teaches. Files are read in the browser and never sent anywhere; only
// short pieces the teacher's plan uses go to the AI, and only when the teacher picks an AI.
// Content matching uses words in the content and Odin's skill tiers and standards: never students' names or codes.
// =====================================================================================================

// ---------- zip files (.pptx, .docx) without a library: the browser's own DecompressionStream ----------
async function djUnzip(buf, want) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), out = {};
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This file isn't a PowerPoint or Word file Di-Jestor can open.");
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder("utf-8");
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!want(name)) continue;
    const ln = dv.getUint16(off + 26, true), lx = dv.getUint16(off + 28, true), start = off + 30 + ln + lx;
    const data = u8.subarray(start, start + csize);
    if (method === 0) out[name] = dec.decode(data);
    else if (method === 8) {
      const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      out[name] = dec.decode(await new Response(ds).arrayBuffer());
    }
  }
  return out;
}
const djXmlText = x => x.replace(/<a:br\/>/g, "\n").replace(/<\/a:p>/g, "\n").replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");

async function djReadPptx(buf) {
  const files = await djUnzip(buf, n => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(n));
  const num = n => +n.match(/(\d+)\.xml$/)[1], parts = [];
  Object.keys(files).filter(n => n.includes("/slides/")).sort((a, b) => num(a) - num(b)).forEach(n => {
    const k = num(n), runs = files[n].replace(/<\/a:p>/g, "</a:p>\n").match(/<a:t>[^<]*<\/a:t>|\n/g) || [];
    const text = djXmlText(runs.join("")).replace(/\n{2,}/g, "\n").trim();
    const nn = files[`ppt/notesSlides/notesSlide${k}.xml`];
    const notes = nn ? djXmlText((nn.replace(/<\/a:p>/g, "</a:p>\n").match(/<a:t>[^<]*<\/a:t>|\n/g) || []).join("")).replace(/\n{2,}/g, "\n").replace(/^\s*\d+\s*$/m, "").trim() : "";
    if (text || notes) parts.push({ where: `Slide ${k}`, text: text + (notes ? `\nTeacher notes: ${notes}` : "") });
  });
  return parts;
}
async function djReadDocx(buf) {
  const f = (await djUnzip(buf, n => n === "word/document.xml"))["word/document.xml"] || "";
  const paras = (f.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map(p => ({
    head: /<w:pStyle w:val="(Heading\d|Title)"/.test(p),
    text: djXmlText((p.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>/g) || []).map(t => t === "<w:tab/>" ? " " : t).join("")).trim()
  })).filter(p => p.text);
  return djSections(paras, "Section");
}
// Plain text: a heading line (short, no full stop) or a blank-line gap starts a piece; long pieces are cut near 1,800 characters.
function djReadText(t) {
  const lines = String(t || "").replace(/\r/g, "").split("\n");
  const paras = [];
  let buf = [];
  const flush = () => { if (buf.length) paras.push({ head: false, text: buf.join(" ").trim() }); buf = []; };
  lines.forEach(l => {
    const s = l.trim();
    if (!s) return flush();
    if (/^(#{1,4}\s|unit\b|lesson\b|day\s*\d|week\s*\d|chapter\b)/i.test(s) || (s.length < 70 && !/[.?!,;:]$/.test(s) && /^[A-Z0-9]/.test(s) && s.split(" ").length <= 9)) {
      flush(); paras.push({ head: true, text: s.replace(/^#+\s*/, "") });
    } else buf.push(s);
  });
  flush();
  return djSections(paras, "Part");
}
function djSections(paras, word) {
  const out = [];
  let cur = null;
  const push = () => { if (cur && cur.text.trim()) out.push(cur); };
  paras.forEach(p => {
    if (p.head || !cur || cur.text.length > 1800) { push(); cur = { where: p.head ? p.text.slice(0, 60) : `${word} ${out.length + 1}`, text: p.head ? p.text + "\n" : "" }; if (p.head) return; }
    cur.text += p.text + "\n";
  });
  push();
  return out.map(s => ({ where: s.where, text: s.text.trim() }));
}
async function djReadPdf(buf) {
  if (!globalThis.pdfjsLib) { await djLoadScript("vendor/pdfjs/pdf.worker.min.js"); await djLoadScript("vendor/pdfjs/pdf.min.js"); }
  const lib = globalThis.pdfjsLib;
  const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false }).promise;
  const parts = [];
  for (let i = 1; i <= Math.min(doc.numPages, 400); i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let last = null, s = "";
    tc.items.forEach(it => { const y = it.transform ? Math.round(it.transform[5]) : 0; if (last !== null && Math.abs(y - last) > 2) s += "\n"; else if (s && !s.endsWith(" ")) s += " "; s += it.str; last = y; });
    s = s.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
    if (s) parts.push({ where: `Page ${i}`, text: s });
  }
  if (!parts.length) throw new Error("This PDF has no text Di-Jestor can read (it may be scanned pictures). Paste its text instead, or use the publisher's digital copy.");
  return parts;
}
function djLoadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("Couldn't load the PDF reader.")); document.head.appendChild(s); });
}
// A roadmap as CSV: date, title, standards (codes separated by spaces or semicolons), and optional unit and activity.
function djReadRoadmapCsv(t) {
  const rows = String(t).replace(/\r/g, "").split("\n").filter(l => l.trim()).map(l => {
    const out = []; let q = false, cell = "";
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cell); cell = ""; } else cell += ch; }
    out.push(cell); return out.map(x => x.trim());
  });
  if (rows.length < 2) return null;
  const h = rows[0].map(x => x.toLowerCase());
  const col = names => h.findIndex(x => names.some(n => x.includes(n)));
  const cd = col(["date"]), ct = col(["title", "lesson"]), cs = col(["standard", "benchmark"]), ca = col(["activit"]), cu = col(["unit"]);
  if (cd < 0 || ct < 0 || cs < 0) return null;
  return rows.slice(1).map((r, i) => {
    const d = new Date(r[cd]);
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(r[cd]) ? r[cd] : isNaN(d) ? "" : d.toISOString().slice(0, 10);
    return { id: `U${i + 1}`, date: iso, title: r[ct], standards: (r[cs].match(DJ_STD_RX) || []), activity: ca >= 0 ? r[ca] : "", unit: cu >= 0 ? r[cu] : "" };
  }).filter(l => l.date && l.title);
}

// ---------- a safety check: does this upload look like student data instead of curriculum content? ----------
// Score reports, rosters and gradebooks have identity columns (student ID, date of birth), assessment columns (scale
// score, percentile, placement) and short record lines: a name and then numbers. Stories, slides, textbook pages, math
// problems and roadmaps have sentences, or lines that start with a date or a number. Codes and full names of students
// Di-Jestor knows count too. "block": it is never added. "warn": the teacher can add it if it really is curriculum.
const DJ_ID_WORDS = /\b(student\s*(id|number|#|no\.?|name)|stu\s*id|fleid|local\s*id|state\s*id|date\s*of\s*birth|birth\s*date|d\.?o\.?b\.?|ssn|social\s*security|guardian|parent\s*(name|phone|email)|home\s*(phone|address)|ell\s*status|ese\s*status|lep\s*status|primary\s*exceptionality|504\s*plan|ethnicity|lunch\s*status)\b/gi;
const DJ_SCORE_WORDS = /\b(scale\s*score|percentile|overall\s*placement|placement|lexile|quantile|achievement\s*level|raw\s*score|percent\s*correct|%\s*correct|proficien\w*|i-?ready|fast\s*pm\s*\d|pm\s*[123]\b|performance\s*matters|diagnostic\s*\d|grade\s*equivalent|benchmark\s*score|mastery\s*(level|status)|test\s*score|score\s*range|growth\s*(score|measure))/gi;
function djRecordLine(l) {
  const t = l.trim();
  if (t.length < 6 || t.length > 160 || /^[\d(]/.test(t) || /[.?!]["”]?$/.test(t)) return false;
  const nums = t.match(/(?<![A-Za-z])\d+(?:[.,]\d+)?%?(?![A-Za-z])/g) || [];
  if (nums.length < 2) return false;
  const words = t.replace(/(?<![A-Za-z])\d+(?:[.,]\d+)?%?/g, " ").split(/[\s,;|\t]+/).filter(w => /[A-Za-z]/.test(w));
  return words.length >= 1 && words.length <= 6 && /^[A-Z][A-Za-z'’-]+(,\s*[A-Z]|\s+[A-Z])/.test(t);
}
function djRosterHits(text, roster) {
  const hits = new Set();
  (roster || []).forEach(s => {
    const c = String(s.code || "").replace(/[^\w-]/g, "");
    if (c && new RegExp(`\\b${c}\\b`, "i").test(text)) hits.add("a student's code");
    const parts = String(s.name || "").split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const f = parts[0].replace(/[^\p{L}'-]/gu, ""), l = parts[parts.length - 1].replace(/[^\p{L}'-]/gu, "");
      if (f && l && (new RegExp(`(?<![\\p{L}])${f}\\s+${l}\\.?(?![\\p{L}])`, "u").test(text) || new RegExp(`(?<![\\p{L}])${l},\\s*${f}(?![\\p{L}])`, "u").test(text))) hits.add("a student's full name");
    }
  });
  return [...hits];
}
function djStudentDataCheck(text, roster) {
  const t = String(text || ""), lines = t.split(/\n/).map(l => l.trim()).filter(Boolean);
  const ids = [...new Set((t.match(DJ_ID_WORDS) || []).map(w => w.toLowerCase().replace(/\s+/g, " ")))];
  const scores = [...new Set((t.match(DJ_SCORE_WORDS) || []).map(w => w.toLowerCase().replace(/\s+/g, " ")))];
  const records = lines.filter(djRecordLine).length, prose = lines.filter(l => l.split(/\s+/).length >= 8 && /[.?!]["”]?$/.test(l)).length;
  const roster_ = djRosterHits(t, roster), reasons = [];
  if (roster_.length) reasons.push(`it has ${roster_.join(" and ")}`);
  if (ids.length) reasons.push(`it has student record columns (${ids.slice(0, 3).join(", ")})`);
  if (scores.length) reasons.push(`it has test score words (${scores.slice(0, 3).join(", ")})`);
  if (records >= 3) reasons.push(`${records} lines look like a name followed by scores`);
  const recRatio = lines.length ? records / lines.length : 0;
  const block = roster_.length > 0 || (ids.length >= 1 && (records >= 3 || scores.length >= 1)) || (scores.length >= 2 && records >= 5);
  const warn = !block && ((scores.length >= 2 && records >= 3) || records >= 5 && recRatio > 0.25 || (recRatio > 0.4 && prose < lines.length * 0.2 && records >= 3) || ids.length >= 2);
  return { level: block ? "block" : warn ? "warn" : "ok", reasons };
}
// Just before content goes to an AI: a student's code or full name never goes, even in a story (first names alone can be characters).
function djContentGuard(text, roster) {
  const hits = djRosterHits(String(text || ""), roster);
  if (hits.length) throw new Error(`This content has ${hits.join(" and ")} in it, so it wasn't sent to the AI. Remove that page or slide from the plan's content.`);
  return true;
}

// One file in, its pieces out: [{ id, file, kind, where, text, title, standards }]
async function djReadFile(file, roster) {
  const name = file.name, ext = (name.split(".").pop() || "").toLowerCase(), buf = await file.arrayBuffer();
  let parts, roadmap = null, raw = "";
  if (ext === "pdf") parts = await djReadPdf(buf);
  else if (ext === "pptx") parts = await djReadPptx(buf);
  else if (ext === "docx") parts = await djReadDocx(buf);
  else if (["txt", "md", "csv", "text"].includes(ext)) {
    const t = new TextDecoder().decode(buf);
    raw = t.replace(/,/g, ", ").replace(/\t/g, " ");
    if (ext === "csv") roadmap = djReadRoadmapCsv(t);
    parts = roadmap ? roadmap.map(l => ({ where: `${l.date} · ${l.title}`, text: `${l.title}. ${l.activity || ""} Standards: ${l.standards.join(", ")}` })) : djReadText(t);
  } else if (["ppt", "doc"].includes(ext)) throw new Error(`${name}: save it as .${ext}x first (File › Save As), then add it again.`);
  else throw new Error(`${name}: Di-Jestor reads PDF, PowerPoint (.pptx), Word (.docx), text and roadmap CSV files.`);
  const check = djStudentDataCheck(raw || parts.map(p => p.where + "\n" + p.text).join("\n"), roster);
  // an instructional roadmap (a day-by-day framework): read what is taught each day
  const roadmapDoc = !roadmap && typeof djParseRoadmap === "function" ? djParseRoadmap(parts) : null;
  return { name, kind: roadmap || roadmapDoc ? "roadmap" : ext === "pptx" ? "slides" : ext === "pdf" ? "pdf" : "text", roadmap, roadmapDoc, parts: djTidy(name, parts), check };
}
function djFromPaste(title, text, roster) {
  return { name: title || "Pasted text", kind: "text", roadmap: null, parts: djTidy(title || "Pasted text", djReadText(text)), check: djStudentDataCheck(text, roster) };
}
function djTidy(fileName, parts) {
  return parts.filter(p => p.text && p.text.replace(/\W/g, "").length > 12).slice(0, 600).map((p, i) => ({
    id: djHash(fileName + "|" + p.where + "|" + i), file: fileName, where: p.where, text: p.text.slice(0, 6000),
    title: (p.text.split("\n").find(l => l.trim().length > 3) || p.where).trim().slice(0, 90),
    topic: (p.text.split("\n").find(l => l.trim().length > 3) || p.where).trim().replace(/^(lesson|day|part|section|chapter|week)\s*\d+\s*[:.\-–]\s*/i, "").slice(0, 80),
    standards: [...new Set(p.text.match(DJ_STD_RX) || [])]
  }));
}
function djHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return "c" + h.toString(36); }
const DJ_STD_RX = /\b(?:ELA|MA)\.(?:K|\d{1,2})\.[A-Z]{1,4}\.\d{1,2}\.\d{1,2}\b/g;

// ---------- what each skill sounds like in a textbook, for matching ----------
const DJ_SKILL_WORDS = {
  PA: "sound sounds phoneme phonemes rhyme rhymes rhyming syllable syllables blend blending segment segmenting onset rime clap oral initial final medial",
  PH: "phonics decode decoding decodable vowel vowels consonant consonants digraph digraphs blend blends long-vowel short-vowel spelling patterns syllable syllables chunk sound-spelling letter-sound",
  HFW: "high-frequency sight automatically heart-word word-wall fluency",
  VOC: "vocabulary meaning meanings context clue clues prefix suffix root synonym antonym define definition glossary multiple-meaning connotation figurative simile metaphor",
  LIT: "story character characters setting plot problem solution theme moral narrator point view fiction fable folktale poem stanza dialogue sequence events retell",
  INF: "informational main idea key details text feature features heading headings caption diagram author purpose fact facts explain nonfiction topic structure cause effect",
  AG: "compare contrast two texts both genres genre poem drama versus same different across paired",
  NUM: "count counting number numbers tens ones place value compare greater less order hundred",
  ADD: "add addition subtract subtraction sum difference plus minus equation fact facts total how many more fewer",
  MG2: "measure measurement length inches centimeters time clock money coins shape shapes graph data sort",
  NS: "place value round rounding add subtract thousands hundreds estimate regroup",
  MD: "multiply multiplication divide division product quotient array arrays equal groups factor factors times",
  FR: "fraction fractions numerator denominator equal parts unit fraction number line compare equivalent whole half fourths",
  MGD: "area perimeter measure time elapsed graph data liquid volume mass angle shape quadrilateral",
  WN: "multiply divide multi-digit whole number factor multiple prime composite remainder place value",
  FD: "fraction fractions decimal decimals tenths hundredths equivalent compare mixed number numerator denominator",
  AR: "expression expressions equation equations variable pattern patterns order operations unknown input output",
  MG5: "volume area perimeter angle angles coordinate plane graph data line plot measure convert units shape"
};
// Activities a textbook names: kept as their own "activity" pieces so a plan can pick the one that best reaches a skill.
const DJ_ACTIVITY_RX = /\b(turn and talk|think[- ]pair[- ]share|partner|small group|whole group|independent|centers?|station|game|sort|hands-on|manipulatives?|anchor chart|graphic organizer|exit ticket|close read|shared read|read aloud|choral|echo read|word work|dictation|journal|model(?:ing)?|we do|you do|i do|practice|activity|explore|investigate|act it out|role play|quick write)\b/i;
function djWords(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(w => w.length > 2); }
const DJ_STOP = new Set("the and for with that this from your are was were will can each what when how why who about into their them they then than have has had not but all any our out use one two three".split(" "));

// Score one piece against a target: { skill, standards: [codes], words: "standard labels and lesson titles" }.
function djScore(piece, target) {
  const text = piece.text.toLowerCase(), why = [];
  let s = 0;
  const std = (target.standards || []).filter(c => piece.standards.includes(c));
  if (std.length) { s += 6 * std.length; why.push("names " + std.join(", ")); }
  const sk = djWords(DJ_SKILL_WORDS[target.skill] || "");
  const hits = [...new Set(sk.filter(w => text.includes(w)))];
  if (hits.length) { s += Math.min(8, hits.length * 1.2); if (hits.length >= 2) why.push("about " + hits.slice(0, 4).join(", ")); }
  const lw = [...new Set(djWords(target.words).filter(w => !DJ_STOP.has(w) && w.length > 3))];
  const lh = lw.filter(w => text.includes(w));
  if (lh.length) { s += Math.min(6, lh.length * 1.5); why.push("matches " + lh.slice(0, 3).join(", ")); }
  if (DJ_ACTIVITY_RX.test(piece.text)) { s += 1.5; why.push("has an activity (" + piece.text.match(DJ_ACTIVITY_RX)[0].toLowerCase() + ")"); }
  if (piece.text.length < 80) s *= 0.6;
  return { score: Math.round(s * 10) / 10, why };
}
function djBestFits(pieces, target, n = 5) {
  return pieces.map(p => ({ p, ...djScore(p, target) })).filter(x => x.score > 1).sort((a, b) => b.score - a.score).slice(0, n);
}
// The activities named in a piece, as short lines a teacher can read.
function djActivities(piece) {
  return piece.text.split(/\n|(?<=[.!?]["”]?)\s+/).map(s => s.trim()).filter(s => s.length > 12 && DJ_ACTIVITY_RX.test(s)).map(s => djExcerpt(s, 200)).slice(0, 4);
}
// Words worth teaching from a piece: longer words that come up more than once, plus bolded-looking glossary lines.
function djKeyWords(text, n = 6) {
  const count = {};
  djWords(text).filter(w => w.length >= 6 && !DJ_STOP.has(w) && !/\d/.test(w)).forEach(w => { count[w] = (count[w] || 0) + 1; });
  return Object.entries(count).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, n).map(x => x[0]);
}
const djExcerpt = (t, n = 320) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).replace(/\s\S*$/, "") + "…" : s; };

if (typeof module !== "undefined") module.exports = Object.assign(module.exports || {}, { djStudentDataCheck, djContentGuard, djReadText, djFromPaste, djScore, djBestFits, djActivities, djKeyWords, djReadRoadmapCsv, djExcerpt, DJ_SKILL_WORDS });
