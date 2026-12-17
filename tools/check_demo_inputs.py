"""Compare original demo call sites and paired GL/CUDA input traces."""
import argparse
from collections import Counter
import difflib
import os
from pathlib import Path
import re
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SDK = ROOT / "ref/FleX"
BUILD = ROOT / "build"
OUT = BUILD / "input-audit"
BIN = BUILD / "bin/Release"


def calls(path):
    source = path.read_text(encoding="utf8")
    source = re.sub(r"/\*.*?\*/|//[^\n]*", "", source, flags=re.S)
    pattern = r"\b(?:NvFlex(?:Set\w+|Get\w+|UpdateSolver|CreateSolver|ExtMovingFrameApply)|RenderDiffuse|RenderEllipsoids|DrawPoints|DrawCloth)\s*\([^;]*?\);"
    return [re.sub(r"\s+", "", call) for call in re.findall(pattern, source)]


def settings(path):
    # A shared override could pass a two-backend comparison. Also check the
    # assignments themselves against the SDK, including defaults and warm-up.
    text = re.sub(r"/\*.*?\*/|//[^\n]*", "", path.read_text(encoding="utf8"), flags=re.S)
    fields = (r"g_params|g_solverDesc|copy\.numIterations|g_dt|g_numSubsteps|g_maxDiffuseParticles|"
              r"g_maxNeighborsPerParticle|g_maxContactsPerParticle|g_diffuse\w*|g_fluidColor|"
              r"g_pointScale|g_blur|g_ior|g_numExtraParticles|g_numExtraMultiplier")
    pattern = rf"\b(?:{fields})\b(?:[.\w\[\]]*)\s*[-+*/]?=(?!=)[^;]+;"
    return [re.sub(r"\s+", "", item) for item in re.findall(pattern, text)]


def scene_setup(path):
    # Include the entire initialization, emitter, wind and scene rendering
    # code so an edit shared by both builds cannot hide in a helper.
    source = path.read_text(encoding="utf8")
    source = source[source.index("void Init(int scene"):source.index("void RenderDebug()")]
    source = re.sub(r"if \(demoOptions\.audit\) audit\w+\([^;]*\);", "", source)
    return [line.strip() for line in source.splitlines() if line.strip()]


def check_helpers(folder):
    # Only the skinning implementation and read-only convex logging may differ.
    original = (SDK / "demo/helpers.h").read_text(encoding="utf8")
    actual = (folder / "helpers.h").read_text(encoding="utf8")
    actual = re.sub(r'\s+if \(demoOptions\.interval \|\| demoOptions\.audit\)\s+printf\("convex=[^;]+;', "", actual)
    if folder == ROOT / "demo":
        def without_skinning(source):
            return source[:source.index("void SkinMesh()")] + source[source.index("void AddBox("):]
        original, actual = map(without_skinning, (original, actual))
        def without_skinning_draw(source):
            return source[:source.index("virtual void Draw(int pass)")] + source[source.index("DrawMesh(&m, instance.mColor);"):]
        for header in (SDK / "demo/scenes").glob("*.h"):
            local = folder / "scenes" / header.name
            before, after = (p.read_text(encoding="utf8") for p in (header, local))
            if header.name == "softbody.h":
                before, after = map(without_skinning_draw, (before, after))
            if before != after:
                raise RuntimeError(f"Unexpected change to scene setup in {local}")
    if actual != original:
        raise RuntimeError(f"Unexpected change to scene helpers in {folder}")


def check_sources():
    original = SDK / "demo/main.cpp"
    if not original.is_file():
        raise SystemExit("Input comparison requires the original FleX 1.2 SDK under ref/FleX.")
    for main in (ROOT / "demo/main.cpp", BUILD / "cuda-reference/cuda_main.cpp"):
        if not main.is_file():
            raise SystemExit(f"Missing {main}. Run python tools/build.py --reference first.")
        for extract in (calls, settings, scene_setup):
            diff = list(difflib.unified_diff(extract(original), extract(main), n=1, lineterm=""))
            if diff:
                raise RuntimeError(f"Changed SDK {extract.__name__} in {main}\n" + "\n".join(diff))
        scenes = (main.parent / "scenes.h").read_text(encoding="utf8")
        expected = (SDK / "demo/scenes.h").read_text(encoding="utf8")
        if main.name == "cuda_main.cpp":
            expected = expected.replace('"scenes/', '"demo/scenes/')
        if scenes != expected:
            raise RuntimeError(f"Unexpected scene substitution in {main.parent}")
        check_helpers(main.parent)
    return len(calls(original)), len(settings(original))


def trace_path(out, scene, options, name):
    suffix = "".join(options).replace("=", "-")
    return out / f"{scene}{suffix}-{name}.log"


def run(out, scene, options, frames, reference):
    env = os.environ.copy()
    if reference:
        env["PATH"] = str(SDK / "bin/win64") + os.pathsep + env["PATH"]
    name = "cuda_reference" if reference else "flex_demo"
    args = [str(BIN / (name + ".exe")), "-audit", "-hidden", "-clean", "-vsync=0",
            "-windowed=800x500", f"-scene={scene}", f"-frames={frames}", *options]
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, timeout=180)
    trace_path(out, scene, options, name).write_bytes(result.stdout)
    result.check_returncode()


def read_trace(path, scene, frames):
    lines = path.read_bytes().decode(errors="replace").splitlines()
    trace = [line for line in lines if line.startswith(("audit ", "convex="))]
    prefix = f"Scene {scene}  "
    name = next((line[len(prefix):] for line in lines if line.startswith(prefix)), None)
    if not name:
        raise RuntimeError(f"Unexpected scene in {path}")
    if not any(line.startswith(f"frames={frames} ") for line in lines):
        raise RuntimeError(f"Incomplete simulation {name} {scene}")
    counts = Counter(line.split()[1] for line in trace if line.startswith("audit "))
    for key in ("solver", "positions", "velocities", "phases", "active"):
        if counts[key] != 1:
            raise RuntimeError(f"Expected one initial {key} record in {path}")
    for key in ("emit", "color", "radius", "blur", "ior", "diffuseScale", "diffuse"):
        if counts[key] != frames:
            raise RuntimeError(f"Expected {frames} records of {key} in {path}")
    # Warm-up adds a SetParams and extra updates before the first frame.
    if (counts["params"] < frames + 1 or counts["dt"] < frames or
            counts["dt"] != counts["substeps"] or counts["dt"] != counts["profile"]):
        raise RuntimeError(f"Incomplete solver trace in {path}")
    return name, trace


def settings_row(label, trace):
    # This table is for display only. The pass/fail comparison uses all raw
    # records, including each warm-up and every subsequent SetParams call.
    first = {}
    for line in trace:
        if line.startswith("audit "):
            _, key, value = line.split()
            first.setdefault(key, value)

    def floats(key, count=1):
        return ", ".join(f"{x:.6g}" for x in struct.unpack(f"<{count}f", bytes.fromhex(first[key])))

    # NvFlexParams in the supplied 1.2 header begins with numIterations and
    # 36 floats through diffuseDrag. Array members include gravity and wind.
    params = struct.unpack_from("<i36f", bytes.fromhex(first["params"]))
    speed = floats("speed") if "speed" in first else "—"
    return (f"| {label} | {params[25]:.6g} | {params[24]:.6g} | {params[23]:.6g} | {speed} | "
            f"{params[34]:.6g} | {floats('diffuseScale')} | {floats('color', 4)} | {floats('blur')} | {floats('ior')} |")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames", type=int, default=12)
    parser.add_argument("--all", action="store_true", help="Check all 67 SDK scenes with default controls")
    parser.add_argument("scenes", nargs="*", type=int)
    args = parser.parse_args()
    if args.frames < 1:
        parser.error("--frames must be positive")
    out = OUT
    if args.all:
        if args.scenes:
            parser.error("choose either --all or specific scene IDs")
        args.scenes = list(range(67))
        out = OUT / "all"
    elif args.scenes:
        out = OUT / "custom"
    out.mkdir(parents=True, exist_ok=True)
    checks = check_sources()
    cases = [(i, ()) for i in args.scenes] if args.scenes else [
        (20, ()), (21, ()), (40, ()), (40, ("-emit",)), (41, ()), (44, ()), (45, ()),
        (47, ()), (47, ("-surface",)), (47, ("-surface", "-foam")), (53, ()),
        (64, ("-emit",)), (65, ("-emit",)), (64, ("-emit-after=5",)),
        (65, ("-emit-after=5",)), (66, ())]
    for scene, options in cases:
        for reference in (False, True):
            run(out, scene, options, args.frames, reference)
        print(scene, *options, "recorded", flush=True)
    compare(out, cases, args.frames, checks)


def compare(out, cases, frames, checks):
    count, assignments = checks
    report = ["# Demo 调用参数核对", "",
              f"已对照 SDK 原始 main.cpp 核对 {count} 处 API 调用和 {assignments} 处参数赋值。每组运行 {frames} 帧。",
              "参考端由原场景源码和 x64 CUDA Release 库构建。对比求解器描述、参数、步长、发射器与绘制设置的原始字节，并核对初始粒子及约束数组的哈希。动态模拟输出另行比较。",
              "", "| 场景与选项 | 弥散容量 | 参数提交次数 | 核对记录 | 结果 | 原始记录 |",
              "| --- | ---: | ---: | ---: | --- | --- |"]
    settings_table = ["", "## 首次提交的部分参数", "",
                      "下表列出 OpenGL 端首次记录的值。发射速度取第一个已启用的发射器，开关状态由场景和命令行选项决定。弥散容量为零时，阈值和绘制比例不产生水花。浮点数保留六位有效数字，核对使用原始字节。", "",
                      "| 场景与选项 | 黏度 | 表面张力 | 内聚力 | 发射速度 | 弥散阈值 | 弥散比例 | 水体 RGBA | 模糊 | 折射率 |",
                      "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |"]
    failures = []
    surface = None
    for scene, options in cases:
        paths = [trace_path(out, scene, options, name) for name in ("flex_demo", "cuda_reference")]
        (name, gl), (cuda_name, cuda) = (read_trace(p, scene, frames) for p in paths)
        label = " ".join([str(scene), name, *options])
        settings_table.append(settings_row(label, gl))
        if name != cuda_name:
            raise RuntimeError(f"Scene mismatch in {paths}")
        desc = next(line.split()[2] for line in gl if line.startswith("audit solver "))
        capacity = struct.unpack("<5i", bytes.fromhex(desc))[2]
        sets = sum(line.startswith("audit params ") for line in gl)
        if scene == 47 and options == ("-surface",):
            surface = gl
        passed = gl == cuda
        if not passed:
            diff = list(difflib.unified_diff(cuda, gl, n=0, lineterm=""))
            failures.append(label + "\n" + "\n".join(diff[:12]))
        if scene == 47 and "-foam" in options and (capacity or gl != surface):
            failures.append("DamBreak has no diffuse buffer. -foam must leave its inputs unchanged.")
            passed = False
        status = "一致" if passed else "有差异"
        links = f"[GL]({paths[0].name}) · [CUDA]({paths[1].name})"
        report.append(f"| {label} | {capacity} | {sets} | {len(gl)} | {status} | {links} |")
        print(label, len(gl), "OK" if passed else "FAILED", flush=True)
    (out / "report.md").write_text("\n".join(report + settings_table) + "\n", encoding="utf8")
    if failures:
        raise SystemExit("\n".join(failures))


if __name__ == "__main__":
    main()
