# Di-Jestor changes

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
