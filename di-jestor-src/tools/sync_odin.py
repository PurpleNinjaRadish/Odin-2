#!/usr/bin/env python3
"""Copy the parts of Odin that Di-Jestor shares into odin/, so Di-Jestor reads needs, makes checks and prints sheets
exactly the way Odin does.

    python3 tools/sync_odin.py /path/to/project-cerabus

Odin (github.com/PurpleNinjaRadish/project-cerabus) is the only place these files are edited. Run this after every Odin
change, then rebuild Di-Jestor (python3 build.py) and run its tests (python3 tests/test_dijestor.py). The standalone
demo on GitHub Pages and the copy Odin's server serves both come from this one build, so both move up with Odin.
odin/SOURCE.json records which Odin version and commit the copy came from. No student data is copied: the demo school
is Odin's invented one.
"""
import hashlib
import json
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
DEST = HERE / "odin"
# Needs and skill tiers (engine.js), Odin's question makers (sheets_*.js, sheets.js), its PDF writer (pdf.js,
# sheets_pdf.js) and the AI list and prompts (ai.js). Kept in this order: later files use earlier ones.
ENGINE = ["engine.js", "sheets_math.js", "sheets_reading.js", "sheets_passages.js", "sheets.js", "pdf.js", "sheets_pdf.js", "ai.js"]
OTHER = {"demo/school.json": "page-src/demo/school.json"}
FONTS = "public/fonts"


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    odin = Path(sys.argv[1]).resolve()
    src = odin / "page-src/src"
    if not (src / "engine.js").is_file():
        sys.exit(f"{odin} doesn't look like Odin's repository (no page-src/src/engine.js)")
    files = {}
    for f in ENGINE:
        shutil.copyfile(src / f, DEST / f)
        files[f] = "page-src/src/" + f
    for dest, rel in OTHER.items():
        (DEST / dest).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(odin / rel, DEST / dest)
        files[dest] = rel
    fonts = DEST / "fonts"
    if fonts.exists():
        shutil.rmtree(fonts)
    fonts.mkdir()
    for f in sorted((odin / FONTS).iterdir()):
        if f.suffix in (".woff2", ".css", ".txt"):
            shutil.copyfile(f, fonts / f.name)
            files["fonts/" + f.name] = FONTS + "/" + f.name
    version = (src / "engine.js").read_text(encoding="utf-8").split('const ODIN_VERSION = "', 1)[1].split('"', 1)[0]
    try:
        commit = subprocess.run(["git", "-C", str(odin), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
        dirty = bool(subprocess.run(["git", "-C", str(odin), "status", "--porcelain", "page-src/src", "page-src/demo", FONTS],
                                    capture_output=True, text=True).stdout.strip())
    except Exception:
        commit, dirty = "", True
    source = {
        "odinVersion": version,
        "odinCommit": commit + (" (with changes not yet committed)" if dirty and commit else ""),
        "copied": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "files": {k: {"from": v, "sha256": hashlib.sha256((DEST / k).read_bytes()).hexdigest()} for k, v in sorted(files.items())},
    }
    (DEST / "SOURCE.json").write_text(json.dumps(source, indent=1) + "\n", encoding="utf-8")
    print(f"Copied Odin {version} ({commit[:10] or 'no git'}): {len(files)} files into odin/")


if __name__ == "__main__":
    main()
