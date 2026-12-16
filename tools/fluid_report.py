"""Compare two paired runs from fluid_runs.py and check scene-level regressions."""
import argparse
import html
import math
import os
import struct
from pathlib import Path
from urllib.parse import quote

parser = argparse.ArgumentParser()
parser.add_argument("--reference", type=Path, default=Path("build/cuda"))
parser.add_argument("--current", type=Path, default=Path("build/matched"))
parser.add_argument("--before", type=Path)
selection = parser.add_mutually_exclusive_group()
selection.add_argument("--bunny", action="store_true", help="Only compare Bunny Bath Dam")
selection.add_argument("--cloth", action="store_true", help="Only compare the two fluid/cloth emitters")
parser.add_argument("--delayed", type=Path, nargs=2, metavar=("GL", "CUDA"),
                    help="Also compare cloth scenes at step 300 with --emit-after 120")
parser.add_argument("--output", type=Path, default=Path("build/fluids.html"))
args = parser.parse_args()
args.output.parent.mkdir(parents=True, exist_ok=True)
problems = []
cases = {40: ("Goo Gun", [10]), 41: ("Buoyancy", [70, 120, 240]),
         44: ("Surface Tension Med", [180, 299, 420]), 45: ("Surface Tension High", [180, 299, 420]),
         47: ("DamBreak 10 cm", [60, 600, 1200]),
         64: ("Fluid Cloth Coupling Water", [30, 90, 180, 360]),
         65: ("Fluid Cloth Coupling Goo", [30, 90, 180, 360]),
         66: ("Bunny Bath Dam", [45, 80, 130, 260])}
if args.bunny:
    cases = {66: cases[66]}
elif args.cloth:
    cases = {scene: cases[scene] for scene in (64, 65)}


def crest_brightness(bmp):
    """Fraction of bright pixels above the pool, excluding the floor and the UI."""
    offset, width, height, planes, bits, compression = struct.unpack_from("<I4xiiHHI", bmp, 10)
    if planes != 1 or bits not in (24, 32) or compression != 0:
        raise ValueError("Expected an uncompressed RGB screenshot")
    pixel = bits // 8
    pitch = (width * pixel + 3) & ~3
    xs = range(int(.20 * width), int(.81 * width))
    ys = range(int(.24 * abs(height)), int(.62 * abs(height)))
    bright = 0
    for y in ys:
        row = offset + (height - 1 - y if height > 0 else y) * pitch
        for x in xs:
            i = row + pixel * x
            bright += min(bmp[i:i+3]) > 200
    return bright / (len(xs) * len(ys))


def load(folder, scene, step):
    base = folder / f"{scene}-{step}"
    image = base.with_suffix(".bmp")
    lines = base.with_suffix(".log").read_text(errors="replace").splitlines()
    data = {}
    for line in lines:
        if line.startswith((f"step={step} ", "avg_cpu_ms=")):
            data.update(field.split("=", 1) for field in line.split())
        elif line.startswith("frames="):
            # This line also carries the mean Y of the entire scene, including
            # the cloth. Keep the fluid-only mean measured at the requested step.
            data["frames"] = line.split()[0].split("=")[1]
    if int(data["frames"]) != step + 1 or not all(math.isfinite(float(x)) for field in data.values()
                                                   for x in field.split(",")):
        raise ValueError(f"Invalid step or measurement in {base}")
    bmp = image.read_bytes()
    if bmp[:2] != b"BM" or len(set(bmp[128::29])) < 4:
        raise ValueError(f"Invalid screenshot in {image}")
    data["image"] = image
    if scene == 66:
        data["bright"] = crest_brightness(bmp)
    data["convex"] = [dict(item.split("=") for item in line.split()) for line in lines if line.startswith("convex=")]
    return data


def check(scene, step, a, b, delay=0):
    def expect(ok, message):
        if not ok:
            problems.append(f"{scene}-{step} {message}")
    expect(a["fluid"] == b["fluid"], "particle count")
    if scene == 40:
        # Coordinates from RandInit, consuming Z, angle and ten plane offsets.
        positions = [1.995986, .299602, .010244, .040647, 1.832906]
        rotations = [52.501675, 25.717529, 47.688412, 19.125465, 49.079483]
        expect(len(a["convex"]) == 5 and all(abs(float(row["z"])-z)<1e-5 and
               abs(float(row["angle"])-angle)<1e-4 for row, z, angle in zip(a["convex"], positions, rotations)),
               "convex transforms")
    if scene == 41:
        if step == 240:
            expect(all(abs(float(x)-float(y))<.09 for x,y in zip(a["rigidY"].split(","), b["rigidY"].split(","))),
                   "buoyant equilibrium")
        else:
            expect(0 < int(a["foam"]) < 65536, "missing or saturated diffuse particles")
    if scene in (44,45) and step > 300:
        # After gravity returns, one stray droplet can set the maximum height.
        # Check the vertical center, spread and speed of the mass instead.
        expect(abs(float(a["meanY"])-float(b["meanY"])) < .02, "post-impact center")
        expect(abs(float(a["width"])/float(b["width"])-1) < .1, "post-impact spread")
        expect(abs(float(a["rms"])/float(b["rms"])-1) < .2, "post-impact velocity")
    elif scene in (44,45):
        for field in ("width", "height"):
            expect(abs(float(a[field])-float(b[field])) < .08, field)
    if scene == 47 and step >= 600:
        expect(float(a["rms"]) < (.04 if step == 600 else .01), "residual motion")
        expect(abs(float(a["height"])-float(b["height"])) < .025, "water level")
    if scene in (64, 65):
        count = ((step-delay)//2)*47
        expect(int(a["fluid"]) == count, "emission cadence")
        expect(all(abs(float(x)-float(y)) < .012 for x,y in zip(a["rigidY"].split(","), b["rigidY"].split(","))),
               "mean cloth heights")
        expect(abs(float(a["meanY"])-float(b["meanY"])) < .05, "fluid center of mass")
        expect(abs(float(a["rms"])/float(b["rms"])-1) < .12, "flow speed")
        expect(abs(int(a["nearFloor"])-int(b["nearFloor"])) < .06*count, "fluid near the floor")
        if step == 30:
            expect(abs(float(a["height"])-float(b["height"])) < .08, "initial impact")
        # One fast droplet can dominate the overall width of a water splash.
        if scene == 65:
            expect(abs(float(a["width"])/float(b["width"])-1) < .1, "viscous stream reach")
    if scene == 66:
        reference = int(b["foam"])
        expect(.55 * reference < int(a["foam"]) < min(65536, 1.5 * reference), "spray count")
        # A normal particle count alone cannot detect a missing diffuse draw pass.
        # At step 80 the airborne spray stands out against the darker wall.
        if step == 80:
            expect(b["bright"] > 0 and a["bright"] > .25 * b["bright"], "missing visible spray")


def panel(scene, label, row):
    path = quote(Path(os.path.relpath(row["image"], args.output.parent)).as_posix())
    if scene == 40:
        caption = "五块凸体与犰狳"
    elif scene == 41:
        caption = f'球心高度 {row["rigidY"]} · 弥散粒子 {row["foam"]}'
    elif scene == 47:
        caption = f'速度均方根 {row["rms"]} · 高度 {row["height"]}'
    elif scene in (64, 65):
        caption = f'流体平均高度 {row["meanY"]} · 横向跨度 {row["width"]}'
        if "nearFloor" in row:
            caption += f' · 近地粒子 {int(row["nearFloor"]):,} / {int(row["fluid"]):,}'
    elif scene == 66:
        caption = f'弥散粒子 {int(row["foam"]):,} · 浪尖区域亮像素 {row["bright"]:.2%}'
    else:
        caption = f'宽 {row["width"]} · 高 {row["height"]} · 平均 Y {row["meanY"]}'
    timing = "" if scene == 40 else f'CPU {row["avg_cpu_ms"]} ms · 等待 {row["avg_wait_ms"]} ms'
    return f"""<figure><h3>{label}</h3><a href="{path}"><img loading="lazy" src="{path}" alt="{label}"></a>
    <figcaption>{html.escape(caption)}<br><small>{timing}</small></figcaption></figure>"""


def motion_chart():
    """Use one continuous simulation per series, even when screenshots use separate runs."""
    series = [(args.current, "OpenGL Compute", "#66e2ce"),
              (args.reference, "CUDA Release 参考", "#a0abff")]
    if args.before:
        series.insert(0, (args.before, "修订前", "#fcad6e"))
    svg = ['<h2>DamBreak 10 cm · 速度均方根随时间的变化</h2>',
           '<p>纵轴为对数刻度。将指针放到采样点可查看读数。每条线来自一次连续运行，下面各张截图来自单独运行。</p>',
           '<svg viewBox="0 0 960 338" role="img" aria-label="溃坝后水体速度衰减曲线" style="width:100%;max-width:1200px">']
    def y_pos(speed):
        return 92 - 61 * math.log10(max(0.0005, speed))
    for value in (5, 1, .1, .01, .001):
        y = y_pos(value)
        svg.append(f'<path stroke="#374754" d="M70 {y}H920"/><text x="58" y="{y+5}" text-anchor="end">{value}</text>')
    for seconds in range(0, 21, 2):
        x = 70 + 42.5 * seconds
        svg.append(f'<text x="{x}" y="322" text-anchor="middle">{seconds} s</text>')
    for index, (folder, name, color) in enumerate(series):
        log = folder / "47-1200.log"
        if not log.exists():
            log = folder / "47-600.log"
        if not log.exists():
            continue
        points, tips = [], []
        for line in log.read_text(errors="replace").splitlines():
            if not line.startswith("step="):
                continue
            values = dict(item.split("=", 1) for item in line.split())
            step, speed = int(values["step"]), float(values["rms"])
            if step == 0:
                continue
            x, y = 70 + 850 * step / 1200, y_pos(speed)
            points.append(f'{x:.2f},{y:.2f}')
            tips.append(f'<circle cx="{x}" cy="{y}" r="3" fill="{color}"><title>{name} · 第 {step} 步 · {speed:.6f}</title></circle>')
        svg.append(f'<text x="{70+230*index}" y="26" fill="{color}">━　{name}</text>')
        svg.append(f'<polyline points="{" ".join(points)}" fill="none" stroke-width="2" stroke="{color}"/>')
        svg.extend(tips)
    return "".join(svg) + "</svg>"


parts = ["""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FleX 流体场景对照</title>
<style>
body{background:#10171e;color:#e8f1f4;font:16px/1.65 system-ui,sans-serif;margin:3vw auto;width:94%;max-width:1800px}
h1{margin-bottom:.3em}p,small{color:#b0c3d2}small{font-size:.86rem}
h2{margin:2em 0 0;border-top:1px solid #3b4855;padding-top:1em}
h3{margin:.6em 0;color:#7ed7ce;font-size:1.05em}
div{display:flex;gap:1.25vw}figure{flex:1;min-width:0;margin:0}img{display:block;width:100%;border-radius:4px}
figcaption{padding:.6em 0;font-variant-numeric:tabular-nums}a{color:#91dedd}
svg{fill:#bacbd6;font-size:15px}circle:hover{stroke:white;stroke-width:3}
@media(max-width:850px){div{display:block}body{width:92%}}
</style><h1>FleX 流体场景对照</h1>
<p>同一场景按固定步长 1/60 秒推进，单击截图查看原图。参考列使用示例源码和 x64 CUDA Release 动态库。
CPU 是跳过前 10 帧后的平均提交耗时，等待为映射缓冲区的平均耗时。两项均不含显示同步。</p>"""]
if 47 in cases:
    parts.append(motion_chart())
if args.cloth:
    parts.append('<p>从第 0 步开启 Emit particles。近地粒子指高度低于 0.1 的流体粒子。横向跨度按最左和最右粒子计算，单个飞溅的水滴也会影响读数。</p>')
for scene, (title, steps) in cases.items():
    if scene == 66:
        parts.append('<p>第 80 步可观察左侧浪尖、透过水幕的飞沫和右侧池壁。亮像素占比统计画面中上部 RGB 三通道均超过 200 的像素，也包含水面高光。</p>')
    for step in steps:
        ref, current = (load(folder, scene, step) for folder in (args.reference, args.current))
        check(scene, step, current, ref)
        stage = " · 恢复重力后" if scene in (44, 45) and step > 300 else ""
        parts.append(f"<h2>{title} · 第 {step} 步{stage}</h2><div>")
        if args.before and (args.before / f"{scene}-{step}.bmp").exists():
            parts.append(panel(scene, "修订前", load(args.before, scene, step)))
        parts += [panel(scene, "OpenGL Compute", current), panel(scene, "CUDA Release 参考", ref), "</div>"]
    if scene in (64, 65) and args.delayed:
        current, ref = (load(folder, scene, 300) for folder in args.delayed)
        check(scene, 300, current, ref, delay=120)
        parts += [f"<h2>{title} · 等待 120 步后发射 180 步</h2><div>",
                  panel(scene, "OpenGL Compute", current), panel(scene, "CUDA Release 参考", ref), "</div>"]
parts.append("</html>")
args.output.write_text("\n".join(parts), encoding="utf-8")
print(args.output)
if problems:
    raise SystemExit("\n".join(problems))
print("Fluid scene checks passed.")
