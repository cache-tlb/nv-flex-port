"""Exercise every registered scene in a separate hidden GL context."""
import argparse
import re
from pathlib import Path
import subprocess
import sys

parser = argparse.ArgumentParser()
parser.add_argument("--frames", type=int, default=6)
parser.add_argument("--exe", type=Path, default=Path("build/bin/Release/flex_demo.exe"))
parser.add_argument("--screenshots",type=Path)
parser.add_argument("scenes", type=int, nargs="*")
args = parser.parse_args()
cmd = [str(args.exe.resolve()), "-hidden", "-windowed=800x500", "-vsync=0", "-clean"]
names = subprocess.check_output(cmd + ["-list"],text=True,errors="replace")
scene_names = {int(k):v for k,v in re.findall(r"^(\d+)  (.*)$",names,re.M)}
if not scene_names:
    sys.exit("No scenes registered")
failed = []
captures = []
if args.screenshots:
    args.screenshots.mkdir(exist_ok=True, parents=True)
for i in args.scenes or scene_names:
    options = [f"-scene={i}", f"-frames={args.frames}"]
    if i in (35,39,40,62,64,65):
        options.append("-emit")
    if args.screenshots:
        options.append(f"-screenshot={args.screenshots / (str(i)+'.bmp')}")
    try:
        proc = subprocess.run(cmd + options, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              timeout=120, text=True, errors="replace")
        result = proc.stdout.strip().splitlines()
        summary = next((re.match(r"frames=(\d+) active=(\d+) ", line) for line in result if line.startswith("frames=")), None)
        ok = proc.returncode == 0 and summary is not None and int(summary[1]) == args.frames
        if ok and args.screenshots:
            captures.append((i, scene_names[i], args.frames, int(summary[2])))
        print(i, scene_names[i], result[-1:] if ok else (hex(proc.returncode), result[-8:]),flush=True)
    except subprocess.TimeoutExpired:
        ok = False
        print(i, scene_names[i], "TIMEOUT",flush=True)
    if not ok:
        failed.append(i)
if args.screenshots and captures:
    from gallery import write_index
    write_index(args.screenshots, captures)
print("Failed scenes", failed)
sys.exit(bool(failed))
