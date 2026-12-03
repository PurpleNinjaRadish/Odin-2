# Di-Jestor changes

## 0.2.0-alpha · December 2026

- **Reads the roadmap itself, not only its headings.** A district instructional roadmap (PDF, Word or text) is read
  into what is taught each day: the text (shared read, anchor text, paired selection) and its days, the steps
  (prereading, read, reread), each reread skill with its standard, teacher's edition pages, workbook (RWC) pages and
  slides, comparative reading, the desired outcomes and the assessment; the standards with their key skills; and each
  week's phonics, grammar, spelling and writing. Lines a PDF splits or spaces oddly are put back together.
- **The plan follows it day by day:** plan day 1 is the roadmap's day 1, on its dates (the plan moves to the roadmap's
  first day, and covers all of its instructional days, up to 15). Each day teaches that day's items with the roadmap's
  own steps, opens with the essential question, ends with the workbook page or the desired outcome, and gives the
  roadmap's assessment on its day.
- **The content it names is found in your files:** the slides it lists, from the slide show named like the text, and
  teacher's edition pages by their page labels (T16, T17...).
- Skill time uses the roadmap too: this week's phonics and spelling for foundational skills, the day's text and skill
  for vocabulary and comprehension. Warm-ups recall the previous roadmap day.
- Checks: each cycle measures the skill tier most of its taught standards belong to, and is tagged only with standards
  that cycle teaches. Cycles are half the plan's days each.
- Wizard: step 3 shows what was read from the roadmap, day by day, with its weeks.
- Tests: a roadmap PDF in a district's layout with a teacher's edition and a slide show.

## 0.1.0-alpha · December 2026

The first version. Needs Odin 0.11.0 or newer when connected.

- Five steps to a two-week plan: the class, teaching time (days, the daily schedule, minutes per subject, skill time,
  post-check after 2 or 3 lessons, days off), content (PDF, PowerPoint, Word, text, roadmap CSV, read on the device),
  the class's needs from Odin's engine with best fits in the content, and making the plan (built in or with AI).
- The plan: ten days in 30-minute blocks on the schedule's clock; two cycles of pre-check, lessons, practice, post-check
  and reteach; skill time every day for each chosen primary-need group, tied to the day's content, and enrichment.
- Today: the day block by block, with what to say, steps, materials, groups and the content to show; days marked taught
  mark the roadmap's lessons taught in Odin and open the post-check.
- Checks: built in from Odin's question makers, or written by AI from the content taught; printed as Odin sheets; made as
  Odin sets with the plan, role, cycle, skill and standards, so DI-ana scans them and Odin scores them.
- AI models: link several (local, free, paid or OpenAI-style), or use Odin's AI through Odin's server. Never told
  anything about a student. The teacher's content goes to the AI apart from Di-Jestor's own words: it is checked for
  students' codes and full names, not first names (stories have characters).
- The student-data check: each file and paste is checked before it's added. Student IDs, birth dates, test score columns,
  lines of names and scores, or a student's code or full name keep it out; content that might be student data waits
  for the teacher to choose.
- Standalone demo on GitHub Pages and the copy Odin serves at `/di-jestor/`, built from the same source and the same copy
  of Odin's engine (`tools/sync_odin.py`, `build.py --server`).
- Tests: the demo (sample unit and files of every kind, blocks and roles, PDF sheets, days taught, a linked stand-in AI,
  nothing about students sent, score reports and rosters kept out, a story with a student's first name sent) and connected to Odin (plan saved, sets scored into the weekly focus and standards,
  lessons marked taught, Odin's AI, nothing for Odin Student).
