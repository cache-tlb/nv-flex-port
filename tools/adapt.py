"""Instrument the original CUDA Release reference for optional comparisons."""
from pathlib import Path
import sys

if "--reference" not in sys.argv:
    sys.exit("The OpenGL demo builds directly from demo/. Use tools/build.py --reference for CUDA.")
source, out = Path(sys.argv[1]) / "demo", Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

def replace(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Expected one {old!r} in the 1.2 demo")
    return text.replace(old, new)

def section(text, start, end, replacement):
    i = text.index(start)
    return text[:i] + replacement + "\n" + text[text.index(end, i):]

def save(name, text):
    (out / name).write_text(text, encoding="utf-8")

# Resolve SDK scene headers explicitly so obsolete generated overrides from
# an older incremental build cannot shadow the original scene definitions.
scenes = (source / "scenes.h").read_text(encoding="utf-8").replace('"scenes/', '"demo/scenes/')
save("scenes.h", scenes)
helpers = (source / "helpers.h").read_text(encoding="utf-8")
helpers = replace(helpers, "const int maxPlanes = 12;", '''const int maxPlanes = 12;
    if (demoOptions.interval || demoOptions.audit)
        printf("convex=%d z=%.7f angle=%.7f\\n",int(g_buffers->shapeFlags.size()),position.z,angle);''')
save("helpers.h",helpers)

main = (source / "main.cpp").read_text(encoding="utf-8").replace('#include "../include/NvFlexDevice.h"', '#include "../include/NvFlexDevice.h"\n#include "demo_options.h"')
main = section(main, "RenderInitOptions options;", "SDLInit(title);", '''RenderInitOptions options{};
#ifndef ANDROID
    g_graphics = 0;
    CreateDemoContext(0);
    const char* title = "Flex Demo | CUDA Release reference";''')
# Read-only probes beside the original calls. Use the same probes in both builds.
main = replace(main, '#include "benchmark.h"', '#include "benchmark.h"\n#include "demo_audit.h"')
main = replace(main, "// unmap so we can start transferring data to GPU",
               "if (demoOptions.audit) auditInitial(numParticles);\n\t// unmap so we can start transferring data to GPU")
main = replace(main, "// process emitters", "if (demoOptions.audit) auditEmitters();\n\t// process emitters")
main = replace(main, "// shadowing pass ",
               "// shadowing pass \n\tif (demoOptions.audit) auditDraw(radius, fov, aspect, lightTransform);")
for line in ("NvFlexSetParams(g_solver, &g_params);", "NvFlexSetParams(g_solver, &copy);"):
    name = "g_params" if "g_params" in line else "copy"
    main = main.replace(line, f'if (demoOptions.audit) auditValue("params", {name});\n\t' + line)
for line in ("NvFlexUpdateSolver(g_solver, 0.0001f, 1, false);", "NvFlexUpdateSolver(g_solver, g_dt, g_numSubsteps, g_profile);"):
    args = line.split(", ", 1)[1][:-2]
    main = replace(main, line, f'if (demoOptions.audit) auditStep({args});\n\t' + line)
main = replace(main, "// process command line args", "demoOptions.init(argc, argv);\n\t// process command line args")
main = replace(main, "g_window = SDL_CreateWindow", "if (demoOptions.hidden) flags |= SDL_WINDOW_HIDDEN;\n\tg_window = SDL_CreateWindow")
main = replace(main, "g_windowId = SDL_GetWindowID", 'if (!g_window) throw std::runtime_error(SDL_GetError());\n\tg_windowId = SDL_GetWindowID')
main = replace(main, "// create shadow maps\n\tg_shadowMap = ShadowCreate();", '''for (int i=0; i<int(g_scenes.size()); ++i)
        demoOptions.match(i, g_scenes[i]->GetName(), g_scene);
    demoOptions.check();
    g_selectedScene = g_scene;
    g_shadowMap = ShadowCreate();''')
main = replace(main, "// init default scene", """// Exercise the interactive reset path before a measured run.
    if (demoOptions.from >= 0) {
        if (demoOptions.from >= int(g_scenes.size())) return 2;
        int target = g_scene;
        g_selectedScene = g_scene = demoOptions.from;
        Init(g_scene);
        int limit = demoOptions.limit;
        demoOptions.limit = 0;
        UpdateFrame();
        demoOptions.frames = 0;
        demoOptions.limit = limit;
        g_selectedScene = g_scene = target;
    }
    // init default scene""")
main = replace(main, "\tSDLMainLoop();", '''    if (demoOptions.surface) g_drawEllipsoids = true;
    if (demoOptions.foam && g_maxDiffuseParticles > 0) g_drawDiffuse = true;
    if (demoOptions.clean) g_showHelp = false;
    if (demoOptions.emit) g_emit = true;
    printf("Scene %d  %s\\n", g_scene, g_scenes[g_scene]->GetName());
    SDLMainLoop();''')
main = replace(main, "while (!quit)\n\t\t{\n\t\t\tUpdateFrame();", '''while (!quit)
        {
            UpdateFrame();
            if (demoOptions.done()) break;''')
main = replace(main, "\t\tUpdateEmitters();", """        if (g_frame == demoOptions.emitAfter) g_emit = true;
        UpdateEmitters();""")
main = replace(main, "PresentFrame(g_vsync);", '''demoOptions.frame(g_screenWidth, g_screenHeight, g_solver);
    PresentFrame(g_vsync);''')
main = replace(main, "double waitEndTime = GetSeconds();", """double waitEndTime = GetSeconds();
    demoOptions.measure(g_frame, g_buffers->activeIndices.size(), g_buffers->activeIndices.mappedPtr,
        (const float*)g_buffers->positions.mappedPtr, (const float*)g_buffers->velocities.mappedPtr,
        g_buffers->phases.mappedPtr, g_buffers->diffuseCount[0]);""")
main = replace(main, "float newWaitTime = float(waitBeginTime - waitEndTime);",
    """float newWaitTime = float(waitEndTime - waitBeginTime);
    demoOptions.timing(newUpdateTime, newWaitTime, newRenderTime);""")
# The instrumented files live under build/, so their original ../ and ../../
# paths could resolve to the standalone sources. Use the SDK include root.
context = replace((source / "shadersDemoContext.cpp").read_text(encoding="utf-8"), "#ifdef __linux__", "#if 1")
gl = (source / "opengl/shadersGL.cpp").read_text(encoding="utf-8")
save("cuda_main.cpp", main.replace('#include "../', '#include "'))
save("cuda_context.cpp", context.replace('#include "../', '#include "'))
save("cuda_shaders.cpp", gl.replace('#include "../../', '#include "').replace('#include "../', '#include "demo/'))
