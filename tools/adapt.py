"""Build-only integration of the provided 1.2 demo. Leave the reference tree intact."""
from pathlib import Path
import sys

reference = '--reference' in sys.argv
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
(out / "scenes").mkdir(exist_ok=True)
scenes = (source / "scenes.h").read_text().replace('"scenes/', '"demo/scenes/')
if not reference:
    scenes = replace(scenes, '"demo/scenes/softbody.h"', '"scenes/softbody.h"')
save("scenes.h", scenes)
helpers = (source / "helpers.h").read_text()
helpers = section(helpers,"void SkinMesh()", "void AddBox(", '''void SkinMesh()
{
    if (!g_mesh) return;
    if (g_mesh->m_normals.size()!=g_mesh->m_positions.size()) g_mesh->CalculateNormals();
    flexSkin(g_solver,g_mesh,int(g_mesh->GetNumVertices()),g_meshRestPositions.data(),g_mesh->m_normals.data(),
             g_meshSkinIndices.data(),g_meshSkinWeights.data(),g_buffers->rigidMeshSize.size(),
             g_buffers->rigidMeshSize.mappedPtr);
}
''')
if reference:
    helpers = (source / "helpers.h").read_text()
helpers = replace(helpers, "const int maxPlanes = 12;", '''const int maxPlanes = 12;
    if (demoOptions.interval || demoOptions.audit)
        printf("convex=%d z=%.7f angle=%.7f\\n",int(g_buffers->shapeFlags.size()),position.z,angle);''')
save("helpers.h",helpers)
soft = (source / "scenes/softbody.h").read_text()
soft = section(soft, "Mesh m;", "DrawMesh(&m, instance.mColor);", '''Mesh& m=*instance.mMesh;
            m.m_colours.clear();
            flexSkin(g_solver,&m,int(m.GetNumVertices()),m.m_positions.data(),m.m_normals.data(),
                     instance.mSkinningIndices.data(),instance.mSkinningWeights.data(),0,nullptr,
                     instance.mOffset,instance.mRigidRestPoses.data(),int(instance.mRigidRestPoses.size()));
            ''')
save("scenes/softbody.h",soft)
main = (source / "main.cpp").read_text()
main = replace(main, '#include "../include/NvFlexDevice.h"', '#include "demo_options.h"')
main = section(main, "#if _WIN32 && !FLEX_DX", "NvFlexInitDesc desc;", "")
main = replace(main, "NvFlexInitDesc desc;", "NvFlexInitDesc desc{};")
main = section(main, "RenderInitOptions options;", "SDLInit(title);", '''RenderInitOptions options{};
#ifndef ANDROID
    g_graphics = 0;
    CreateDemoContext(0);
    const char* title = "Flex Demo  |  OpenGL Compute";''')
if reference:
    main = (source / "main.cpp").read_text().replace('#include "../include/NvFlexDevice.h"', '#include "../include/NvFlexDevice.h"\n#include "demo_options.h"')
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
if reference:
    save("cuda_main.cpp", main)
    save("cuda_context.cpp", replace((source / "shadersDemoContext.cpp").read_text(), "#ifdef __linux__", "#if 1"))
    save("cuda_shaders.cpp", (source / "opengl/shadersGL.cpp").read_text())
    sys.exit(0)
# Link only the SDK frame setup. The library implements the particle pass.
moving = (source.parent / "extensions/flexExtMovingFrame.cpp").read_text()
save("movingFrameSetup.cpp", moving[:moving.index("void NvFlexExtMovingFrameApply(")])
main = replace(main, '#include "demo_options.h"', '#include "demo_options.h"\n#include "demo_gpu.h"')
main = replace(main, "void ReshapeWindow(int width, int height)\n{", "void ReshapeWindow(int width, int height)\n{\n    if(width<=0 || height<=0) return;")
# SDK timer results are seconds. Demo labels display milliseconds.
main = main.replace('", g_timers.', '", 1000.f*g_timers.').replace('", g_simLatency)', '", 1000.f*g_simLatency)')
save("main.cpp", main)
context = (source / "shadersDemoContext.cpp").read_text()
save("shadersDemoContext.cpp", replace(context, "#ifdef __linux__", "#if 1"))
gl = (source / "opengl/shadersGL.cpp").read_text()
gl = replace(gl, '#include "../../external/glad/src/glad.c"', '#include <glad/glad.h>\n#include "surface.h"')
gl = replace(gl, "SDL_GL_CONTEXT_MAJOR_VERSION, 3", "SDL_GL_CONTEXT_MAJOR_VERSION, 4")
gl = replace(gl, "SDL_GL_CONTEXT_MINOR_VERSION, 2", "SDL_GL_CONTEXT_MINOR_VERSION, 3")
gl = replace(gl, "SDL_GL_CreateContext(window);", 'if (!SDL_GL_CreateContext(window)) { fprintf(stderr, "%s\\n", SDL_GetError()); exit(1); }')
gl = replace(gl, "if (!gladLoadGLLoader(SDL_GL_GetProcAddress))", "if (!gladLoadGLLoader(SDL_GL_GetProcAddress) || !GLAD_GL_VERSION_4_3)")
gl = replace(gl, 'printf("Could not initialize GL extensions\\n");', 'fprintf(stderr, "OpenGL 4.3 compatibility profile required\\n"); exit(1);')
gl = section(gl, "struct FluidRenderer\n{", "struct ShadowMap", "")
gl = section(gl, "const char *vertexPointDepthShader", "FluidRenderBuffers* CreateFluidRenderBuffers", '''
FluidRenderer* CreateFluidRenderer(uint32_t w, uint32_t h) { return new FluidRenderer(w,h); }
void DestroyFluidRenderer(FluidRenderer* renderer) { delete renderer; }
''')
gl = section(gl, "void DestroyDiffuseRenderBuffers(DiffuseRenderBuffers* buffersIn)", "void UpdateDiffuseRenderBuffers", '''void DestroyDiffuseRenderBuffers(DiffuseRenderBuffers* b)
{
    delete reinterpret_cast<DiffuseRenderBuffersGL*>(b);
}''')
start = gl.index("void RenderEllipsoids(")
i = gl.index("\n{", start)
j = gl.index("\n}", i)
gl = gl[:i] + '''
{
    auto* b = reinterpret_cast<FluidRenderBuffersGL*>(buffersIn);
    render->draw(g_msaaFbo, b->mPositionVBO, b->mAnisotropyVBO, b->mIndices, n, offset,
                 radius, blur, ior, &color.x, &lightPos.x, (const float*)lightTransform,
                 shadowMap->texture, debug);
''' + gl[j:]
gl = replace(gl,"extern Colour g_colors[];", "extern Colour g_colors[];\nextern FluidRenderer* g_fluidRenderer;")
gl = replace(gl, "GLuint positions = buffers->mPositionVBO;", '''GLint target=0;
    glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING,&target);
    if (g_fluidRenderer && shadowMap && GLuint(target)!=shadowMap->framebuffer) {
        g_fluidRenderer->draw(GLuint(target), buffers->mPositionVBO, nullptr, buffers->mIndices, n, offset,
                              radius, 0.f, 1.f, &g_colors[0].r, &lightPos.x, (const float*)lightTransform,
                              shadowMap->texture, showDensity, buffers->mDensityVBO);
        return;
    }
    GLuint positions = buffers->mPositionVBO;''')
gl = replace(gl,'#include "surface.h"','#include "surface.h"\n#include "demo_gpu.h"\nextern NvFlexSolver* g_solver;')
gl = section(gl, "glVerify(glNormalPointer(GL_FLOAT, sizeof(float) * 3, &m->m_normals[0]));",
             "if (m->m_colours.size())", '''if (GLuint skin=flexVertexBuffer(g_solver,m)) {
            glBindBuffer(GL_ARRAY_BUFFER,skin);
            glNormalPointer(GL_FLOAT,32,reinterpret_cast<void*>(16));
            glVertexPointer(3,GL_FLOAT,32,nullptr);
            glBindBuffer(GL_ARRAY_BUFFER,0);
        } else {
            glNormalPointer(GL_FLOAT,12,m->m_normals.data());
            glVertexPointer(3,GL_FLOAT,12,m->m_positions.data());
        }
        ''')
# Diffuse positions carry lifetime in seconds, as expected by the SDK shader.
save("shadersGL.cpp", gl)
