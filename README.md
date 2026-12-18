# FleX Demo for OpenGL Compute and WebGPU

**English** · [简体中文](README-ZH.md)

[Original NVIDIA FleX repository](https://github.com/NVIDIAGameWorks/FleX) · [NVIDIA FleX project page](https://developer.nvidia.com/flex-example)

Run all **67 scenes** from the NVIDIA FleX 1.2 demo on Windows with C++ and OpenGL, or in a browser with JavaScript and WebGPU. Both versions use the models and other assets in [`data/`](data/) and run the physics simulation on the GPU.

The desktop port retains the original scenes, interactions, and parts of the OpenGL drawing code. It reimplements the solver interfaces used by the demo, along with particle and fluid rendering. The implementation draws on the SDK headers, sample code, and measurements of the original library's inputs and outputs. Those measurements cannot establish the exact algorithms inside the proprietary solver or guarantee frame-by-frame agreement.

**The original SDK is optional.** You can build both versions, run all scenes, and run the local GPU tests offline without `ref/`. Only the [CUDA comparisons](#compare-against-the-original-cuda-solver) require the SDK.

## Quick start

Run commands from the repository root. The Python build script requires Python 3.9 or later.

| Target | Build command | Output |
| --- | --- | --- |
| Browser | `python tools/build.py --web` | `flex_web/dist/` |
| Windows x64 | `python tools/build.py` | `build/bin/Release/` |
| Both on Windows | `python tools/build.py --all` | Both directories |

### Browser

The web build uses only the Python standard library. Serve the generated site locally and open [the demo](http://127.0.0.1:8000/) in a WebGPU-capable browser with hardware acceleration enabled.

```powershell
python tools/build.py --web
python -m http.server 8000 --bind 127.0.0.1 --directory flex_web/dist
```

Try [Fluid Cloth Coupling Water with emission enabled](http://127.0.0.1:8000/?scene=64&emit=1) or [Goo paused at the first frame](http://127.0.0.1:8000/?scene=65&emit=1&pause=1). Press **O** to advance one frame.

A JavaScript worker loads the original assets and constructs particles, collision geometry, constraints, and skinning weights each time you select or reset a scene. WebGPU runs the solver and renderer. The browser needs no C++ executable, WebAssembly, Node.js, or CDN. The file `data/testzone.bin` is the original level mesh for Game Mesh and Rigid Debris.

To deploy on GitHub Pages or another HTTPS static host, publish the contents of `flex_web/dist/`, including `.nojekyll`. Preserve the directory structure. Relative URLs work at the site root and under a project path. Each build replaces `dist/`, so edit the source files in [`flex_web/`](flex_web/). The [web guide in Chinese](flex_web/README.md) covers controls, scene initialization, and browser tests.

### Windows desktop

Install the Visual Studio 2022 x64 C++ tools and Windows SDK. Running the demo requires the MSVC runtime and a driver with **OpenGL 4.3 compatibility profile** support. The tested configuration used MSVC 14.44, Windows SDK 10.0.26100, and a GeForce RTX 2080.

```powershell
python tools/build.py
./build/bin/Release/flex_demo.exe
```

The script locates the compiler with `vswhere` and calls `cl`, `lib`, and `link` directly. It builds the static library `flexgl.lib`, the demo `flex_demo.exe`, and the test program `flex_tests.exe`. The demo runs without the original NvFlex, CUDA, or Direct3D solver libraries. The test program loads the CUDA DLL only when you pass `--compare`.

## Scenes and controls

On desktop, use `-scene=` with a scene number or name prefix. Add `-emit` to start the emitter, `-clean` to hide the help panel, or `-hidden -list` to print the scene list.

```powershell
./build/bin/Release/flex_demo.exe -hidden -list
./build/bin/Release/flex_demo.exe -scene=40 -emit
./build/bin/Release/flex_demo.exe -scene=41
./build/bin/Release/flex_demo.exe -scene=44
./build/bin/Release/flex_demo.exe -scene=45
./build/bin/Release/flex_demo.exe -scene=46 -surface -windowed=1280x720
./build/bin/Release/flex_demo.exe -scene=47 -surface
./build/bin/Release/flex_demo.exe -scene=64 -emit
./build/bin/Release/flex_demo.exe -scene=65 -emit
./build/bin/Release/flex_demo.exe -scene=66
```

Scene numbers match across both versions. See the [full scene list](flex_web/scenes/index.json).

| ID | Scene | What to try |
| --- | --- | --- |
| 0 | Pot Pourri | Watch rigid bodies interact with cloth. |
| 1 | Soft Octopus | Watch the stacked soft bodies deform on impact. |
| 40 | Goo Gun | Turn on emission and aim at the armadillo or the convex obstacles. |
| 41 | Buoyancy | Compare how three spheres settle in water. |
| 44, 45 | Surface Tension Med and High | Compare the fluid shapes before and after gravity turns on. |
| 46, 47 | DamBreak 5 cm and 10 cm | Toggle the continuous water surface with **E**. |
| 64, 65 | Fluid Cloth Coupling Water and Goo | Emit fluid onto three layers of cloth. |
| 66 | Bunny Bath Dam | Toggle spray and foam with **I**. |

Buoyancy and Bunny Bath Dam generate and display diffuse particles by default. DamBreak starts with particle spheres and reserves no space for diffuse particles. On desktop, `-surface` enables the continuous surface. The `-foam` flag only enables display in scenes that already reserve diffuse particles. It leaves the capacity, emission threshold, and drawing scale unchanged.

| Desktop action | Controls |
| --- | --- |
| Move and turn the camera | W A S D, right-drag |
| Pick up and drag particles | Shift + left-drag |
| Switch scenes | Left / Right, or Up / Down followed by Enter |
| Pause, step, reset | P, O, R |
| Toggle fluid surface, particles, springs, diffuse particles, meshes | E, V, F, I, M |
| Toggle the emitter, waves, wind gusts | Space, Y, J |
| Show help, quit | H, Esc |

## Desktop build options

The OpenGL build compiles [`demo/`](demo/) directly. Edit scenes in [`demo/scenes/`](demo/scenes/). The old `build/generated/` directory is unused.

The executable loads GLSL from the adjacent `shaders/` directory at startup. After editing only shaders, run `python tools/build.py --stage` and restart the demo. For a standalone installation, keep `bin/Release/` and `data/` in the same relative locations as in `build/`. Keep `SDL2.dll`, `shaders/`, `LICENSE.txt`, and `COPYING.txt` alongside the executable.

### CMake

You can also build the desktop version with CMake 3.21 or later from a Visual Studio x64 Developer Command Prompt. This path requires no Python.

```powershell
cmake -S . -B build-nmake -G "NMake Makefiles" -DCMAKE_BUILD_TYPE=Release
cmake --build build-nmake
ctest --test-dir build-nmake --output-on-failure
```

To generate and build a Visual Studio solution, run these commands.

```powershell
cmake -S . -B build-vs -G "Visual Studio 17 2022" -A x64
cmake --build build-vs --config Release
```

## Source guide

| Path | Contents |
| --- | --- |
| [`include/`](include/) | FleX 1.2 headers `NvFlex.h` and `NvFlexExt.h` with the original signatures and data layouts |
| [`src/`](src/) and [`shaders/`](shaders/) | OpenGL solver, renderer, and GLSL programs |
| [`demo/`](demo/) | Adapted scenes, controls, UI, OpenGL drawing code, and GPU skinning entry points |
| [`core/`](core/) and [`extensions/`](extensions/) | Math, meshes, voxelization, distance fields, cloth tearing, and rigid and soft body asset construction |
| [`flex_web/init/`](flex_web/init/) | JavaScript scene registration, asset readers, sampling, constraint generation, and skinning |
| [`flex_web/`](flex_web/) and [`flex_web/shaders/`](flex_web/shaders/) | Browser UI, WebGPU solver and renderer, and WGSL programs |
| [`data/`](data/) | Models, fonts, distance fields, and level data |
| [`external/`](external/) | GLAD, stb_image, and SDL2 2.0.4 headers, import library, and Windows x64 DLL |

### Simulation and rendering

[`src/solver.cpp`](src/solver.cpp) implements the NvFlex interfaces the demo uses for buffer management, OpenGL interop, object lifetimes, and timing. [`src/step.cpp`](src/step.cpp) schedules substeps and constraint iterations. [`shaders/common.glsl`](shaders/common.glsl) defines the parameter block shared with C++. The fourth component of a particle position stores inverse mass. A value of zero pins the particle. Shader storage buffer objects hold the simulation data, with memory barriers between compute passes.

| Stage | OpenGL implementation |
| --- | --- |
| Prediction and forces | `frame.comp`, `aero.comp`, and `predict.comp` apply local frame inertial forces, wind, gravity, and force fields, then integrate motion. |
| Neighbor search | `grid.comp` and `neighbors.comp` search 27 cells in a spatial hash grid. They check full cell coordinates, particle groups, self-collision flags, and rest distances. |
| Shape collisions | `collide.comp` handles planes, spheres, capsules, boxes, convex polyhedra, triangle mesh bounding volume hierarchies (BVHs), distance fields, moving colliders, and triggers. |
| Position-based fluids (PBF) and contacts | `density.comp` and `pairs.comp` solve unilateral density constraints, fluid–solid pressure, particle contacts, friction, cohesion, and approximate surface tension. |
| Position-based dynamics (PBD) and shape matching | `springs.comp`, `rigid.comp`, `match.comp`, `plastic.comp`, `volume.comp`, and `cloth.comp` handle springs, ropes, cloth, rigid and soft body clusters, plasticity, and inflatable volumes. |
| Projection and velocity | `project.comp` applies position corrections. `velocity.comp`, `curl.comp`, and `finalize.comp` update velocity, restitution, viscosity, and vorticity. |
| Particle postprocessing | `smooth.comp` and `axes.comp` smooth positions and extract the principal axes of neighborhood covariance matrices. `curl.comp` estimates spray intensity, `emit.comp` creates diffuse particles, `sample_foam.comp` samples nearby flow, and `advect.comp` advances particles and removes expired ones. |
| Rendering | [`src/surface.cpp`](src/surface.cpp) dispatches `splat.comp` for sphere and ellipsoid intersections, depth, and thickness. `spheres.comp` shades particles, `bilateral.comp` filters depth, and `water.comp` reconstructs normals and computes shadows, reflection, refraction, and absorption. `skin.comp` writes rigid and soft body vertices directly to GPU buffers. |

### Scope and limitations

- Compute shaders handle particle prediction, neighbor search, contact detection, constraint solving, and velocity updates in every substep. The CPU manages scene logic, emitters, uploads, constraint adjacency, mesh BVH construction, topology changes during tearing, and some readbacks. The desktop version uses the sample's extension code for assets and scene setup.
- The desktop UI, ordinary meshes, cloth triangles, shadow maps, and diffuse particles use the sample's OpenGL rasterization path. `present.vert` and `present.frag` write the final color and depth.
- The API covers the demo's requirements. To integrate it, make an OpenGL compatibility context current and initialize GLAD first. Release the solver and library before destroying the context. For ordinary particle readbacks with matching strides, Get queues a copy to a staging buffer and Map waits for the data. The CPU repacks buffers with different strides. General CUDA callbacks, Direct3D interop, and binary compatibility with the original DLLs are outside the port's scope.
- Neighbor and contact lists have fixed capacities. The solver builds the neighborhood once per substep. Swept tests cover triangle faces, but fast particles can still pass through thin geometry. Density calibration, relaxation, surface tension, plasticity, and diffuse particle models are approximations. Dense flows can diverge over time. Screen-space water may look grainy around occlusion boundaries and sparse splashes.
- Initial Overlap keeps the SDK's phase value of zero, including its zero shape channel mask. Goo Gun draws two random numbers in one function call. C++ leaves their argument evaluation order unspecified. The OpenGL build uses the local scene headers, while the CUDA comparison uses the SDK scenes. Both compile the scene entry point in MSVC's C++14 mode to reproduce the five convex body transforms from the x64 CUDA Release demo. The library and tests use C++17. Recheck the transforms when changing compilers.

## Verify the builds

### Desktop tests

```powershell
./build/bin/Release/flex_tests.exe
python tools/scenes.py --frames 12 --screenshots build/final
python tools/scenes.py --frames 120 --screenshots build/long 0 1 46 64 65
./build/bin/Release/flex_demo.exe -hidden -clean -scene=46 -surface -frames=50 -windowed=1152x720 -vsync=0 '-screenshot=build/dam.bmp'
```

[`tests/tests.cpp`](tests/tests.cpp) covers sparse active indices, distance constraints, collisions, rigid bodies, volume constraints, fluids, diffuse particles, and force fields. [`tools/scenes.py`](tools/scenes.py) runs each scene in a separate process and checks the frame count, active particle indices, finite positions, and OpenGL errors.

With `--screenshots`, the script also checks BMP dimensions and file lengths, detects single-color images, and generates a gallery. Open `build/final/index.html` after the first screenshot run. These checks alone cannot establish visual agreement or long-term stability.

### Browser tests

Build the web version first. The optional browser tests require Python Playwright, Chrome, and a WebGPU adapter. The `--compare` option also requires the local OpenGL build.

```powershell
python flex_web/tests/smoke.py
python flex_web/tests/smoke.py --compare --capture build/web/check
python flex_web/tests/smoke.py 64 65 66 --frames 180 --compare
```

The test serves the site under a subpath, switches scenes, and reads particle positions, velocities, and diffuse counts back from the GPU. The comparison checks initial solver settings, particle phases, triangle indices, cluster membership and stiffness, and spring counts. It also compares active particle counts and reports differences in mean height. The default checkpoint is frame 12. The browser draws after the solve and the desktop demo draws before it, so account for one time step when comparing screenshots.

## Compare against the original CUDA solver

These optional tests require a GPU that can run the FleX 1.2 CUDA Release libraries. Place the original SDK in `ref/FleX/`, keeping its `demo/`, `core/`, `include/`, `external/`, `lib/win64/`, and `bin/win64/` directories intact. Both executables use the scene assets in this repository.

```powershell
python tools/build.py
python tools/build.py --reference
```

The second command runs [`tools/adapt.py`](tools/adapt.py) to generate and compile separate comparison sources and object files in `build/cuda-reference/`. This builds a reference executable from the SDK scenes, sample OpenGL renderer, and original CUDA Release libraries. It adds scene selection, parameter logging, timing, and screenshots. The SDK's prebuilt demo remains separate.

### Check the inputs

[`tools/check_demo_inputs.py`](tools/check_demo_inputs.py) compares the local demo and CUDA reference sources with the original SDK. It checks solver and rendering calls, parameter assignments, scene headers, initialization, and emitters, then runs both executables with matching options.

| Command | Generated report |
| --- | --- |
| `python tools/check_demo_inputs.py --frames 30` | `build/input-audit/report.md` covers selected fluid scenes, Initial Overlap, and both Local Space scenes, including immediate and delayed emission. |
| `python tools/check_demo_inputs.py --all --frames 12` | `build/input-audit/all/report.md` covers all 67 scenes with default options. |
| `python tools/check_demo_inputs.py --frames 12 64 65` | `build/input-audit/custom/report.md` covers the specified scenes with default options. |

The first table in each report links the raw logs. The second lists the initial viscosity, surface tension, cohesion, emitter speed, and surface rendering settings.

The `-audit` option records the bytes of submitted `NvFlexParams`, the solver description, time step, substep count, emitters, and main fluid rendering settings. It hashes initial positions, velocities, phases, constraints, and shape transforms. The checks also verify that DamBreak 10 cm receives the same inputs with `-surface` and `-surface -foam`. Pointers, device handles, and evolving simulation state are excluded. Use the fluid reports below to compare simulation results.

Both builds retain the original initialization, warmup, and per-frame solver settings. The Local Space scenes call `NvFlexExtMovingFrameApply`. The OpenGL library passes the supplied arrays, particle count, inertial coefficients, and time step to `frame.comp` and writes the results back to the host arrays before returning.

### Solver measurements

With the original CUDA DLL available, run the paired solver tests.

```powershell
./build/bin/Release/flex_tests.exe --compare ./ref/FleX/bin/win64/NvFlexReleaseCUDA_x64.dll
```

[`tests/reference.h`](tests/reference.h) runs OpenGL and CUDA on the same inputs and reports 33 measurements. It checks that every result is finite and applies error tolerances to selected metrics. The sample below used a 1/60 s time step, one substep, and a particle radius parameter of 0.2. Parallel floating-point sums can vary in their last digits.

| Test and metric | OpenGL | CUDA reference |
| --- | ---: | ---: |
| Mean Y after 10 steps of free fall | 0.85028 | 0.85028 |
| Mean Y after 60 steps of plane contact | 0.05000 | 0.05000 |
| Separation of two particles in contact | 0.10000 | 0.10000 |
| Length of a spring with one fixed end | 0.20000 | 0.20000 |
| X velocity in the wind test | 0.60000 | 0.60000 |
| Center density of a 5 × 5 × 5 block at spacing 0.1 | 0.72888 | 0.72888 |
| Width along X after 5 iterations at spacing 0.08 | 0.35901 | 0.35901 |
| Center density in the same compression test | 1.00391 | 1.00391 |
| Y velocity of the first corner in the same test | -0.26287 | -0.26287 |
| Width along X with local relaxation set to zero | 0.34736 | 0.34736 |
| Width along X after 35 steps of an impact splash | 1.12615 | 1.12311 |

## Fluid comparisons

After building both desktop executables, capture matching runs and generate a report.

```powershell
python tools/fluid_runs.py build/cuda --reference
python tools/fluid_runs.py build/matched
python tools/fluid_report.py
python tools/fluid_runs.py build/transition 40:10 --from-scene 0
```

Open `build/fluids.html` to inspect the images and measurements. If you kept screenshots and logs from an earlier revision under the same names, add `--before build/base` to the report command. To rerun two specific checkpoints, use `python tools/fluid_runs.py build/check 41:240 47:1200 --size 1280x720`.

Step 0 shows the initialized scene. Step N corresponds to `-frames=N+1`. Both runs disable vertical sync and advance by 1/60 s per step. The DamBreak comparisons use the same surface mode and preserve the scene's zero diffuse particle capacity.

### Reading the results

- `-metrics=30` records the root mean square (RMS) and maximum fluid speed, bounding box width and height, mean Y for three rigid body groups, and diffuse particle count every 30 steps. The report checks convex transforms, buoyancy, fluid dimensions, diffuse emission, and long-term residual speed in DamBreak. Parallel GPU reductions can produce small differences between runs.
- `avg_cpu_ms` covers the same interval as **Sim Time CPU** in the UI, including simulation submission, uploads, and queued readbacks. `avg_wait_ms` measures the wait and copy when mapping buffers on the next frame. `avg_render_ms` measures rendering submission. All three skip the first 10 frames and exclude buffer swaps. They measure CPU intervals and cannot be used directly as GPU time or total frame latency.
- The demo retains the original full-buffer Set/Get calls. [`src/solver.cpp`](src/solver.cpp) and [`src/internal.h`](src/internal.h) track GPU buffer revisions and compare bytes against the previous snapshot. They skip unchanged uploads or transfer only the changed range. Partial writes and simulation steps invalidate old revisions. Full readbacks include inactive particles. Snapshot copies during mapping count toward `avg_wait_ms`.

### Fluid model and surface rendering

Two-particle measurements calibrate density normalization. Cohesion includes short-range repulsion. Surface tension uses differences between neighboring surface normals. Rigid surface normals and inverse masses determine how fluid–solid contact corrections are distributed. The solver applies vorticity confinement after viscosity, scales it with the squared substep duration and interaction radius, then limits acceleration and speed. It never forces velocities to zero based on scene ID or elapsed time.

The renderer computes neighborhood covariance from smoothed positions and uses standard deviations to set the ellipsoid semiaxes. A two-dimensional bilateral filter smooths screen-space depth according to nearby valid sample coverage. Normal reconstruction uses differences from the side with the smaller depth discontinuity. Thickness is sampled at half resolution and accounts for occlusion by opaque geometry. Foam counts, splash shapes, and highlights can differ from the CUDA reference.

### Fluid Cloth Coupling Water and Goo

In scenes 64 and 65, select **Emit particles** or press **Space**. On desktop, `-emit` starts emission at step 0. Use `-emit-after=120` to let the cloth move for 120 steps first. Both fluids use the same solver with the original viscosity, cohesion, friction, and emitter settings for each scene.

Springs and contacts share local relaxation weights for cloth particles. Slack tethers count toward the number of constraints and contribute zero displacement. Cloth volume inside the fluid kernel raises pressure, which the solver uses to correct neighboring fluid positions. The distribution of smoothed fluid neighbors determines the droplet shape, allowing a thin layer to narrow along its normal.

After the full fluid comparison, run the delayed-emission cases and open `build/cloth.html`.

```powershell
python tools/fluid_runs.py build/cloth_cuda_wait 64:300 65:300 --reference --emit-after 120
python tools/fluid_runs.py build/cloth_wait 64:300 65:300 --emit-after 120
python tools/fluid_report.py --cloth --delayed build/cloth_wait build/cloth_cuda_wait --output build/cloth.html
```

Add `--before build/cloth_old` to the report command to include earlier captures. The report checks emitted particle counts, the mean height of each cloth layer, mean fluid height, RMS speed, and the number of particles below a height of 0.1. It also checks the horizontal span of Goo. A single flying drop can dominate the Water span, so the report displays that value and uses bulk motion and near-ground particle counts to assess changes in flow direction.

### Bunny Bath Dam spray

Scene 66 retains the original capacity of 65,536 diffuse particles and emission threshold of 100. Spray is visible by default. With a local relaxation factor of zero, the solver averages pairwise position corrections over the participating constraints.

Surface density, separation speed between neighbors, and tangential velocity differences determine spray intensity. The emission test also uses squared speed. Emission runs at most once per update, capped at 60 Hz. New particles move immediately. In air, gravity and drag act on them, and they bounce off pool walls. In water, they follow nearby flow and respond to buoyancy. Remaining lifetime is measured in seconds.

```powershell
python tools/fluid_runs.py build/bath_cuda 66:45 66:80 66:130 66:260 --reference --size 1152x720 --every 10
python tools/fluid_runs.py build/bath 66:45 66:80 66:130 66:260 --size 1152x720 --every 10
python tools/fluid_report.py --bunny --reference build/bath_cuda --current build/bath --output build/bunny-bath.html
```

Open `build/bunny-bath.html` to compare diffuse counts at all four checkpoints. At step 80, the report also compares the fraction of bright pixels in the upper middle of the image to catch particles that exist but fail to render. Highlights contribute to this metric, so it cannot measure spray quantity on its own. Droplet distributions and rigid body trajectories can still diverge after impact.

## Desktop performance

The following PowerShell loop hides the window while keeping the UI in the rendering workload. Goo Gun emits particles and DamBreak uses its default display mode.

```powershell
foreach ($scene in 0,40,41,44,45,47) {
    $extra = @()
    if ($scene -eq 40) { $extra += '-emit' }
    ./build/bin/Release/flex_demo.exe -hidden -windowed=1280x720 -vsync=0 -frames=181 -metrics=60 "-scene=$scene" @extra
}
```

These sample averages come from one GeForce RTX 2080 run with 171 measured frames per scene. All values are in milliseconds. Driver scheduling, resolution, and other workloads affect the timings.

| Scene | Sim Time CPU | Map and snapshot | Render submission |
| --- | ---: | ---: | ---: |
| Pot Pourri | 0.511 | 0.190 | 1.161 |
| Goo Gun with emission | 0.919 | 0.782 | 0.765 |
| Buoyancy | 1.061 | 0.816 | 1.526 |
| Surface Tension Med | 0.924 | 0.957 | 0.744 |
| Surface Tension High | 0.904 | 0.916 | 0.713 |
| DamBreak 10 cm | 0.767 | 0.352 | 0.550 |

## Credits and licenses

This project retains the interfaces, demo, extensions, core code, and assets supplied with NVIDIA FleX 1.2. See the [NVIDIA Source Code License](licenses/FleX/LICENSE.txt) and the [SDL2 license](external/SDL2-2.0.4/COPYING.txt). The respective source files retain the attribution and license notices for GLAD, stb_image, stb_truetype, and imgui.
