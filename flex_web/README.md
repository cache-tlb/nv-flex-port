# FleX WebGPU 演示

浏览器端使用原生 JavaScript、HTML、CSS 和 WGSL。物理计算和渲染在同一个 WebGPU 设备上执行。运行时不需要 WebAssembly、插件、Node.js、网络 CDN 或本地 C++ 程序。

## 构建与发布

在项目根目录运行以下命令。单独构建 Web 版只用 Python 3.9 或更高版本的标准库。

```powershell
python tools/build.py --web
python -m http.server 8000 --bind 127.0.0.1 --directory flex_web/dist
```

在启用硬件加速且支持 WebGPU 的浏览器中打开 `http://127.0.0.1:8000/`。直接双击 HTML 会受到浏览器对模块和本地文件访问的限制。

| 命令 | 产物 |
| --- | --- |
| `python tools/build.py` | Windows x64 C++ 应用与单元测试 |
| `python tools/build.py --web` 或 `python flex_web/build.py` | 静态站点 `flex_web/dist/` |
| `python tools/build.py --all` | 上述两版，需满足 C++ 构建条件 |

每次构建会替换生成目录。修改源文件后重新构建即可。发布时把整个 `dist` 的内容连同 `.nojekyll` 放在静态托管服务的发布根目录，保留 `index.html`、脚本、`init/`、`shaders/`、`scenes/`、`data/` 和 `licenses/` 的相对位置。脚本和资源路径相对站点入口及模块解析，不需要设置项目路径。线上使用 HTTPS，服务器应按 JavaScript 模块的 MIME 类型提供 `.js` 文件，保持二进制文件内容不变。许可证随站点一并复制。

## 操作

场景编号与桌面程序一致。在场景列表里搜索，或给入口页添加参数。例如 `?scene=64&emit=1` 打开 Water 并发射粒子，`?scene=65&emit=1&pause=1` 从 Goo 的初始帧开始单步检查。场景 36 至 38 默认发射。没有水花容量的场景沿用原始配置。

| 操作 | 方法 |
| --- | --- |
| 环绕、转头、平移、缩放 | 左键、右键、中键拖动，滚轮缩放 |
| 移动、复位相机 | W A S D、Q Z，C 复位 |
| 抓取与撕裂 | Shift + 左键拖动粒子，在 Tearing 中快速拉动布料 |
| 暂停、步进、重置 | P、O、R |
| 切换场景 | 方向键或左侧场景列表 |
| 发射粒子 | 空格或底部 Emit particles 选项 |
| 切换流体表面、粒子、水花 | E、V、I |
| 切换模型、绳索、弹簧模式、表面法线 | M、N、F、T |
| 重力、造浪、阵风 | G、Y、J |
| Rigid Debris 爆破、吸引 | B、V |
| 修改参数、查看帮助 | 顶栏参数按钮，H 显示按键表 |

## 代码与数据

- `scenes/index.json` 只记录场景编号和名称。`init/index.js` 按 `demo/main.cpp` 的顺序注册 67 个初始化函数。每次切换或重置场景，浏览器都会在独立的模块 Worker 中读取所需资源、生成初始状态，再把数组移交给 WebGPU 主线程。大型软体场景的体素化和聚类需要额外的启动时间。
- `init/mesh.js` 从 `data/` 读取 OBJ、ASCII PLY、三维 PFM 距离场和原始关卡网格 `testzone.bin`。Game Mesh 和 Rigid Debris 都使用该关卡文件。修改模型时，如果场景使用配套的 PFM 碰撞场，也要同步更新它。修改源数据后重新构建网页即可，无需运行 C++ 导出程序。
- `init/builder.js` 对应桌面版的默认参数、粒子生成、边界计算与场景后处理。`init/volume.js` 负责体素采样和距离场，`init/soft.js` 生成软体和塑性簇，`init/membranes.js` 构建充气和可撕裂网格。`init/constraints.js` 生成约束邻接表和蒙皮权重，`init/collision.js` 生成碰撞体及三角形加速结构。
- `solver.js` 和 `shaders/` 按 `src/step.cpp` 的固定时间步组织计算。各场景保留自己的粒子容量、相位、材料参数、子步和约束迭代次数。需要预热的场景在设备上运行 100 次短步，每次恢复初始速度。
- `scene.js` 控制发射器、移动参考系、形状、风场和定时事件。`tearing.js` 读取 GPU 应变检测结果，分离顶点和三角形扇，重建弹簧及三角形邻接表。
- `renderer.js`、`geometry.js` 和 `shaders/draw_*.wgsl` 直接读取模拟产生的 GPU 缓冲。水面通过各向异性椭球求交、厚度累加、双边滤波、折射和反射合成，弥散粒子在合成前后分别绘制。

## 验证

在本地已有 Python Playwright 和 Chrome 的环境中，可以运行独立的浏览器测试。构建和站点运行均不依赖这两项测试工具。

```powershell
python flex_web/tests/smoke.py
python flex_web/tests/smoke.py --compare --capture build/web/check
python flex_web/tests/smoke.py 64 65 66 --frames 180 --compare
```

测试启动本地静态文件服务，从子路径访问发布目录，切换场景、按固定帧数步进并检查 GPU 回读的粒子坐标、速度和水花数量。`--compare` 还会启动本地 C++ OpenGL 版并读取 `-audit` 输出，按字节比较初始求解器描述、物理参数、时间步和子步，核对粒子相位、三角形索引、刚体成员及刚度的哈希和弹簧数量。随后对照活动粒子数并报告平均高度差。两版默认模拟检查帧为第 12 帧。网页按当前求解后的状态绘制，桌面程序在本次求解前绘制，对照桌面帧末截图时应考虑这一个时间步的差别。

WebGPU 和 OpenGL 的浮点运算、并行邻居访问顺序、光栅化和采样存在差异。强碰撞、撕裂、液体飞溅的局部轨迹和像素可能随时间分离。平均高度对照不能证明所有粒子或所有像素逐帧相同。
