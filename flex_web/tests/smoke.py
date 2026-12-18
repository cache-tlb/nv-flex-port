"""Optional integration test. Requires Python Playwright, Chrome and a WebGPU adapter."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import re
import subprocess
import threading

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


web = Path(__file__).resolve().parents[1]
root = web.parent
manifest = json.loads((web / "dist/scenes/index.json").read_text(encoding="utf-8"))
if any((web / "dist/scenes").glob("*.bin")):
    raise AssertionError("Unexpected exported scene data in dist/scenes")
parser = ArgumentParser()
parser.add_argument("scenes", nargs="*", type=int, default=[])
parser.add_argument("--frames", type=int, default=12)
parser.add_argument("--compare", action="store_true", help="Also run the local C++ OpenGL executable")
parser.add_argument("--capture", type=Path)
args = parser.parse_args()
if args.frames < 1:
    parser.error("Use a positive frame count.")
if args.capture:
    args.capture.mkdir(parents=True, exist_ok=True)


def desktop(i, emit, initial):
    exe = root / "build/bin/Release/flex_demo.exe"
    output = subprocess.check_output([exe, "-audit", "-hidden", "-clean", "-vsync=0", "-windowed=800x500",
                                      f"-scene={i}", f"-frames={args.frames}", *(["-emit"] if emit else [])],
                                     cwd=exe.parent, text=True, errors="replace", timeout=240)
    result = re.search(r"frames=\d+ active=(\d+) meanY=([-.0-9]+)", output)
    if not result:
        raise RuntimeError(output[-500:])
    # Initial params precede warmup. The last step has the regular dt and substeps.
    trace = {}
    for key, value in re.findall(r"^audit (\w+) ([\da-f-]+)", output, re.MULTILINE):
        if key in ("dt", "substeps") or key not in trace:
            trace[key] = value
    trace["springs"] = int(trace["springLengths"].split("-")[0])
    for key, value in initial.items():
        if trace.get(key) != value:
            raise AssertionError(f"Scene {i} initial {key} mismatch. C++ {trace.get(key)}, JS {value}")
    return int(result[1]), float(result[2])


def run(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.on("request", lambda r: errors.append(r.url) if not r.url.startswith(url) else None)
    audit = (web / "tests/audit.js").read_text(encoding="utf-8")
    ids = args.scenes or list(range(len(manifest)))
    page.goto(url + "?pause=1&scene=" + str(ids[0]))
    if args.capture:
        page.add_style_tag(content="#stats, #tips { display: none }")
    page.set_default_timeout(180000)
    deltas = []
    for index, i in enumerate(ids):
        if index:
            page.evaluate("i => app.select(i)", i)
        page.wait_for_function("i => (window.app?.ready && app.solver.id===i) || document.querySelector('.spinner').hidden", arg=i)
        if errors or not page.evaluate("app.ready"):
            if not errors:
                errors.append(page.locator("#message").text_content())
            raise RuntimeError(errors)
        initial = page.evaluate(audit) if args.compare else None
        emit = i in (35, 39, 40, 62, 64, 65)
        if emit:
            page.check("#emit")
        page.evaluate("n => {for(let k=0;k<n;k++) app.step()}", args.frames)
        page.wait_for_function("n => app.solver.frame===n || document.querySelector('.spinner').hidden", arg=args.frames)
        result = page.evaluate("""async () => {
            const s=app.solver;
            if(!s.n) throw Error('No active particles');
            const x=await s.read('x',s.n*16);
            const v=await s.read('vel',s.n*12);
            if(!x.every(Number.isFinite) || !v.every(Number.isFinite)) throw Error('Non-finite state');
            let y=0;
            for(let i=1;i<x.length;i+=4) y+=x[i];
            const foam=new Int32Array((await s.read('foamCount'+s.ping)).buffer)[0];
            return {count:s.n,meanY:y/s.n,foam};
        }""")
        if args.capture:
            page.locator("canvas").screenshot(path=args.capture / f"{i}-{args.frames}.png")
        if args.compare:
            count, height = desktop(i, emit, initial)
            if count != result["count"]:
                raise AssertionError((i, count, result))
            result["deltaY"] = result["meanY"] - height
            deltas.append(abs(result["deltaY"]))
        print(i, manifest[i]["name"], json.dumps(result), flush=True)
        if errors:
            raise RuntimeError(errors)
    print(f"Passed {len(ids)} scenes at frame {args.frames}")
    if deltas:
        print("Initial solver settings, phases and constraint checks passed")
        print("Largest absolute mean height difference", max(deltas))


with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(web))) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome", headless=True)
            run(browser.new_page(viewport={"width": 800, "height": 620}),
                f"http://127.0.0.1:{server.server_port}/dist/")
            browser.close()
    finally:
        server.shutdown()
