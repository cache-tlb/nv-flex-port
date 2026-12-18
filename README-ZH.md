# FleX Demo 的 OpenGL Compute 与 WebGPU 实现

[English](README.md) · **简体中文**

[NVIDIA FleX 原始仓库](https://github.com/NVIDIAGameWorks/FleX) · [NVIDIA FleX 项目主页](https://developer.nvidia.com/flex-example)

在 Windows x64 上运行 NVIDIA FleX 1.2 随附的 67 个演示场景。工程使用原来的场景、模型、交互和部分 OpenGL 绘制代码，在 `src/` 和 `shaders/` 中重新实现 Demo 用到的求解器接口、粒子和流体渲染。实现依据是本地 SDK 的头文件、示例和原版库的输入输出测量。闭源算法的内部细节和逐帧一致性无法从这些测量确定。

首次检出后运行 `python tools/build.py` 即可构建。普通构建、全部场景和本地 GPU 测试均可在没有 `ref/` 的情况下离线运行。只有与原版 CUDA Release 的对照测试需要另外提供 SDK。

## HTML / WebGPU

`python tools/build.py --web` 用 Python 标准库生成 `flex_web/dist/`。浏览器使用 JavaScript 从 `data/` 中的原始资源初始化 67 个场景，随后通过 WebGPU 模拟和渲染。构建和运行网页均无需桌面程序。将发布目录的所有文件按原目录结构放到 HTTPS 静态站点，即可从站点根路径或项目子路径加载。Windows 上运行 `python tools/build.py --all` 可以同时构建 Web 版和 C++ 版。详见 [浏览器版说明](flex_web/README.md)。

## 启动

在项目根目录用 PowerShell 执行任一命令。运行需要 Windows x64、MSVC 运行库和支持 OpenGL 4.3 **兼容模式**的显卡驱动。已在 GeForce RTX 2080 上测试。

```powershell
./build/bin/Release/flex_demo.exe
./build/bin/Release/flex_demo.exe -scene=40 -emit
./build/bin/Release/flex_demo.exe -scene=41
./build/bin/Release/flex_demo.exe -scene=44
./build/bin/Release/flex_demo.exe -scene=45
./build/bin/Release/flex_demo.exe -scene=47 -surface
./build/bin/Release/flex_demo.exe -scene=46 -surface -windowed=1280x720
./build/bin/Release/flex_demo.exe -scene=64 -emit
./build/bin/Release/flex_demo.exe -scene=65 -emit
./build/bin/Release/flex_demo.exe -scene=66
./build/bin/Release/flex_demo.exe -hidden -list
```

场景 0 为 Pot Pourri，1 为软体章鱼，46 为 5 cm 溃坝，64 和 65 分别展示水、黏液与三层布料的相互作用。通过 `-scene=` 传入编号或名称前缀。发射器场景可用 `-emit` 开始发射。可用 `-clean` 隐藏帮助面板。

场景 40 为 Goo Gun，41 为 Buoyancy，44、45 为中、高表面张力，47 为 DamBreak 10 cm，66 为 Bunny Bath Dam。Buoyancy 和 Bunny Bath Dam 默认生成并显示弥散粒子，按 I 切换显示。DamBreak 沿用原场景默认的粒子球显示和零弥散粒子容量，`-surface` 打开连续水面。`-foam` 只在场景已有弥散粒子容量时打开显示。对于 DamBreak，它不会改变容量、阈值或绘制比例，也不会额外产生泡沫。

| 操作 | 按键 |
| --- | --- |
| 移动、转动相机 | W A S D，按住鼠标右键拖动 |
| 拾取、拖动粒子 | Shift + 鼠标左键 |
| 切换场景 | 左右方向键，或上下选择后按 Enter |
| 暂停、单步、重置 | P、O、R |
| 流体表面、粒子、弹簧、弥散粒子、网格 | E、V、F、I、M |
| 发射器、波浪、阵风 | 空格、Y、J |
| 帮助、退出 | H、Esc |

## 构建

需要 Visual Studio 2022 的 x64 C++ 工具和 Windows SDK。本机验证使用 MSVC 14.44 和 Windows SDK 10.0.26100。以下脚本需要 Python 3.9 或更高版本，通过 vswhere 查找编译器，直接调用 cl、lib 和 link。

```powershell
python tools/build.py
```

- 输出包含静态库 `build/bin/Release/flexgl.lib`、演示程序 `flex_demo.exe` 和测试程序 `flex_tests.exe`。
- OpenGL 版直接编译 `demo/` 中的源码。修改场景请编辑 `demo/scenes/`。旧版的 `build/generated/` 已不参与构建。
- 启动时从可执行文件旁的 `shaders/` 读取 GLSL。仅改动着色器时运行 `python tools/build.py --stage`，然后重启程序。单独部署时保留 `bin/Release/` 与 `data/` 的相对位置，确保可执行文件旁有 `SDL2.dll`、`shaders/`、`LICENSE.txt` 和 `COPYING.txt`。
- 演示程序没有链接 NvFlex、CUDA 或 Direct3D 版求解库。测试程序仅在指定 `--compare` 时加载原版 DLL。

也可在 Visual Studio 的 x64 开发者命令行中使用 CMake 3.21 及以上版本。此构建路径无需 Python。

```powershell
cmake -S . -B build-nmake -G "NMake Makefiles" -DCMAKE_BUILD_TYPE=Release
cmake --build build-nmake
ctest --test-dir build-nmake --output-on-failure
```

如需 Visual Studio 解决方案，可用 `cmake -S . -B build-vs -G "Visual Studio 17 2022" -A x64` 生成，随后执行 `cmake --build build-vs --config Release`。

## 源码导读

| 目录 | 内容 |
| --- | --- |
| `include/` | FleX 1.2 的 `NvFlex.h`、`NvFlexExt.h`，保留接口签名和数据布局 |
| `src/`、`shaders/` | OpenGL 求解器、渲染器和 GLSL 程序 |
| `demo/` | 已适配的场景、交互、界面、OpenGL 绘制与 GPU 蒙皮入口 |
| `core/`、`extensions/` | 数学、网格、体素化、距离场、布料撕裂、刚体和软体资产构建等源码 |
| `data/` | 运行场景需要的模型、字体、距离场和二进制数据 |
| `external/` | GLAD、stb_image 和 SDL2 2.0.4 的 Windows x64 头文件、导入库与 DLL |

`src/solver.cpp` 提供 Demo 使用的 NvFlex 接口，负责缓冲区、GL 互操作、生命周期和计时。`src/step.cpp` 定义子步与约束迭代的调度顺序。`shaders/common.glsl` 声明与 C++ 对齐的参数块。位置第四分量为逆质量，0 表示固定粒子。数据保存在 SSBO 中，计算阶段之间用内存屏障同步。

| 阶段 | 主要实现 |
| --- | --- |
| 预测与外力 | `frame.comp`、`aero.comp`、`predict.comp` 处理局部坐标系惯性力、风力、重力、力场与积分 |
| 邻域 | `grid.comp`、`neighbors.comp` 用哈希网格查找相邻 27 个单元，检查完整单元坐标、分组、自碰撞和静止距离 |
| 形状碰撞 | `collide.comp` 处理平面、球、胶囊、盒、凸多面体、三角网格 BVH、距离场、移动碰撞体和触发器 |
| PBF 与粒子接触 | `density.comp`、`pairs.comp` 求解单边密度约束、固液压力、粒子接触、摩擦、内聚和近似表面张力 |
| PBD 与形状匹配 | `springs.comp`、`rigid.comp`、`match.comp`、`volume.comp`、`cloth.comp` 处理弹簧、绳索、布料、刚体和软体簇、塑性、充气体体积 |
| 投影与速度 | `project.comp` 应用位置修正，`velocity.comp`、`curl.comp`、`finalize.comp` 更新速度、反弹、黏性与涡量 |
| 粒子后处理 | `smooth.comp`、`axes.comp` 平滑位置并对邻域协方差矩阵做主轴分解。`curl.comp` 估算水花源强度，`emit.comp` 生成弥散粒子，`sample_foam.comp` 采样邻域流速，`advect.comp` 推进粒子并移除寿命耗尽的粒子 |
| 渲染 | `src/surface.cpp` 调度 `splat.comp` 求球体或椭球交点并累积深度与厚度，`spheres.comp` 处理粒子材质，`bilateral.comp` 平滑深度，`water.comp` 重建法线并计算阴影、反射、折射和吸收。刚体及软体的 `skin.comp` 直接输出顶点缓冲区 |

### 计算边界

- 每个物理子步的粒子预测、邻域搜索、接触检测、约束求解、速度更新均由 Compute Shader 执行。CPU 管理场景逻辑、发射器、资源上传、约束邻接表、网格 BVH 构建、撕裂时拓扑变更以及部分读回。原示例的扩展源码用于资产和场景初始化。
- UI、普通网格、布料三角面、阴影贴图及弥散粒子的绘制沿用示例的 OpenGL 光栅化路径。最终合成用 `present.vert` 和 `present.frag` 写入颜色与深度。
- 接口覆盖以 Demo 为准。集成时需要先创建当前 OpenGL 兼容上下文并初始化 GLAD，在销毁上下文前释放求解器和库。等步幅的普通粒子读回在 Get 时排队复制到独立暂存缓冲区，Map 时才等待和取数。不同步幅的数据仍在 CPU 打包。未提供通用 CUDA 回调、D3D 互操作或原 DLL 的二进制替换。
- 邻居与接触数有容量上限，每个子步只构建一次邻域。三角网格实现了对面的扫掠检测，高速运动仍可能穿透薄物体。密度标定、松弛、表面张力、塑性和弥散粒子模型为近似实现，高密度流动与原版可逐渐分离。屏幕空间水面在遮挡边界和稀疏飞溅处可能出现颗粒感。
- Initial Overlap 使用 SDK 原始相位 0，保留零形状通道掩码。Goo Gun 在同一函数调用里取两次随机数，C++ 没有指定这两个参数的求值先后。OpenGL 版使用项目内的场景头文件，CUDA 对照版读取原 SDK 场景。两端以 MSVC 的 C++14 模式编译场景所在的主文件。该工具链下的顺序与随附 x64 CUDA Release 布局相符。库和测试使用 C++17，换编译器后应复核五个凸体的变换。

## 可选的 CUDA 对照测试

仅执行本节和下面的流体对照时，需要将原版 FleX 1.2 SDK 放在 `ref/FleX/`，保留其 `demo/`、`core/`、`include/`、`external/`、`lib/win64/` 和 `bin/win64/` 等目录。两端共用项目内的场景资源。先运行 `python tools/build.py` 和 `python tools/build.py --reference`。后者通过 `tools/adapt.py` 在 `build/cuda-reference/` 单独生成并编译对照源码和目标文件。

核对工具将本地 Demo、CUDA 对照源码与原 SDK 逐项核对，覆盖求解器调用、主要绘制调用、参数赋值、场景头文件、初始化和发射器，再以相同选项运行两个程序。

- `python tools/check_demo_inputs.py --frames 30` 生成重点场景参数报告（`build/input-audit/report.md`），覆盖此前对照的流体场景、Initial Overlap 和两个 Local Space 场景，包括立即发射和延迟发射。
- `python tools/check_demo_inputs.py --all --frames 12` 使用默认开关生成全部 67 个场景的参数报告（`build/input-audit/all/report.md`）。
- `python tools/check_demo_inputs.py --frames 12 64 65` 只核对指定场景的默认输入，报告写到 `build/input-audit/custom/report.md`。

报告第一张表链接两端的原始记录，第二张表列出首次提交的黏度、表面张力、内聚力、发射速度和水面绘制设置等数值。

`-audit` 记录每次提交的 `NvFlexParams`、求解器描述、时间步长、子步数、发射器和主要流体绘制设置的原始字节。初始位置、速度、相位、约束和形状变换使用数组哈希核对。还会检查 DamBreak 10 cm 的 `-surface` 和 `-surface -foam` 两次运行是否保持相同输入。上述检查不比较指针、设备句柄或模拟过程中产生的动态状态。后者通过流体对照报告检查。

两端保留原始初始化、预热和每帧求解参数。Local Space 场景继续调用 `NvFlexExtMovingFrameApply`，库用 `frame.comp` 处理调用方传入的数组、粒子数、惯性系数和时间步长，并在返回前把结果写回宿主数组。

## 流体对照

`python tools/build.py` 生成的 OpenGL 程序不依赖 FleX DLL。以下可选流程需要能运行 SDK 原版 CUDA Release 库的 GPU。参考程序由示例的 OpenGL 渲染源码、原版场景与 CUDA Release 库构建，增加场景选择、参数记录、时间统计和截图。它与 SDK 随附的预编译 Demo 是两个可执行文件。

```powershell
python tools/build.py --reference
python tools/fluid_runs.py build/cuda --reference
python tools/fluid_runs.py build/matched
python tools/fluid_report.py
python tools/fluid_runs.py build/transition 40:10 --from-scene 0
```

打开流体对照报告（`build/fluids.html`）查看原图和数值。若保留了修订前的同名截图与日志，可加 `--before build/base`。单独复测可用 `python tools/fluid_runs.py build/check 41:240 47:1200 --size 1280x720`。步数 0 为场景初始化后的画面，步数 N 对应 `-frames=N+1`。两边均关闭垂直同步，以 1/60 秒推进。DamBreak 对照开启相同的水面模式，保留场景默认的零弥散粒子容量。

- `-metrics=30` 每 30 步记录流体速度均方根、最大速度、包围盒宽高、三个刚体组的平均 Y 及弥散粒子数。报告检查凸体变换、浮沉、水团宽高、弥散粒子是否生成及溃坝长时残余速度。GPU 并行求和会导致不同运行间出现差异。
- `avg_cpu_ms` 与界面 Sim Time CPU 采用同一计时区间，包括提交模拟、上传和排队读回。`avg_wait_ms` 是下一帧映射缓冲区的等待及数据复制时间，`avg_render_ms` 是渲染提交区间。均跳过前 10 帧。它们不包括交换缓冲区，也不能直接当作 GPU 时间或整帧延迟。
- Demo 沿用原始的整缓冲区 Set/Get 调用。库在 `src/solver.cpp` 和 `src/internal.h` 中追踪 GPU 缓冲区版本，按字节检查上次快照，跳过相同上传或只传输有变化的区间。部分写入和模拟更新会使旧版本失效，完整读回包含未激活粒子。映射时复制快照的时间计入 `avg_wait_ms`。
- 密度归一化由双粒子测量标定，内聚力包含短程排斥，表面张力使用相邻粒子表面法向差。通过刚体表面法向和逆质量分配固液接触响应。涡量约束按子步时长的平方和作用半径缩放，在黏性修正之后施加，再限制加速度与速度。模拟过程中没有按场景或时间强制清零速度。
- 水面从平滑后的位置计算邻域协方差，按标准差确定椭球的三个半轴。屏幕空间深度采用二维双边滤波，根据邻近有效样本的覆盖率控制平滑强度。法线取深度跳变较小一侧的差分，厚度按半分辨率采样并考虑不透明几何遮挡。泡沫数量、飞溅形状和水面高光仍会与原版有差异。

### Fluid Cloth Coupling Water 和 Goo

场景 64 和 65 可以在界面中点选 Emit particles 或按空格开始发射。命令行参数 `-emit` 从第 0 步开始发射，`-emit-after=120` 则先让布料运动 120 步。两种流体共用求解器，沿用原场景的黏性、内聚力、摩擦和发射器设置。

布料粒子的弹簧和接触约束共用局部松弛权重。未拉紧的牵引绳仍计入约束数，位移贡献为零。布料在流体核半径内占据的体积会增加压力，求解器把该压力用于相邻流体粒子的修正。水滴形状由平滑后的流体邻居分布决定，薄水层可以沿法向收窄。

运行上面的完整流体对照后，可用以下命令补测延迟发射，生成两种流体同帧对照（`build/cloth.html`）。

```powershell
python tools/fluid_runs.py build/cloth_cuda_wait 64:300 65:300 --reference --emit-after 120
python tools/fluid_runs.py build/cloth_wait 64:300 65:300 --emit-after 120
python tools/fluid_report.py --cloth --delayed build/cloth_wait build/cloth_cuda_wait --output build/cloth.html
```

若保留了旧版本的发射截图与日志，加上 `--before build/cloth_old` 可同时显示修订前画面。报告检查发射粒子数、三层布料平均高度、流体平均高度、速度均方根及高度低于 0.1 的粒子数。Goo 还检查横向跨度。Water 的极值会受单个飞溅水滴影响，因此报告显示该读数，并以整体运动和近地粒子数判断流向变化。

### Bunny Bath Dam 的水花

场景 66 保留原场景的弥散粒子容量 65,536 和发射阈值 100，无需 `-foam`。局部松弛系数为 0 时，粒子对的位置修正按参与约束数取平均。求解器根据表面密度、邻居间的分离速度和切向速度差计算水花源强度，再结合速度平方判断是否发射。每次更新最多发射一轮，频率上限为 60 Hz。新粒子当帧参与运动，离水后受重力和阻力，撞到池壁会反弹，水中则受邻域流速和浮力影响。剩余寿命以秒记录。

单独复测可在构建两个版本后执行以下命令。

```powershell
python tools/fluid_runs.py build/bath_cuda 66:45 66:80 66:130 66:260 --reference --size 1152x720 --every 10
python tools/fluid_runs.py build/bath 66:45 66:80 66:130 66:260 --size 1152x720 --every 10
python tools/fluid_report.py --bunny --reference build/bath_cuda --current build/bath --output build/bunny-bath.html
```

同帧对照（`build/bunny-bath.html`）检查四个时刻的弥散粒子数。第 80 步还比较画面中上部的亮像素占比，用于发现粒子存在但未绘制的问题。该指标包含水面高光，不能单独代表水花数量。撞击后的水滴分布与刚体轨迹仍有差异。

### 性能测试

界面开启时的性能可用以下命令单独测试。窗口隐藏，仍绘制 UI。Goo Gun 开启发射，DamBreak 使用场景默认显示模式。

```powershell
foreach ($scene in 0,40,41,44,45,47) {
    $extra = @()
    if ($scene -eq 40) { $extra += '-emit' }
    ./build/bin/Release/flex_demo.exe -hidden -windowed=1280x720 -vsync=0 -frames=181 -metrics=60 "-scene=$scene" @extra
}
```

RTX 2080 上一次运行的平均值如下。每场景统计 171 帧，单位为毫秒。驱动调度、分辨率和同时运行的程序都会影响耗时。

| 场景 | Sim Time CPU | 映射与快照 | 渲染提交 |
| --- | ---: | ---: | ---: |
| Pot Pourri | 0.511 | 0.190 | 1.161 |
| Goo Gun 发射中 | 0.919 | 0.782 | 0.765 |
| Buoyancy | 1.061 | 0.816 | 1.526 |
| Surface Tension Med | 0.924 | 0.957 | 0.744 |
| Surface Tension High | 0.904 | 0.916 | 0.713 |
| DamBreak 10 cm | 0.767 | 0.352 | 0.550 |

## 验证

```powershell
./build/bin/Release/flex_tests.exe
python tools/scenes.py --frames 12 --screenshots build/final
python tools/scenes.py --frames 120 --screenshots build/long 0 1 46 64 65
./build/bin/Release/flex_demo.exe -hidden -clean -scene=46 -surface -frames=50 -windowed=1152x720 -vsync=0 '-screenshot=build/dam.bmp'
```

`tests/tests.cpp` 覆盖稀疏活动索引、距离约束、碰撞、刚体、体积、流体、弥散粒子和力场。`tools/scenes.py` 为每个场景启动独立进程，检查运行帧数、末帧活动粒子索引、位置是否为有限数和 OpenGL 错误。指定 `--screenshots` 后，还会检查 BMP 尺寸、长度及画面是否为单色，并在截图目录生成 `index.html`。可打开本机运行截图索引（`build/final/index.html`）浏览。以上检查无法确认视觉一致性或长期稳定性。

如已提供原版 CUDA DLL，可额外运行以下对照测试。

```powershell
./build/bin/Release/flex_tests.exe --compare ./ref/FleX/bin/win64/NvFlexReleaseCUDA_x64.dll
```

`tests/reference.h` 在同一组输入下运行 OpenGL 和原版 CUDA，输出 33 组测量。所有结果检查有限性，部分指标另设误差阈值。下表为本机实测样本，时间步长 1/60 秒，单子步，粒子半径参数 0.2。并行浮点求和顺序可能造成末位差异。

| 条件与指标 | OpenGL | CUDA 参考 |
| --- | ---: | ---: |
| 自由落体 10 步后的平均 Y | 0.85028 | 0.85028 |
| 平面接触 60 步后的平均 Y | 0.05000 | 0.05000 |
| 两粒子接触后的间距 | 0.10000 | 0.10000 |
| 固定一端的弹簧长度 | 0.20000 | 0.20000 |
| 风力测试的 X 速度 | 0.60000 | 0.60000 |
| 间距 0.1 的 5×5×5 粒子块中心密度 | 0.72888 | 0.72888 |
| 间距 0.08 的粒子块迭代 5 次后 X 宽度 | 0.35901 | 0.35901 |
| 同一压缩测试的中心密度 | 1.00391 | 1.00391 |
| 同一压缩测试第一个角点的 Y 速度 | -0.26287 | -0.26287 |
| 局部松弛系数为 0 时同一压缩测试的 X 宽度 | 0.34736 | 0.34736 |
| 落地飞溅 35 步后的 X 宽度 | 1.12615 | 1.12311 |

## 来源与许可

本项目保留了 NVIDIA FleX 1.2 提供的接口、示例、扩展、基础代码与资源，相关许可见 [NVIDIA Source Code License](licenses/FleX/LICENSE.txt)。SDL2 的许可见 [COPYING.txt](external/SDL2-2.0.4/COPYING.txt)。GLAD、stb_image、stb_truetype 和 imgui 的署名与许可说明保留在相应源文件中。
