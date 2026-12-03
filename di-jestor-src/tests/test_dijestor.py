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

        # a linked model (stand-in AI) writes the days and a check
        fake_ai.start(8098)
        await pg.click("[data-act=home]"); await pg.click("[data-act=ai]")
        await pg.select_option("#ai-p", "custom"); await pg.fill("#ai-u", "http://127.0.0.1:8098/v1"); await pg.fill("#ai-m", "stand-in")
        await pg.click("[data-act=aitest]")
        await pg.wait_for_selector("text=it works")
        await pg.click("[data-act=link]")
        await pg.click("[data-act=home]")
        await make_plan(pg, "Mr. Thompson", ai="linked:0")
        plan2 = await pg.evaluate("JSON.parse(localStorage.getItem('dijestor:demoPlans')).find(p => p.classId === '3-113')")
        steps = [s for d in plan2["days"] for b_ in d["blocks"] for pt in b_["parts"] for s in pt["steps"]]
        ok(sum("AI step one" in s for s in steps) >= 30 and plan2["writer"].startswith("Another service"), "ai: the linked model wrote every day's steps")
        await pg.click("[data-act=ckai][data-r=post][data-c='2']")
        await pg.wait_for_selector("text=New questions written")
        demo_school = json.loads((ROOT / "odin/demo/school.json").read_text())
        names = [w for c in demo_school["classes"] for s in c["students"] for w in [s["code"]] + [x for x in re.split(r"[\s,.]+", s["name"]) if len(x) >= 3]]
        sent = json.dumps(json.loads(urllib.request.urlopen("http://127.0.0.1:8098/requests").read()))
        ok(not any(re.search(rf"\b{re.escape(n)}\b", sent) for n in names), "ai: no student's name or code was sent to the AI")
        ok("Base the questions on this curriculum content" in sent, "ai: the checks are written from the content taught")
        ok(not errs, f"demo: no page errors {errs[:2]}")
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
        await make_plan(pg, "Mr. Thompson", sample=False, files=[pp], ai="odin")
        st, school, _ = call("api/school", cookie=cookie)
        p2 = next(x for x in school["classes"] if x["id"] == "3-113")["unitPlans"][0]["plan"]
        ok(p2["writer"].startswith("Odin's AI") and any("AI step one" in s for d in p2["days"] for b_ in d["blocks"] for pt in b_["parts"] for s in pt["steps"]), "odin: Odin's AI wrote the days, through Odin's server")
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
