#!/usr/bin/env python3
"""Build Di-Jestor. Run from anywhere (needs Python 3.9+):

    python3 build.py                                   the standalone demo: ../di-jestor/ (GitHub Pages, next to Odin's demo)
    python3 build.py --server /path/to/project-cerabus  also the copy Odin's server serves: <odin>/public/di-jestor/

Both come from the same source and the same copy of Odin's engine (odin/, from tools/sync_odin.py), so when Odin is
updated, run sync_odin.py and this, and both versions move up together. The demo has Odin's invented school built in;
the server copy has no demo data and reads the school from Odin.
"""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
SOURCE = json.loads((ROOT / "odin/SOURCE.json").read_text(encoding="utf-8"))
ENGINE = ["engine.js", "sheets_math.js", "sheets_reading.js", "sheets_passages.js", "sheets.js", "pdf.js", "sheets_pdf.js", "ai.js"]
OURS = ["content.js", "roadmap.js", "planner.js", "samples.js", "app.js"]
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
read = lambda p: p.read_text(encoding="utf-8")


def page(demo):
    info = {"version": VERSION, "odin": {"odinVersion": SOURCE["odinVersion"], "odinCommit": SOURCE.get("odinCommit", "")}}
    head = read(SRC / "head.html").replace("/*CSS*/", read(SRC / "dijestor.css"))
    if not demo:   # Odin's server: no install-as-an-app parts (Odin itself is the installed app)
        head = head.split("<!--app-->")[0] + head.split("<!--/app-->")[1]
    engine = "\n".join(read(ROOT / "odin" / f) for f in ENGINE)
    ours = "\n".join(read(SRC / f) for f in OURS)
    data = read(ROOT / "odin/demo/school.json") if demo else "null"
    return (head + f"<script>\nconst DJ = {json.dumps(info)};\nconst DEMO = {data};\n{engine}\n</script>\n<script>\n{ours}\n</script>\n</body>\n</html>\n")


def write(dest, demo):
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    (dest / "index.html").write_text(page(demo), encoding="utf-8")
    shutil.copytree(ROOT / "odin/fonts", dest / "fonts")
    shutil.copytree(ROOT / "vendor/pdfjs", dest / "vendor/pdfjs")
    if demo:
        shutil.copytree(ROOT / "icons", dest / "icons")
        manifest = {"name": "Di-Jestor demo · curriculum to lesson plans", "short_name": "Di-Jestor",
                    "description": "Turns a roadmap, slide shows and textbook pages into a two-week plan built for the class's needs in Odin. A demo with invented students.",
                    "id": "./", "start_url": "./", "scope": "./", "display": "standalone", "background_color": "#F2F4F8", "theme_color": "#2F55A4",
                    "icons": [{"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png"},
                              {"src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}
        (dest / "manifest.webmanifest").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
        # Network first, so an installed copy always opens the newest version when online, and the last one offline.
        (dest / "sw.js").write_text(f"""// Di-Jestor {VERSION} (Odin engine {SOURCE['odinVersion']}): the newest version when online, the last one offline.
const CACHE = "dijestor-{VERSION}-{SOURCE['odinVersion']}";
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {{
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {{ const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }}).catch(() => caches.match(e.request)));
}});
""", encoding="utf-8")
    print(f"Di-Jestor {VERSION} (Odin engine {SOURCE['odinVersion']}) -> {dest}")


if __name__ == "__main__":
    write(ROOT.parent / "di-jestor", demo=True)
    if "--server" in sys.argv:
        odin = Path(sys.argv[sys.argv.index("--server") + 1]).resolve()
        if not (odin / "server.py").is_file():
            sys.exit(f"{odin} doesn't look like Odin's repository (no server.py)")
        write(odin / "public/di-jestor", demo=False)
