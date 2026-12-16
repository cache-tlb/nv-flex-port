"""Run the original CUDA Release solver and/or compute demo with identical instrumentation."""
import argparse
import os
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser()
parser.add_argument("out",type=Path)
parser.add_argument("scenes",nargs="*",help="scene:steps (e.g. 47:600)")
parser.add_argument("--reference",action="store_true")
parser.add_argument("--foam",action="store_true")
parser.add_argument("--from-scene",type=int)
parser.add_argument("--emit-after",type=int,default=0,help="Wait this many steps before emitting in scenes 64/65")
parser.add_argument("--size",default="800x500")
parser.add_argument("--every",type=int,default=30)
args=parser.parse_args()
if args.emit_after < 0:
    parser.error("--emit-after must be nonnegative")
if args.every < 1:
    parser.error("--every must be positive")
args.out.mkdir(parents=True,exist_ok=True)
exe=Path("build/bin/Release") / ("cuda_reference.exe" if args.reference else "flex_demo.exe")
if args.reference:
    os.environ["PATH"]=str(Path("ref/FleX/bin/win64").resolve())+os.pathsep+os.environ["PATH"]
for case in args.scenes or ["40:10","41:70","41:120","41:240","44:180","45:180","44:299","45:299",
                           "44:420","45:420","47:60","47:600","47:1200",
                           "64:30","64:90","64:180","64:360","65:30","65:90","65:180","65:360",
                           "66:45","66:80","66:130","66:260"]:
    scene,step=map(int,case.split(":"))
    base=args.out/f"{scene}-{step}"
    cmd=[str(exe),"-hidden","-clean","-vsync=0",f"-windowed={args.size}",f"-metrics={args.every}",
         f"-scene={scene}",f"-frames={step+1}",f"-screenshot={base}.bmp"]
    if args.from_scene is not None:
        cmd.append(f"-from={args.from_scene}")
    if args.foam:
        cmd.append("-foam")
    if scene in (64,65):
        cmd.append(f"-emit-after={args.emit_after}" if args.emit_after else "-emit")
    if scene in [46,47,48]:
        cmd.append("-surface")
    with base.with_suffix(".log").open("w") as f:
        res=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,timeout=180)
    lines=base.with_suffix(".log").read_text(errors="replace").splitlines()
    print(case," ".join(lines[-3:-1] if res.returncode==0 else lines[-6:]),flush=True)
    res.check_returncode()
