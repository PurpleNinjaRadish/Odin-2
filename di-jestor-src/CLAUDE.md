# Di-Jestor: notes for working on this folder

Di-Jestor turns a teacher's roadmap, slide shows and textbook pages into a two-week plan in 30-minute blocks, built on the
class's needs in Odin (github.com/PurpleNinjaRadish/project-cerabus). It lives here, in the Odin-2 repository, for now:
source in `di-jestor-src/`, the built demo in `di-jestor/` (GitHub Pages).

## Di-Jestor and Odin change together
- `odin/` is a copy of Odin's files (`page-src/src/engine.js`, `sheets*.js`, `pdf.js`, `sheets_pdf.js`, `ai.js`,
  `page-src/demo/school.json`, `public/fonts`). Never edit it here: change Odin, then `python3 tools/sync_odin.py <odin>`,
  `python3 build.py --server <odin>` (writes `../di-jestor/` and Odin's `public/di-jestor/`), test, and commit both repositories.
- Di-Jestor uses Odin's `/api/health`, `/api/school` (classes, `unitPlans`, `sets`), `/api/unitplans`, `/api/unitplans/delete`,
  `/api/sets` (with `planId`, `role`, `cycle`, `skill`, `standards`, and per question `code` and `fig`), `/api/lesson` and
  `/api/ai/chat`. Any Odin change to those, to the engine's needs or weekly focus, or to sheet making needs Di-Jestor updated.

## Standing rules (from the project owner)
- Student data is never uploaded online. Real data only on the offline Project Cerberus server, after written school or
  district approval. Never commit real data. Demos use invented students only.
- Nothing about students is kept on devices when connected. The AI is never told a student's name or code.
- Content matching never uses names or codes.
- Tiers 1/2/3 (green/yellow/red) are separate from grade level. Say "skill tiers", "lowest tier",
  "primary need (focus of interventions)", "secondary need (secondary focus)". Never say "ladder" or "rung" in visible text.
- Research cited must be from the last 5 years; no dyslexia studies.
- Commits: author "Claude <noreply@anthropic.com>"; never put the owner's email anywhere.

## Checks
`python3 tests/test_dijestor.py` (add `ODIN_URL=...` with a running Odin 0.11+ on a fresh demo database, password test-pass,
whose `public/di-jestor/` was built by `build.py --server`).
