# Di-Jestor

**Curriculum to lesson plans, built for what the class needs.** Di-Jestor takes a teacher's roadmap, slide shows and textbook
pages, reads what the students need from [Odin](https://github.com/PurpleNinjaRadish/project-cerabus) (Project Cerberus),
and lays out two weeks of teaching in 30-minute blocks: activating prior knowledge, a pre-check, lessons from the
teacher's own content with skill time for remediation, a practice sheet, and a post-check after 2 or 3 lessons.

**Try the demo** (invented students only): <https://purpleninjaradish.github.io/Odin-2/di-jestor/>. At school, Odin's
server serves the same app at `/di-jestor/`, behind Odin's sign-in.

Version 0.2.0-alpha, with Odin 0.11.0's engine (see `odin/SOURCE.json`).

## How a plan is made

1. **What class is this for?** Pick the class, the subject (reading or math) and the first day.
2. **Teaching time.** The days you teach, your daily schedule (subject, start, end), the minutes each subject must get,
   how much of the subject's time goes to the skill that needs remediation each day, and whether the post-check comes
   after 2 or 3 lessons. Days with no school are skipped.
3. **Content.** The roadmap, slide shows, teacher's edition and textbook pages: PDFs, PowerPoint (.pptx), Word (.docx),
   text, or a roadmap as CSV (date, title, standards). Files are read on the device and never uploaded.
   **An instructional roadmap is read day by day** (0.2): the text read on each day, its prereading, read and reread
   steps, each skill with its standard, teacher's edition pages, workbook pages and slides, the desired outcomes and the
   assessment, and each week's phonics, grammar, spelling and writing. The plan takes the roadmap's dates and follows
   it day by day, and each day shows the slides and teacher's edition pages the roadmap names, found in your files.
4. **Needs.** From Odin's weekly focus: each student's primary need (focus of interventions), grouped by skill, with the
   format Odin recommends (whole class, small group, one-on-one). Pick the groups for skill time and the skill the checks
   measure. **Best fits** shows which pages, slides and activities in your content best reach each skill, and why.
5. **Make.** Built in (no AI), or a linked model rewrites each day's steps from your content.

Then:

- **The plan:** ten days, each in 30-minute blocks on your schedule's clock. Each cycle of five days has a pre-check day
  (prior knowledge, pre-check, first lesson), lessons, a practice sheet, the post-check, and a reteach-and-enrich day.
  Every day ends with skill time: each group's activity for its primary need, tied to that day's content, plus
  enrichment for students at grade level.
- **Today:** the day to follow, block by block: what to say, the steps, the materials, the groups with their students,
  and the piece of content to show. **Mark this day taught** marks the roadmap's lessons taught in Odin.
- **Checks:** pre-check, practice and post-check for each cycle. Built in, they are Odin's own questions for the skill
  (passages for reading comprehension); with AI, they are written from the content taught that cycle, and the teacher
  reads every question first. The post-check opens after 2 or 3 lessons are marked taught (or **Open it now**).
  Connected to Odin, each check is made as an Odin set: print it, scan it with [DI-ana](https://github.com/PurpleNinjaRadish/DI-ana)
  or Odin's Scan sheets, and Odin scores it. Pre- and post-check scores count in each student's weekly focus, and the
  post-check's questions count for the standards they are tagged with.

## AI

Di-Jestor works without AI. **AI** at the top links models: on a school computer (Ollama, LM Studio: free and private,
the plan for the real system), free tiers (Gemini, Groq, OpenRouter), paid (Claude, OpenAI) or any service with an
OpenAI-style API. Several can be linked; pick one per plan. A key is kept only while the page is open. Connected to Odin,
Di-Jestor uses the AI chosen in Odin's AI settings, and Odin's server holds the key and makes the call.

**The AI is told only** the grade, the subject, the skills and standards, the curriculum content the plan uses, and how
many students need each skill. Each request has two parts. Di-Jestor's own words are checked against every student's name
and code. The teacher's content is checked only for students' codes and full names, because stories have characters who
can share a student's first name. Odin's server checks both again.

## The student-data check

Every file and every paste is checked before it is added: Di-Jestor takes curriculum, never student data.

- **Not added:** a student's code or full name (first and last together, or "Last, First"); student record columns
  (student ID, date of birth, guardian, ELL or ESE status...) with score words or lines of names and numbers; test score
  columns (scale score, percentile, placement, i-Ready, FAST, Performance Matters...) with five or more lines of names
  and numbers.
- **Held for the teacher:** content that might be student data, such as a list of names with numbers. Odin shows why and
  the teacher chooses **Don't add it** or **It's curriculum: add it**; the plan can't go on until they choose.
- **Passes:** stories, slides, textbook pages, math problems and number tables, roadmaps (lines starting with dates).

Odin's server refuses content with a student's code or full name, or with student ID or birth-date columns and lines of
names and scores, before anything reaches the AI.

## Standalone and connected, from one build

```
python3 tools/sync_odin.py /path/to/project-cerabus     # copy Odin's engine, question makers, PDF writer, AI list and fonts
python3 build.py --server /path/to/project-cerabus      # ../di-jestor/ (the demo) and <odin>/public/di-jestor/ (Odin's copy)
python3 tests/test_dijestor.py                          # add ODIN_URL=http://127.0.0.1:8090/ for a running Odin 0.11+
```

Whenever Odin changes, run all three: the demo and the copy Odin serves move up together. The installed demo checks for
the newest version each time it opens online.

| Path | What it is |
| --- | --- |
| `src/content.js` | Reading PDFs (pdf.js), PowerPoint and Word files (their zip, unpacked by the browser), text and roadmap CSVs into pieces; matching pieces and their activities to skills and standards |
| `src/roadmap.js` | Reading an instructional roadmap into what is taught each day (texts, steps, skills, standards, pages, slides, outcomes, weeks) |
| `src/planner.js` | Needs from Odin's engine, the ten days, 30-minute blocks, skill time, checks, the AI prompts and reading the AI's days |
| `src/app.js`, `src/dijestor.css`, `src/head.html` | The page: the five steps, the plan, Today, Checks, AI models |
| `src/samples.js` | The demo's sample units (written for the demo) |
| `odin/` | A copy of Odin's files (never edited here; `tools/sync_odin.py`) |
| `vendor/pdfjs/` | pdf.js 3.11.174 (Apache 2.0), loaded only when a PDF is added |
| `tests/` | Browser checks (Playwright) and a stand-in AI |

## Rules

Student data never goes online: real data only on the school's Project Cerberus server, with written school approval.
Connected, nothing about students is kept on the device. Content matching never uses names or codes.
