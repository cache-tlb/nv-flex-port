"""Build the x64 demo (default), standalone static site (--web), or both (--all)."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import os
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
os.chdir(root)
if "--web" in sys.argv or "--all" in sys.argv:
    import runpy
    runpy.run_path(str(root / "flex_web/build.py"), run_name="__main__")
    if "--all" not in sys.argv:
        sys.exit(0)
build = root / "build"
reference = "--reference" in sys.argv
source = root
obj = build / "obj"
if reference:
    source = root / "ref/FleX"
    if not (source / "lib/win64/NvFlexReleaseCUDA_x64.lib").is_file():
        sys.exit("CUDA comparison requires the original FleX 1.2 SDK under ref/FleX.")
    gen = build / "cuda-reference"
    obj = gen / "obj"
dest = build / "bin/Release"
for d in (obj, dest):
    d.mkdir(parents=True, exist_ok=True)
sdl = root / "external/SDL2-2.0.4"
vswhere = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio/Installer/vswhere.exe"
vs = Path(subprocess.check_output([vswhere, "-latest", "-products", "*", "-requires",
          "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"], text=True).strip())
vc = sorted((vs / "VC/Tools/MSVC").glob("14.*"))[-1]
bin_dir = vc / "bin/Hostx64/x64"
kits = Path(os.environ["ProgramFiles(x86)"]) / "Windows Kits/10"
sdk = sorted((kits / "Include").glob("10.*"))[-1].name
includes = [vc/"include", *[kits/"Include"/sdk/d for d in ("ucrt","shared","um","winrt")],
            source, source/"demo", source/"demo/opengl", source/"include", sdl/"include", source/"external/glad/include",root/"src"]
libs = [vc/"lib/x64", kits/"Lib"/sdk/"um/x64", kits/"Lib"/sdk/"ucrt/x64", sdl/"lib/x64"]
os.environ["INCLUDE"] = os.pathsep.join(map(str,includes))
os.environ["LIB"] = os.pathsep.join(map(str,libs))
os.environ["PATH"] = str(bin_dir)+os.pathsep+os.environ["PATH"]

def copy(src, dst):
    if not Path(dst).exists() or Path(src).stat().st_mtime_ns > Path(dst).stat().st_mtime_ns:
        shutil.copy2(src, dst)

for src,dst in [(root/"data",build/"data"), (root/"shaders",dest/"shaders")]:
    shutil.copytree(src,dst,dirs_exist_ok=True,copy_function=copy)
for p in (sdl/"lib/x64/SDL2.dll", sdl/"COPYING.txt", root/"licenses/FleX/LICENSE.txt"):
    copy(p,dest/p.name)
if "--stage" in sys.argv:
    sys.exit()
demo = [source/"demo/imgui.cpp", source/"demo/opengl/shader.cpp", source/"demo/opengl/imguiRenderGL.cpp",
        *[source/"core"/(p+".cpp") for p in "aabbtree core extrude maths mesh perlin pfm platform png sdf tga voxelize".split()]]
if reference:
    subprocess.run([sys.executable,"tools/adapt.py",source,gen,"--reference"],check=True)
    demo += [gen/"cuda_main.cpp",gen/"cuda_context.cpp",gen/"cuda_shaders.cpp"]
    engine = tests = []
else:
    engine = [*Path("src").glob("*.cpp"), root/"external/glad/src/glad.c"]
    demo += [root/"demo/main.cpp",root/"demo/shadersDemoContext.cpp",root/"demo/opengl/shadersGL.cpp",
             *sorted((root/"extensions").glob("*.cpp"))]
    tests = [Path("tests/tests.cpp")]
header_dirs = [root/"src",source/"include",source/"core",source/"demo",source/"demo/opengl",source/"demo/scenes",
               sdl/"include",source/"external/glad/include/glad",source/"external/glad/include/KHR",source/"external/stb_image"]
headers = max(p.stat().st_mtime for d in header_dirs for p in d.glob("*.h"))
test_headers = max(p.stat().st_mtime for p in (root/"tests").glob("*.h"))
def compile_file(p):
    target = obj/(p.stem+".obj")
    dep = headers
    if p in tests:
        dep = max(dep, test_headers)
    if target.exists() and target.stat().st_mtime>max(p.stat().st_mtime,dep,Path(__file__).stat().st_mtime):
        return
    # Match the SDK toolchain's evaluation order for the two Randf arguments in Goo Gun.
    standard="/std:c++14" if p.name in ("main.cpp","cuda_main.cpp") else "/std:c++17"
    subprocess.run([bin_dir/"cl.exe","/nologo","/c","/O2","/EHsc","/MD","/utf-8","/DNDEBUG","/D_HAS_AUTO_PTR_ETC=1","/D_HAS_STD_BYTE=0","/DWIN32",
        "/D_CRT_SECURE_NO_WARNINGS","/DSDL_MAIN_HANDLED",standard,"/wd4244","/wd4267","/wd4305",
        "/wd4996","/Fo"+str(target),p],check=True)
with ThreadPoolExecutor(6) as pool:
    list(pool.map(compile_file,engine+demo+tests))
if reference:
    # Only this separate reference executable links the original Release DLLs.
    subprocess.run([bin_dir/"link.exe","/nologo","/OPT:REF","/SUBSYSTEM:CONSOLE","/OUT:"+str(dest/"cuda_reference.exe"),
        *[obj/(p.stem+".obj") for p in demo], *[source/"lib/win64"/("NvFlex"+p+"_x64.lib")
        for p in ("ReleaseCUDA","ExtReleaseCUDA","DeviceRelease")],"SDL2.lib","opengl32.lib","user32.lib",
        "gdi32.lib","shell32.lib","winmm.lib","advapi32.lib","ole32.lib"],check=True)
    sys.exit(0)
subprocess.run([bin_dir/"lib.exe","/nologo","/OUT:"+str(dest/"flexgl.lib"),
    *[obj/(p.stem+".obj") for p in engine]],check=True)
for name,files in (("flex_demo",demo),("flex_tests",tests)):
    subprocess.run([bin_dir/"link.exe","/nologo","/OPT:REF","/SUBSYSTEM:CONSOLE","/OUT:"+str(dest/(name+".exe")),
        *[obj/(p.stem+".obj") for p in files],dest/"flexgl.lib","SDL2.lib","opengl32.lib","user32.lib","gdi32.lib",
        "shell32.lib","winmm.lib","advapi32.lib","ole32.lib"],check=True)
