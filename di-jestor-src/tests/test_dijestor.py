#!/usr/bin/env python3
"""Di-Jestor's checks, in Chromium (pip install playwright && playwright install chromium). Run after python3 build.py.

    python3 tests/test_dijestor.py                                    the standalone demo (../di-jestor/)
    ODIN_URL=http://127.0.0.1:8090/ python3 tests/test_dijestor.py    also connected to a running Odin 0.11+ (password test-pass,
                                                                      a fresh demo database, built with --server)
Demo: a plan from the sample unit and from files (PowerPoint, Word, PDF, a roadmap CSV) made on the spot; 10 days in blocks
of 30 minutes or less, in the schedule's times; the roles (pre-check, lessons, practice, post-check, reteach); skill time
for each chosen group; the daily view; days marked taught opening the post-check; the checks printed as PDF; a stand-in AI
linked as a model writing the days and the checks, with no student's name or code sent.
With Odin: the plan saved in Odin; checks made as Odin sets with the plan, role and skill; scanned answers scoring them and
landing on the week's check (weekly focus); the post-check counting for its standard; days taught marking roadmap lessons
taught; Odin's AI writing a day through Odin's server; Odin Student never getting plans.
"""
import asyncio, io, json, os, re, subprocess, sys, tempfile, urllib.request, zipfile
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT.parent / "di-jestor"
sys.path.insert(0, str(Path(__file__).parent))
import fake_ai  # noqa: E402

FAILS = []
def ok(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        FAILS.append(msg)


def make_files(tmp):
    """A slide show, a Word file and a roadmap, the way PowerPoint and Word store them (zip files of XML)."""
    slide = lambda t, b: f'<p:sld xmlns:a="a" xmlns:p="p"><p:txBody><a:p><a:r><a:t>{t}</a:t></a:r></a:p><a:p><a:r><a:t>{b}</a:t></a:r></a:p></p:txBody></p:sld>'
    pp = tmp / "unit.pptx"
    with zipfile.ZipFile(pp, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("ppt/slides/slide1.xml", slide("Lesson 1: Narrators", "A narrator tells the story. First person uses I and me. Turn and talk: who is telling this story?"))
        z.writestr("ppt/slides/slide2.xml", slide("Lesson 2: Similes", "A simile compares two things with like or as. Partner activity: match each simile to its meaning."))
        z.writestr("ppt/notesSlides/notesSlide2.xml", slide("Model with the poem about the marsh.", "2"))
    dx = tmp / "guide.docx"
    para = lambda t, h=False: f'<w:p>{"<w:pPr><w:pStyle w:val=\"Heading1\"/></w:pPr>" if h else ""}<w:r><w:t>{t}</w:t></w:r></w:p>'
    with zipfile.ZipFile(dx, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", '<w:document xmlns:w="w"><w:body>' + para("Imagery and the five senses", True)
                   + para("Sort the sensory words from the poem into see, hear, smell, touch and taste. Quick write: describe the lunchroom with two senses.")
                   + para("Point of view in a folktale", True) + para("Small group: retell one event as if you were Fox, using first person. The narrator and the characters see different things.") + "</w:body></w:document>")
    csv = tmp / "roadmap.csv"
    csv.write_text("Date,Lesson title,Standards,Activity\n2026-10-14,Sensory language in poems,ELA.3.R.3.1,Poem stations\n", encoding="utf-8")
    return pp, dx, csv


async def make_plan(pg, teacher, subject="reading", sample=True, files=(), ai=None):
    await pg.click("[data-act=new]")
    await pg.click(f"[data-act=wclass]:has-text('{teacher}')")
    await pg.select_option("#w-subject", subject)
    await pg.click("[data-act=wnext]")
    await pg.click("[data-act=wnext]")
    if sample:
        await pg.click("[data-act=sample]")
    if files:
        await pg.set_input_files("#w-files", [str(f) for f in files])
        await pg.wait_for_function("() => !document.body.innerText.includes('Reading ') || document.querySelectorAll('.files li').length >= 3")
    await pg.click("[data-act=wnext]")
    await pg.click("[data-act=wnext]")
    if ai:
        await pg.select_option("#w-ai", ai)
    await pg.click("[data-act=make]")
    await pg.wait_for_selector("text=Week 2", timeout=60000)



ROADMAP_HTML = """<style>@page{size:letter;margin:12mm} body{font:10pt sans-serif} .pg{page-break-after:always} table{border-collapse:collapse;width:100%} td{border:1px solid #999;vertical-align:top;padding:3px}</style>
<div class="pg"><div>Sample District Instructional Roadmap</div><div>Department / Subject Area:</div><div>Elementary English Language Arts/Reading</div>
<div>Grade Level / Course:</div><div>4</div><div>Pacing Window:</div><div>09/14/2026 - 09/25/2026</div><div>Unit 2, Text Set 1</div>
<div>Essential Question(s): How do living things survive in the ocean?</div><div>Primary Core Resource:</div><div>Sample Reading Series (TE)</div>
<div>I. Florida Academic Standards/Benchmark</div><div>FOUNDATIONS</div><div>ELA.4.F.1.3: Use knowledge of grade-level phonics and word-analysis skills to decode words.</div>
<div>Week 1</div><div>Long o</div><div>Week 2</div><div>Long u</div><div>READING and VOCABULARY</div>
<div>ELA.4.R.2.1: Explain how text features contribute to the meaning of texts. Grade 4 Benchmark Planning Card ✓ Text Features: Captions and Maps</div>
<div>ELA.4.R.2.2: Identify the central idea and explain how relevant details support it. Grade 4 Benchmark Planning Card ✓ Central Idea and Details</div>
<div>ELA.4.V.1.3: Use context clues to determine the meaning of unknown words. Grade 4 Benchmark Planning Card ✓ Context Clues</div>
<div>COMMUNICATING THROUGH WRITING</div><div>ELA.4.C.3.1: Follow the rules of standard English grammar. Conventions Chart</div><div>Week 1 Nouns</div><div>Week 2 Plural Nouns</div></div>
<div class="pg"><div>II. Essential Vocabulary</div><div>ELA.4.R.2.1: Explain how text features contribute to the meaning of texts.</div></div>
<div class="pg"><div>IV. Reading Instructional Framework</div><div>Timeframe</div><div>10 instructional days</div><div>(09/14/2026-09/25/2026)</div>
<table><tr><td><div>Days 1 - 3</div><div>Shared Read</div><div>“Life in the Kelp Forest”</div><div>T10 - T25</div></td>
<td><div>Days 4 - 8</div><div>Anchor Text</div><div>Coral Reefs</div><div>Instructional PPT</div><div>T30 - T45</div></td>
<td><div>Day 9 - 10</div><div>• Integrate</div><div>• Assessment</div></td></tr>
<tr><td><div>PREREADING:</div><div>• Introduce the Concept/Topic</div><div>• Build Knowledge &amp; Critical Vocabulary</div><div>READ: purpose is to gain a general</div><div>understanding of the text</div><div>• Summarize</div>
<div>REREAD: purpose is to focus on the</div><div>author’s craft and structure</div><div>• Context Clues</div><div>T14 - T15</div><div>RWC p. 12</div><div>• Text Features: Captions and Maps</div><div>T16 - T17</div><div>RWC p. 14</div></td>
<td><div>PREREADING:</div><div>• Introduce the Concept/Topic</div><div>• Anchor Text PPT Slides 3 - 5</div><div>READ: purpose is to gain a general</div><div>understanding of the text</div><div>• Summarize</div><div>• Anchor Text PPT Slides 6 - 7</div>
<div>REREAD: purpose is to focus on the</div><div>author’s craft and structure</div><div>• Central Idea and Details</div><div>Anchor Text PPT Slides 8 - 10</div><div>RWC p. 22</div><div>• Text Features: Captions and Maps</div><div>Anchor Text PPT Slides 11 - 12</div><div>• Context Clues</div><div>Anchor Text PPT Slides 13 - 14</div></td>
<td><div>COMPARATIVE READING</div><div>How did the authors of “Life in the Kelp Forest” and Coral Reefs present information?</div><div>• Anchor Text PPT Slides 15 - 16</div></td></tr>
<tr><td><div>Assessment</div><div>Student Desired Outcome:</div><div>T20 _ How do captions help a reader?</div><div>T20 - T21</div></td>
<td><div>Student Desired Outcome:</div><div>RWC p. 24</div></td><td><div>Unit 2, Text Set 1 Progress Monitoring Assessment</div></td></tr></table></div>
<div class="pg"><div>IV. Writing Instructional Framework</div><div>Week 1: Build the Foundation for Writing</div><div>• Analyze the prompt</div><div>Week 2: Plan and Draft</div><div>• Plan</div>
<div>Grammar:</div><div>Week 1: Nouns</div><div>T200 - T201</div><div>Week 2: Plural Nouns</div><div>T202 - T203</div><div>Spelling:</div><div>Week 1: Long o</div><div>T210 - T211</div><div>Week 2: Long u</div><div>T212 - T213</div></div>"""
TE_HTML = """<style>.pg{page-break-after:always;font:11pt serif}</style>""" + "".join(f'<div class="pg"><p>Teacher edition lesson page. Model the skill with the kelp forest text. Partner activity: point to the caption and explain what it adds.</p><p>T{n}</p></div>' for n in range(10, 22))


async def roadmap_files(b, tmp):
    pg = await b.new_page()
    await pg.set_content(ROADMAP_HTML); (tmp / "roadmap.pdf").write_bytes(await pg.pdf(format="Letter"))
    await pg.set_content(TE_HTML); (tmp / "te.pdf").write_bytes(await pg.pdf(format="Letter"))
    await pg.close()
    slide = lambda t, b_: f'<p:sld xmlns:a="a" xmlns:p="p"><p:txBody><a:p><a:r><a:t>{t}</a:t></a:r></a:p><a:p><a:r><a:t>{b_}</a:t></a:r></a:p></p:txBody></p:sld>'
    with zipfile.ZipFile(tmp / "Coral Reefs PPT.pptx", "w", zipfile.ZIP_DEFLATED) as z:
        for n in range(1, 17):
            z.writestr(f"ppt/slides/slide{n}.xml", slide(f"Coral Reefs {n}", f"Slide {n}: reefs are built by tiny animals called polyps."))
    return tmp / "roadmap.pdf", tmp / "te.pdf", tmp / "Coral Reefs PPT.pptx"


async def roadmap_test(b, base):
    """A roadmap PDF in a district's layout (columns of days, PREREADING / READ / REREAD, pages and slides): the plan
    follows it day by day, with the slides and teacher's edition pages it names."""
    pg = await b.new_page(viewport={"width": 1200, "height": 900})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    tmp = Path(tempfile.mkdtemp())
    rmp, te, ppt = await roadmap_files(b, tmp)
    await pg.goto(base)
    await pg.wait_for_selector("text=New two-week plan")
    await pg.click("[data-act=new]"); await pg.click("[data-act=wclass]:has-text('Ms. Nguyen')"); await pg.click("[data-act=wnext]"); await pg.click("[data-act=wnext]")
    await pg.set_input_files("#w-files", [str(rmp), str(te), str(ppt)])
    await pg.wait_for_function("() => document.querySelectorAll('.files li').length === 3", timeout=30000)
    rd = await pg.inner_text(".rmread")
    ok("Unit 2, Text Set 1" in rd and "10 instructional days" in rd and "How do living things survive in the ocean?" in rd, "roadmap: the unit, its days and the essential question are read")
    ok("Day 1 · Life in the Kelp Forest: Prereading" in rd and "Day 2 · Life in the Kelp Forest: Context Clues ELA.4.V.1.3 (TE T14-T15, RWC p. 12)" in rd, f"roadmap: the shared read's days, each skill with its standard and pages ({rd[:400]!r})")
    ok("Day 6 · Coral Reefs: Central Idea and Details ELA.4.R.2.2 (RWC p. 22, slides 8-10)" in rd, "roadmap: each reread skill of the anchor text gets its day, standard, page and slides")
    ok("Day 10 · Integrate and Assessment: Unit 2, Text Set 1 Progress Monitoring Assessment" in rd and "Day 9 · Integrate and Assessment: Comparative reading" in rd, "roadmap: comparative reading, then the assessment")
    ok("Week 1: phonics Long o · grammar Nouns · spelling Long o · writing: Build the Foundation for Writing" in rd, "roadmap: each week's phonics, grammar, spelling and writing")
    ok("Mon, Sep 14" in await pg.inner_text("main") or "Sep 14" in (await pg.inner_text(".notice")), "roadmap: the plan moves to the roadmap's first day")
    await pg.click("[data-act=wnext]"); await pg.click("[data-act=wnext]"); await pg.click("[data-act=make]")
    await pg.wait_for_selector("text=Week 2", timeout=60000)
    plan = await pg.evaluate("JSON.parse(localStorage.getItem('dijestor:demoPlans')).find(p => p.classId === '4-201')")
    days = plan["days"]
    ok(len(days) == 10 and days[0]["date"] == "2026-09-14" and days[-1]["date"] == "2026-09-25", "roadmap: ten plan days on the roadmap's dates")
    ok([d["roadmap"]["day"] for d in days] == list(range(1, 11)), "roadmap: plan day n is roadmap day n")
    parts = lambda d: [pt for b_ in d["blocks"] for pt in b_["parts"] if not pt.get("cont")]
    names = lambda d, kind=None: {pc for pt in parts(d) for pc in pt.get("pieces", [])}
    piece_where = {p["id"]: p["where"] for p in plan["pieces"]}
    wh = lambda d: sorted(piece_where.get(x, "") for x in names(d))
    ok(wh(days[5]) == ["Slide 10", "Slide 8", "Slide 9"], f"roadmap: day 6 shows slides 8-10 of the Coral Reefs deck ({wh(days[5])})")
    ok({"Page 5", "Page 6"} <= set(wh(days[0])) or {"Page 5", "Page 6"} <= set(wh(days[1])) or any(w in ("Page 5", "Page 6") for d in days[:3] for w in wh(d)), f"roadmap: teacher's edition pages T14-T15 are found by their page labels ({[wh(d) for d in days[:3]]})")
    steps = " ".join(s for pt in parts(days[0]) for s in pt["steps"])
    ok("How do living things survive in the ocean?" in steps, "roadmap: day 1 asks the essential question")
    ok(any("RWC p. 22" in s for pt in parts(days[5]) for s in pt["steps"]), "roadmap: a reread day ends with its workbook page")
    ok(any(pt["kind"] == "assess" for pt in parts(days[9])), "roadmap: the last day gives the roadmap's assessment")
    k1 = next(c for c in plan["checks"] if c["cycle"] == 1 and c["role"] == "post")
    ok(set(k1["standards"]) <= {"ELA.4.R.2.1", "ELA.4.R.2.2", "ELA.4.V.1.3"} and k1["standards"], f"roadmap: the checks are tagged with standards the cycle teaches ({k1['standards']})")
    await pg.click("button[data-act=today] >> nth=0"); await pg.click("[data-act=day][data-i='5']")
    t = await pg.inner_text(".rmday")
    ok("Roadmap day 6" in t and "Central Idea and Details" in t and "slides 8-10" in t and "spelling Long u" in t, "roadmap: Today shows the roadmap's day, its pages and slides, and the week's spelling")
    ok(not errs, f"roadmap: no page errors {errs[:2]}")
    await pg.close()

async def demo(p):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={"width": 1200, "height": 900}, accept_downloads=True)
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "8077", "--bind", "127.0.0.1"], cwd=DIST, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(0.8)
    try:
        await pg.goto("http://127.0.0.1:8077/")
        await pg.wait_for_selector("text=New two-week plan")
        ok("Demo" in await pg.inner_text("header"), "demo: the page says it is the demo with invented students")
        await make_plan(pg, "Ms. Rivera")
        plan = await pg.evaluate("JSON.parse(localStorage.getItem('dijestor:demoPlans'))[0]")
        ok(len(plan["days"]) == 10, f"demo: a plan of 10 days ({len(plan['days'])})")
        ok([d["role"] for d in plan["days"][:5]] == ["pre", "lesson", "practice", "post", "reteach"], "demo: pre-check, 2 lessons, practice, post-check after 3 lessons, reteach")
        mins = [b_["min"] for d in plan["days"] for b_ in d["blocks"]]
        ok(all(m <= 30 for m in mins) and sum(mins) == 90 * 10, f"demo: every block 30 minutes or less, 90 minutes a day ({sum(mins)})")
        ok(plan["days"][0]["blocks"][0]["start"] == "8:30 AM", "demo: blocks start at the schedule's time")
        sk = [pt for d in plan["days"] for b_ in d["blocks"] for pt in b_["parts"] if pt["kind"] in ("skill", "reteach")]
        ok(len(sk) == 10 and all(sum(x["min"] for x in d["blocks"][-1]["parts"]) == 30 for d in plan["days"]), "demo: 30 minutes of skill time every day")
        ok(all(g.get("codes") for pt in sk for g in pt["groups"]), "demo: each skill-time group lists its students")
        ok(plan["days"][0]["blocks"][0]["parts"][0]["kind"] == "activate" and plan["days"][0]["blocks"][0]["parts"][1]["kind"] == "precheck", "demo: day 1 starts with prior knowledge, then the pre-check")
        ok(len(plan["checks"]) == 6 and all(c["items"] for c in plan["checks"]), "demo: pre-check, practice and post-check for both cycles, each with questions")
        ok(any(pt.get("piece") for d in plan["days"] for b_ in d["blocks"] for pt in b_["parts"]), "demo: the plan uses the sample content")
        ok(await pg.locator("text=Opens after 3 lessons").count() == 2, "demo: both post-checks wait for 3 lessons")
        # print a pre-check
        async with pg.expect_download() as dl:
            await pg.click("[data-act=ckmake][data-r=pre][data-c='1']")
        f = await (await dl.value).path()
        ok(Path(f).read_bytes()[:5] == b"%PDF-" and Path(f).stat().st_size > 2000, "demo: the pre-check sheets save as a PDF")
        # teach: days marked taught open the post-check
        await pg.click("button[data-act=today] >> nth=0")
        await pg.click("[data-act=day][data-i='0']")
        ok(await pg.locator(".block").count() >= 3, "today: the day's 30-minute blocks show")
        ok(await pg.locator("text=Activate prior knowledge").count() >= 1, "today: activating prior knowledge comes first")
        for i in range(3):
            await pg.click(f"[data-act=day][data-i='{i}']")
            await pg.click("[data-act=taught]")
        await pg.click("button[data-act=plan] >> nth=0")
        ok(await pg.locator("text=Opens after 3 lessons").count() == 1, "today: 3 days taught open post-check 1")
        await pg.screenshot(path=str(ROOT / "tests/plan.png"), full_page=True)

        # files: PowerPoint, Word, a roadmap CSV and a PDF
        tmp = Path(tempfile.mkdtemp())
        pp, dx, csv = make_files(tmp)
        pdfp = await b.new_page()
        await pdfp.set_content("<h1>Lesson 4: Figurative language</h1><p>Authors use similes and metaphors so readers can picture a scene. Activity: find three similes in the poem with a partner.</p>")
        (tmp / "textbook.pdf").write_bytes(await pdfp.pdf())
        await pg.click("[data-act=home]")
        await pg.click("[data-act=new]"); await pg.click("[data-act=wclass]:has-text('Ms. Rivera')"); await pg.click("[data-act=wnext]"); await pg.click("[data-act=wnext]")
        await pg.set_input_files("#w-files", [str(pp), str(dx), str(csv), str(tmp / "textbook.pdf")])
        await pg.wait_for_function("() => document.querySelectorAll('.files li').length === 4", timeout=20000)
        txt = await pg.inner_text(".files")
        ok("2 slides" in txt and "2 pieces" in txt and "1 roadmap lesson" in txt and "1 page" in txt, f"files: PowerPoint slides, Word sections, roadmap and PDF read ({txt!r})")
        ok("Sensory language in poems" in await pg.inner_text("main"), "files: the roadmap CSV's lesson joins the two weeks")
        await pg.click("[data-act=wnext]")
        fits = await pg.inner_text(".fit >> nth=0")
        ok("Slide" in fits or "Page" in fits or "Imagery" in fits, "needs: best fits name pages, slides or sections")
        ok("Activity:" in await pg.inner_text("main"), "needs: best fits show the content's activities")

        # the safety check: student data isn't added; a first name in a story is fine
        report, grades = tmp / "scores.csv", tmp / "quiz.txt"
        report.write_text("Student Name,Student ID,Scale Score,Percentile\nGarcia, Ana,1002345,512,45\nLee, Bo,1002346,498,31\nKim, Jo,1002347,530,60\n")
        grades.write_text("Reading quiz results\nTova Q. 8 10 80%\nBrix Z. 6 10 60%\nOdel Y. 9 10 90%\nKip X. 7 10 70%\nWren V. 10 10 100%\n")
        await pg.click("[data-act=wback]")
        await pg.set_input_files("#w-files", [str(report)])
        await pg.wait_for_selector("text=looks like student data")
        ok(await pg.locator(".files li").count() == 4 and "student record columns" in await pg.inner_text(".notice.bad"), "safety: a score report isn't added")
        demo_school = json.loads((ROOT / "odin/demo/school.json").read_text())
        st0 = demo_school["classes"][6]["students"][0]
        await pg.click("details summary"); await pg.fill("#w-ptext", f"Roster note: {st0['name']} needs help.\nMore text here for the class."); await pg.click("[data-act=paste]")
        ok(await pg.locator(".files li").count() == 4 and "full name" in await pg.inner_text(".notice.bad"), "safety: pasted text with a student's full name isn't added")
        await pg.set_input_files("#w-files", [str(grades)])
        await pg.wait_for_selector(".held")
        ok(await pg.locator(".files li").count() == 4 and "name followed by scores" in await pg.inner_text(".held"), "safety: a list of names and scores waits for the teacher")
        await pg.click("[data-act=wnext]")
        ok("decide about the file" in await pg.inner_text(".notice.bad"), "safety: the plan can't go on until the teacher decides")
        await pg.click("[data-act=heldno]")
        ok(await pg.locator(".held").count() == 0 and await pg.locator(".files li").count() == 4, "safety: Don't add it leaves it out")
        await pg.set_input_files("#w-files", [str(grades)]); await pg.wait_for_selector(".held"); await pg.click("[data-act=heldyes]")
        ok(await pg.locator(".files li").count() == 5, "safety: It's curriculum adds it")

        # a linked model (stand-in AI) writes the days and a check
        fake_ai.start(8098)
        await pg.click("[data-act=home]"); await pg.click("[data-act=ai]")
        await pg.select_option("#ai-p", "custom"); await pg.fill("#ai-u", "http://127.0.0.1:8098/v1"); await pg.fill("#ai-m", "stand-in")
        await pg.click("[data-act=aitest]")
        await pg.wait_for_selector("text=it works")
        await pg.click("[data-act=link]")
        await pg.click("[data-act=home]")
        first = next(c for c in demo_school["classes"] if c["id"] == "3-113")["students"][0]["name"].split()[0]
        story = tmp / "story.txt"
        story.write_text(f"Lesson 9: The pond trip\n{first} ran to the pond and counted the ducks. Turn and talk: who is telling this story? The narrator says I.\n")
        await make_plan(pg, "Mr. Thompson", files=[story], ai="linked:0")
        plan2 = await pg.evaluate("JSON.parse(localStorage.getItem('dijestor:demoPlans')).find(p => p.classId === '3-113')")
        steps = [s for d in plan2["days"] for b_ in d["blocks"] for pt in b_["parts"] for s in pt["steps"]]
        ok(sum("AI step one" in s for s in steps) >= 30 and plan2["writer"].startswith("Another service"), "ai: the linked model wrote every day's steps")
        await pg.click("[data-act=ckai][data-r=post][data-c='2']")
        await pg.wait_for_selector("text=New questions written")
        names = [w for c in demo_school["classes"] for s in c["students"] for w in [s["code"]] + [x for x in re.split(r"[\s,.]+", s["name"]) if len(x) >= 3]]
        sent = json.dumps(json.loads(urllib.request.urlopen("http://127.0.0.1:8098/requests").read()))
        reqs = json.loads(urllib.request.urlopen("http://127.0.0.1:8098/requests").read())
        own = json.dumps([[re.split(r'\[\{"id"|curriculum content the class is learning', m["content"])[0] for m in r_["body"]["messages"]] for r_ in reqs])
        ok(not any(re.search(rf"\b{re.escape(n)}\b", own) for n in names), "ai: Di-Jestor's own words carry no student's name or code")
        full = [f"{s_['name'].split()[0]} {s_['name'].split()[-1]}" for c in demo_school["classes"] for s_ in c["students"]]
        ok(not any(n in sent for n in full) and not any(re.search(rf"\b{re.escape(s_['code'])}\b", sent) for c in demo_school["classes"] for s_ in c["students"]), "ai: no student's code or full name was sent")
        ok(f"{first} ran to the pond" in sent, "ai: a story whose character shares a student's first name is sent (no name check on content)")
        ok("Base the questions on this curriculum content" in sent, "ai: the checks are written from the content taught")
        ok(not errs, f"demo: no page errors {errs[:2]}")
        await roadmap_test(b, "http://127.0.0.1:8077/")
    finally:
        srv.terminate()
        await b.close()


async def server(p, url):
    def call(path, body=None, cookie=None):
        req = urllib.request.Request(url + path, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Content-Type": "application/json", **({"Cookie": cookie} if cookie else {})}, method="POST" if body is not None else "GET")
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read() or b"{}"), r.headers.get("Set-Cookie", "")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}"), ""
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={"width": 1200, "height": 900}, accept_downloads=True)
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    try:
        r = await pg.goto(url + "di-jestor/")
        ok("signin" in (await pg.content()).lower() or pg.url.rstrip("/") == url.rstrip("/"), "odin: Di-Jestor sends a signed-out visitor to Odin's sign-in")
        st, _, ck = call("api/signin", {"password": "test-pass"})
        cookie = ck.split(";")[0]
        await ctx.add_cookies([{"name": cookie.split("=")[0], "value": cookie.split("=", 1)[1], "url": url}])
        await pg.goto(url + "di-jestor/")
        await pg.wait_for_selector("text=New two-week plan")
        ok("Odin 0.11" in await pg.inner_text("header"), "odin: connected to Odin")
        tmp = Path(tempfile.mkdtemp())
        pp, dx, csv = make_files(tmp)
        await make_plan(pg, "Ms. Rivera", sample=False, files=[pp, dx])
        st, school, _ = call("api/school", cookie=cookie)
        c = next(x for x in school["classes"] if x["id"] == "3-112")
        ok(len(c["unitPlans"]) == 1 and len(c["unitPlans"][0]["plan"]["days"]) == 10, "odin: the plan is saved in Odin")
        ok(not await pg.evaluate("Object.keys(localStorage).some(k => k.includes('Plans'))"), "odin: no plan kept on the device")
        plan = c["unitPlans"][0]["plan"]
        # make the pre-check and the post-check in Odin
        for role in ("pre", "post"):
            if role == "post":
                await pg.click("[data-act=ckopen][data-c='1']")
            async with pg.expect_download() as dl:
                await pg.click(f"[data-act=ckmake][data-r={role}][data-c='1']")
            ok((Path(await (await dl.value).path()).read_bytes()[:5]) == b"%PDF-", f"odin: the {role}-check is made in Odin and printed")
        st, school, _ = call("api/school", cookie=cookie)
        c = next(x for x in school["classes"] if x["id"] == "3-112")
        sets = [s for s in c["sets"] if s["planId"] == plan["id"]]
        ok(len(sets) == 2 and {s["role"] for s in sets} == {"pre", "post"} and all(s["skill"] == plan["checkSkill"] for s in sets), "odin: the sets carry the plan, role and skill")
        # scan: the first student gets every question right on both
        for s in sets:
            sh = s["sheets"][0]
            st, j, _ = call("api/sheet/result", {"classId": "3-112", "id": sh["id"], "answers": s["key"], "source": "scan"}, cookie)
            ok(st == 200 and j["score"] == s["total"], f"odin: a scanned {s['role']}-check is scored by Odin ({j})")
        st, school, _ = call("api/school", cookie=cookie)
        c = next(x for x in school["classes"] if x["id"] == "3-112")
        dj = [k for k in c["checks"] if k["id"].startswith("dj-3-112-set")]
        ok(len(dj) == 2 and {k["kind"] for k in dj} == {"pre", "post"} and all(k["skill"] == plan["checkSkill"] and len(k["scores"]) == 1 for k in dj),
           "odin: the scores go on the week's checks for the skill (weekly focus)")
        code = sets[0]["sheets"][0]["code"]
        tmpd = Path(tempfile.mkdtemp())
        (tmpd / "class.json").write_text(json.dumps(c))
        (tmpd / "t.js").write_text(f"""const fs=require('fs'),vm=require('vm'),ctx={{}};vm.createContext(ctx);
vm.runInContext(fs.readFileSync({json.dumps(str(ROOT / 'odin/engine.js'))},'utf8'),ctx);
ctx.C=JSON.parse(fs.readFileSync({json.dumps(str(tmpd / 'class.json'))},'utf8'));
console.log(JSON.stringify(vm.runInContext('standards(C,{json.dumps(plan["subject"])},{json.dumps(code)}).filter(s=>s.items.some(i=>/Di-Jestor/.test(i.file))).map(s=>[s.code,s.items.length,s.status])',ctx)));""")
        node = subprocess.run(["node", str(tmpd / "t.js")], capture_output=True, text=True)
        tagged = json.loads(node.stdout or "[]")
        ok(bool(tagged) or not any(it.get("code") for it in sets[0]["content"]["items"]), f"odin: the post-check's questions count for their standard ({tagged or node.stderr[:200]})")
        # mark day 2 (a roadmap lesson) taught
        await pg.click("button[data-act=today] >> nth=0")
        lesson_day = next(d for d in plan["days"] if d["lessons"])
        await pg.click(f"[data-act=day][data-i='{lesson_day['n'] - 1}']")
        await pg.click("[data-act=taught]")
        await pg.wait_for_selector("text=marked taught")
        st, school, _ = call("api/school", cookie=cookie)
        c = next(x for x in school["classes"] if x["id"] == "3-112")
        ok(all(c["overrides"].get(l) == "taught" for l in lesson_day["lessons"]), "odin: a day taught marks its roadmap lessons taught")
        # Odin's AI writes a day, through Odin's server
        fake_ai.start(8097)
        call("api/ai/settings", {"provider": "custom", "url": "http://127.0.0.1:8097/v1", "model": "stand-in"}, cookie)
        await pg.reload(); await pg.wait_for_selector("text=New two-week plan")
        first = next(x for x in school["classes"] if x["id"] == "3-113")["students"][0]["name"].split()[0]
        story = tmp / "story.txt"
        story.write_text(f"Lesson 9: The pond trip\n{first} ran to the pond and counted the ducks. Turn and talk: who is telling this story?\n")
        await make_plan(pg, "Mr. Thompson", sample=False, files=[pp, story], ai="odin")
        st, school, _ = call("api/school", cookie=cookie)
        p2 = next(x for x in school["classes"] if x["id"] == "3-113")["unitPlans"][0]["plan"]
        ai_steps = sum("AI step one" in s for d in p2["days"] for b_ in d["blocks"] for pt in b_["parts"] for s in pt["steps"])
        ok(p2["writer"].startswith("Odin's AI") and ai_steps >= 30, f"odin: Odin's AI wrote every day, through Odin's server ({ai_steps} parts)")
        sent = json.dumps(json.loads(urllib.request.urlopen("http://127.0.0.1:8097/requests").read()))
        ok(f"{first} ran to the pond" in sent, "odin: content with a student's first name (a story's character) went through Odin's server")
        # Odin Student never gets plans
        sys.path.insert(0, str(Path(os.environ.get("ODIN_REPO", ROOT.parents[1] / "project-cerabus"))))
        st, me, _ = call("api/student/me", cookie=cookie)
        ok(st in (401, 403) or not me.get("unitPlans"), "odin: Odin Student's data has no plans")
        ok(not errs, f"odin: no page errors {errs[:2]}")
    finally:
        await b.close()


async def main():
    async with async_playwright() as p:
        await demo(p)
        if os.environ.get("ODIN_URL"):
            await server(p, os.environ["ODIN_URL"].rstrip("/") + "/")
    print(f"\n{len(FAILS)} failed" if FAILS else "\nall passed")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
