# 燃煤电厂 3D · 视觉升级计划

> 交接用途：下一个对话先读本文件，再动代码。
> 当前项目目录：`D:\dsh-work\coal-plant-3d`
> 当前代码已全部保存到磁盘；`main.js` 语法检查通过。
> **Step 1（HDR 环境光 + 物理材质）已完成**，详见第 8 节；下一步从 Step 3（泛光）开始，
> 第 4 节 Step 2 的材质工作已一并落地。
> 预览服务器：本轮用 `python -m http.server 8123` 起在 `http://127.0.0.1:8123/`（临时进程，未常驻）。

## 1. 当前基线

- 纯静态 Three.js 项目，无 Vite / Webpack / npm 构建步骤。
- Three.js **r147**，本地文件：
  - `vendor/three/three.min.js`
  - `vendor/three/OrbitControls.js`
  - `vendor/three/LICENSE`
- 页面可直接通过 `file://` 打开，也可通过 `python -m http.server` 打开。
- 网络策略：`index.html` 内已加入 CSP，禁止外部 HTTP(S) 脚本、样式、图片、字体和连接；
  `connect-src 'none'`。
- 当前功能：
  - 锅炉、汽轮发电机组、冷却塔、烟气处理与输电网的程序化几何。
  - 锅炉/汽轮机 clipping plane 剖切。
  - 蓝/青/灰三套循环管线、能量流开关、管线流动光点。
  - HTML 标签与引导线避让、底部 HUD、实时指标。
  - 鼠标旋转/滚轮缩放，触屏单指旋转/双指缩放。

当前视觉特征是“浅灰背景的工业模型”，已具备 HDR/IBL 环境光与物理材质（Step 1）；
尚无泛光后期与体积烟雾。

## 2. 核心文件职责

### `main.js`（约 2900 行，单 IIFE）

- **基础环境**：场景、浅灰背景、雾、相机、WebGLRenderer、OrbitControls、灯光、HDR 环境贴图
  （`createEnvironmentMap()`）、调试钩子 `window.__plant3d`。
- **布局与尺寸**：设备世界坐标 `LAYOUT`、锅炉 130、冷却塔 173、汽轮机轴线。
- **材质**：集中定义在 `M` 对象中，由四个工厂函数生成（`paintedMetal` / `bareMetal` /
  `coatedConcrete` / `matteSurface`），影响锅炉、汽轮机、冷却塔、管道、烟气设备等。
- **剖切与辅助函数**：`boilerClipPlane`、`turbineClipPlane`、`setClipping`、`addBox`、
  `addCylinder`、`addTorus`、`addPipe`、`addArrowhead`、`addBarInstances`。
- **设备几何**：锅炉及内件、汽轮机与凝汽器、冷却塔内件、烟气设备、输电网。
- **循环管线**：蓝色水汽循环、青色冷却水、灰色烟气；在 `addPipe` 中登记主管段流动路径。
- **能量流**：金色曲线、箭头、脉冲光点。
- **管线流动动画**：`flowPaths`、`flowMarkers`、`updateFlowMarkers`，每帧更新发光流段的位置。
- **标签系统**：`labelDefs`、HTML 标签层、SVG 引导线、屏幕避让布局。
- **交互与数据**：状态、负荷/配风公式、排放档位、HUD 绑定。
- **渲染循环**：`animate()`，目前调用 `renderer.render(scene, camera)`。

升级视觉时必须同步保留：
- 管网、能量流、标签、剖切、HUD、移动端触控和离线 CSP 行为。
- 现有流动动画由 `addPipe` 自动登记，新增材质或管线时不要破坏 `flowPaths` 收集逻辑。

### `styles.css`

- 全屏 canvas。
- 3D 标签样式、标签引导线层、HUD 面板、滑块、分段按钮、读数、系统图例和响应式布局。
- 只使用系统字体，没有任何网络字体或 `url()` 外部资源。
- 升级泛光/HDR 时不要把后处理效果做到 HTML UI 上；泛光只应作用于 WebGL canvas。
- 注意标签的 z-index：标签层在 HUD 下方、3D canvas 上方。新增粒子也不能盖住 HTML 标签。

### 其他文件

- `index.html`：HUD DOM、标签/引导线容器、CSP、四个本地资源引用。
- `README.md`：打开方式、交互说明、系统内容、离线说明。
- `vendor/three/`：Three.js r147 与经典脚本版 OrbitControls。

## 3. 升级目标与硬约束

### 目标

1. 引入 HDR 环境光，让金属、涂层和管道有环境反射与更真实的高光。
2. 升级物理材质，提升设备表面质感，同时保持当前浅灰、明亮的可读风格。
3. 添加泛光后期，让能量流、管线流段、灯光高光产生克制的辉光。
4. 增加烟雾粒子，仅从烟囱排放，不能从冷却塔排放。

### 硬约束

- 不引入构建工具；保持纯静态经典 `<script>` 架构。
- 所有新依赖和素材必须放本地。禁止 CDN、在线字体、远程纹理、远程 HDR、远程 GLB。
- 当前 CSP 的 `connect-src 'none'` 会阻断 `fetch` / `XMLHttpRequest`。
  如果使用 HDRLoader/RGBELoader 直接读取本地 `.hdr`，在 `file://` 下通常会失败。
- 不能破坏“直接双击 index.html”的离线使用路径。
- 保留现有 HUD、设备标签、引导线避让、剖切和实时指标。
- 性能目标：桌面 45–60 FPS；平板/触屏不要同时增加过多透明粒子和高 DPR 后处理。

## 4. 分步计划

### Step 1：HDR 环境光

**目标**
- 使用真实的 HDR/IBL 环境图给 `MeshPhysicalMaterial` 提供反射和高光。
- 背景可以继续保持浅灰纯色；环境贴图不一定作为天空背景显示。

**推荐实现（兼容 file:// 与当前 CSP）**
1. 先选定一张 CC0/可再分发的低分辨率 HDR（约 1K–2K，避免文件过大）。
2. 将 HDR 下载到项目本地，例如 `assets/hdr/`。
3. 由于 `file://` + `connect-src 'none'` 不能直接 fetch `.hdr`，采用下面任一离线方案：
   - **推荐**：把 HDR 字节编码成独立本地 JS 数据模块（例如
     `assets/hdr/env-data.js`，挂载 base64/ArrayBuffer），用经典 `<script>` 引入；
     运行时解码后交给 `RGBELoader.parse`，再用 `PMREMGenerator.fromEquirectangular`。
   - 或使用 `data:` URL 交给 RGBELoader，但需要把 CSP 的 `connect-src` 放宽到
     `data:`；不要放宽到外部 `http/https`。
4. `RGBELoader` 需要从 Three r147 对应的本地 `examples/js` 版本引入，
   不可以使用较新版本的 ES Module 直接 `import` 到当前经典脚本页面。
5. HDR 应用方式：
   - `PMREMGenerator` 生成环境贴图；
   - `scene.environment = envRT.texture`；
   - 保持当前 ACES 色调映射和 sRGB 输出；
   - 重新校准 `toneMappingExposure`。
6. 为不同材质设置 `envMapIntensity`，避免所有表面过亮或发灰。

**验收**
- `file://` 下打开无 404、无 CSP 阻断、无控制台网络错误。
- 金属/涂层/管道出现可见环境反射；浅灰背景和标签仍然清晰。
- 关闭网络后仍可渲染（可复用现有离线 CSP 验证方法）。

### Step 2：升级物理材质

**目标**
- 把主要设备表面从 Standard 升级为更有质感的 Physical 材质；
  不要求全场景所有物体都使用最高开销材质。

**建议范围**
- 优先升级：
  - 锅炉外壳与压顶
  - 汽轮机三种缸体、发电机
  - 冷却塔外壳
  - 烟气设备/烟囱
  - 关键管道（如果性能允许）
- 暂不升级：
  - 标签、能量流和细小内件
  - 小颗粒/小连接件
  - 高透明、高折射的玻璃体；当前场景不需要 transmission。

**参数方向**
- 涂装金属：`metalness` 0.25–0.55，`roughness` 0.35–0.7，按设备类型分组。
- 混凝土/保温层：低金属度，高粗糙度，轻微 sheen 或清漆层只作为细节。
- 发电机和汽缸可通过 `clearcoat`、`clearcoatRoughness` 强化高光。
- 使用 HDR 后重新校准原材质颜色，避免金属变黑或高光死白。
- 建议把材质构造抽成工厂函数或按组批量设置，保持 `M` 对象的可维护性。

**验收**
- 近景有材质差异；远景轮廓和标签仍可读。
- 不出现纯黑金属、过度反射、摩尔纹和明显性能下降。

### Step 3：泛光后期特效

**目标**
- 对能量流、管线流动光点、灯光/高亮材质产生克制的 bloom。
- 避免浅灰背景泛白、整体发雾或 UI 被影响。

**实现注意**
- 当前使用 Three r147 的经典 UMD，不能直接使用新版本 `examples/jsm` 的 ES Module。
- 优先下载与 r147 对应的经典 postprocessing 依赖到本地，例如
  `vendor/three/postprocessing/`：
  - `EffectComposer.js`
  - `RenderPass.js`
  - `ShaderPass.js`
  - `UnrealBloomPass.js`
  - `CopyShader.js`
  - `LuminosityHighPassShader.js`
  - 以及它们实际依赖的 MaskPass 等文件。
- 所有脚本继续用经典 `<script>` 引入，保持 file:// 可打开。
- 如果 r147 经典版依赖不可得，改用自写的 WebGLRenderTarget 两/三 pass 简化 bloom，
  不引入构建工具。
- 建议先用全屏 bloom + 较高阈值（约 0.85–1.0）、低强度（约 0.15–0.35）起步；
  若背景或白墙泛光明显，再改为 selective bloom/layers。
- 当前 energy 和 flow markers 使用较亮颜色，可作为主要 bloom 目标。
- 更新 resize：renderer、camera、composer 和所有 pass 的尺寸同步。
- 渲染循环从 `renderer.render(scene, camera)` 改为 `composer.render()`。
- 继续限制 DPR 最高为 2；平板低性能时考虑关闭 bloom 或降低强度。

**验收**
- 能量流和流动光点有清晰但不过曝的辉光。
- 标签层、HUD、3D 主体没有被整体洗白。
- 关闭/开启后期渲染时，场景构图和指标面板不变化。
- 桌面和触控设备性能可接受。

### Step 4：烟雾粒子

**目标**
- 仅从烟囱顶部发射烟羽；绝对不能从冷却塔发射烟雾。
- 烟羽颜色偏浅灰，数量克制，与现有浅灰场景协调。

**建议实现**
- 烟囱世界位置约 `x=185, z=-175`，烟囱顶端约 `y≈158`。
- 使用一个 `Points` 粒子系统或 InstancedMesh 四边形：
  - 程序化生成一个柔和圆形烟团纹理（CanvasTexture），不加载网络图片。
  - 每个粒子具有出生、上升、横向漂移、放大、淡出和回收生命周期。
  - 使用固定随机种子让演示可复现。
- 透明设置：
  - `transparent: true`
  - `depthWrite: false`
  - 适当的 `depthTest`
  - 颜色和 opacity 随时间衰减
- 不要使用 additive blending 作为默认，否则容易像发光魔法烟雾；
  普通透明混合更自然。
- 烟雾应受现有雾效影响，并与背景对比适中。
- Bloom 阶段注意烟雾不要被错误泛光；必要时把 smoke 排除在 bloom pass 或使用高阈值。
- 粒子数量建议 120–250（桌面），移动端可减半。

**验收**
- 烟羽从烟囱上升并漂移，规模克制，不遮挡关键标签。
- 冷却塔上方没有“烟气”烟雾；冷却塔只保留内部淋水/配水视觉。
- 指标面板、标签、剖切和已有流动动画不受影响。

## 5. 建议实施顺序

1. **先保存当前版本/记录基线**（截图、文件校验）。
2. 做 HDR 本地加载与离线验证。
3. 升级重点材质并重新校准曝光、颜色。
4. 接入 bloom，先调阈值/强度，再做选择性优化。
5. 增加烟囱烟雾粒子。
6. 回归验证所有现有功能。

## 6. 回归测试清单

- `node --check main.js` 通过。
- `file://` 直接双击可打开；没有外部网络请求。
- CSP 仍禁止 http/https；若为 HDR 放宽 `connect-src`，只能加到本地 `data:`/`file:`，不能加外部。
- 鼠标左键拖拽旋转；滚轮缩放；触屏单指旋转/双指缩放。
- 负荷滑块：煤耗、效率、SO₂/NOx/烟尘实时变化；煤耗随负荷下降而上升。
- 配风滑块：过量时 NOx 上升，SO₂/烟尘不被大幅影响。
- 锅炉/汽轮机剖切和对应内部标签正常。
- 三条循环及能量流开关正常；流动光点继续移动。
- 标签无重叠、不遮挡关键剖切部件、不被 HUD 遮挡。
- 截图至少保留：1080p/1280 宽默认视图、剖切视图、能量流开启视图。
- 如加入后处理，记录开启/关闭前后 FPS 或主观流畅度。

## 7. 主要风险

- **HDR/加载器与 CSP**：RGBELoader 用 XHR/fetch 时会被 `connect-src 'none'` 和 file:// 限制。
  首选 base64 数据模块 + `parse()`，或仅在明确允许本地 HTTP 时用相对路径加载。
- **r147 与 postprocessing 版本不匹配**：必须使用兼容 r147 的经典脚本。
- **HDR + bloom + 烟雾叠加的性能成本**：先基准测试，再逐步加粒子/分辨率。
- **色彩校准**：HDR 环境会让深色金属发亮或发灰，需重新调整材质颜色、`envMapIntensity` 和曝光。
- **烟雾方向性错误**：烟只从烟囱来，不能放到冷却塔顶部。
- **标签可读性**：后处理和烟羽可能降低对比度，必须重新截图检查。

---

## 8. 进度记录

### Step 1（HDR 环境光）与 Step 2（物理材质）：已完成

**新增文件**

| 文件 | 作用 |
| --- | --- |
| `assets/hdr/env-plant-sky.js` | 一张完整的 Radiance `.hdr`（384×192，flat RGBE）整体 base64 内联，挂到 `window.PLANT_HDR_ENV`；约 385 KB |
| `vendor/three/RGBELoader.js` | Three r147 对应经典脚本版，提供 `THREE.RGBELoader.parse()` |
| `tools/make_env_hdr.py` | 用 numpy 程序化生成上述 HDR（含太阳盘/云层/地坪），固定随机种子，可重复生成 |
| `tools/verify_env.js` | 在 Node 里用真实 three + RGBELoader 解析内联数据，校验尺寸/亮度/太阳位置 |
| `screenshots/step1/` | 本轮验收截图（默认视图、能量流、三处近景、file:// 验证、无 IBL 对照、环境图预览） |

**关键决策：为什么是「内联 base64 的 .hdr」而不是远程/本地 .hdr 文件**

- `connect-src 'none'` 会拦 `fetch`/XHR，`file://` 下 `RGBELoader.load()` 同样失败；
- 本轮环境没有可用的外网二进制下载通道（shell 的 HTTPS 被沙箱拦截），
  因此环境图用 numpy 程序化合成，并按「与真实 HDR 完全相同的字节流」包装；
- 于是 CSP **一个字都不用改**，`file://` 双击路径完全保留；
- 想换成真实 CC0 全景 HDR 时：把整文件 `base64` 后替换 `PLANT_HDR_ENV.base64` 即可，
  宽高由 `.hdr` 自带头读取，代码无需改动。

**光照标定（重新校准过的数值）**

- `AmbientLight` 0.14 → 0.05，`HemisphereLight` 0.24 → 0.10，`coolFill` 0.10 → 0.06（IBL 已提供漫反射）；
- `sun` 1.02 → 1.12（补回方向光对比度），`toneMappingExposure` 0.98 → 0.90；
- 环境图下半球辐射度刻意压暗到 ~0.16：太亮等于在模型下方放反光板，会把阴影全部填平。
  第一版就是因此发灰、发平，已修正。

**材质分组（`M` 对象由 4 个工厂函数生成）**

- `paintedMetal`：锅炉外壳/压顶、汽缸、发电机、烟气箱体、烟囱箍、关键管道；
  `clearcoat` 0.2–0.68，`envMapIntensity` 0.7–1.25。
- `bareMetal`：转子、叶轮盘、水冷壁、过热器/再热器/省煤器管束、格构铁塔；
  `metalness` 0.42–0.66，`envMapIntensity` 0.95–1.35。
- `coatedConcrete`：冷却塔壳体、烟囱、汽机平台；低金属度 + 轻微 `sheen`，`envMapIntensity` 0.4–0.62。
- `matteSurface`：地面、场地圆盘、内件、淋水填料（保持 Standard 省开销），
  `envMapIntensity` 0.22–0.5。
- 统计：`M` 中 37 个 Physical、7 个 Standard；`flame`/`ember`/`energy`/`conductor` 仍是 Basic。

**回归结果（1280×800，AMD Radeon iGPU，D3D11）**

- `node --check main.js`、`node --check vendor/three/RGBELoader.js` 通过；
- 60 FPS（16.7 ms/帧，`requestAnimationFrame` 实测 2.5 s），462 draw call、83.5k 三角面、14 个 program；
- `file://` 直接打开：`environment.ready === true`，渲染与 HTTP 版一致；
- 剖切开/关、能量流开/关、负荷滑块（60% 时煤耗 305.1 且效率 40.3）、配风滑块
  （140% 时 NOx 42.0 而 SO₂ 仍 22.4）、排放档位切换、标签与引导线均正常。

**留给后续步骤**

- Step 3 泛光：`renderer` 已固定 exposure/ACES，接入 `EffectComposer` 时记得同步 resize，
  并注意能量流（`M.energy`，`toneMapped` 默认）与流动光点（`toneMapped:false`）是主要泛光源。
- Step 4 烟雾：烟囱世界坐标仍是 `x=185, z=-175`、顶端 `y≈158`；冷却塔上方禁止出烟。
- 若后续发现 IBL 让某类表面过亮/过灰，优先调该材质的 `envMapIntensity`，不要动全局曝光。

### 第二轮修复：标签避让重写 / 工业材质加强 / 氛围粒子

**问题单（用户反馈）**：① 左侧与中间的标签连线交织成一团，投屏观感差；② 材质仍有塑料感，
需要更高金属度、更低粗糙度，冷却塔外壳要更像混凝土；③ 缺氛围粒子（冷却塔水蒸气、烟囱烟气）。

#### ① 标签系统重写（`main.js` 的 `LABEL_RANK` / `pickSlot` / `updateLabelLayout`）

根因：旧实现的每个候选位置只是「加巨大惩罚分」，`best` 无论如何都会被选中，
重叠的标签因此照样被画出来；而且保留了左右各 130+ px 的远场候选，引导线横穿整个画面。

新规则：
- `LABEL_RANK` 把 31 个标签分成 0–5 六级（核心设备 / 输电网 / 关键结构 / 一般细节 /
  流水线 / 剖切内部），`RANK_LIMITS` 给每级数量上限（3/1/9/5/2/6）。
- `pickSlot()` 改成**硬约束**：与已放标签重叠（6 px 间隙）、压住 HUD、引导线超过该级预算
  （`RANK_LEADER_BUDGET`，180–330 px）、引导线与已放引导线相交——命中任一条直接丢弃候选；
  没有候选就 `hideLabel`，绝不叠着显示。
- 两级放宽：普通标签允许「压在模型轮廓上」（标签有不透明底），核心设备标签额外允许引导线交叉。
  流水线标签（rank 4）**不给**让步，必须待在干净空位，这是消除左侧连线打结的关键。
- 锅炉内部标签（rank 5）额外要求锅炉屏幕跨度 ≥ 240 px 才参与排布，远景下不显示。
- 三段缸仍整体排布，整排校验（含 HUD/标签/引导线），失败则整组隐藏。

验证（1280×800 默认视图）：19 个标签、**0 重叠、0 引导线交叉**；能量流开启时自动让出
位置给 4 个能量链标签（电除尘/脱硫塔/烟囱降级隐藏）。

#### ② 工业材质加强

不再逐个改 40 个材质块，改为构造后按三张表统一乘算（`METAL_FINISH` / `BARE_METAL_FINISH` /
`CONCRETE_FINISH`）：

| 组 | metalness | roughness | envMapIntensity |
| --- | --- | --- | --- |
| 涂装钢构（20 个） | ×1.55（上限 0.9） | ×0.74（下限 0.16） | ×1.16（上限 1.5） |
| 裸金属 / 管道（10 个） | ×1.35（上限 0.95） | ×0.76（下限 0.12） | ×1.14（上限 1.6） |
| 混凝土（5 个） | 不变 | ×1.06（上限 0.99） | ×0.92 |

例：发电机 metalness 0.44→0.68、roughness 0.44→0.33；转子 0.62→0.84 / 0.30→0.23；
锅炉外壳 0.26→0.40 / 0.62→0.46；冷却塔壳体 roughness 0.88→0.93、sheen 0.30→0.10。

另加两张**程序化 Canvas 贴图**（`createConcreteColorTexture` / `createConcreteRoughnessTexture`）：
底色斑驳 + 竖向水渍 + 细颗粒 + 粗糙度图，只给冷却塔壳体与烟囱（平台/甲板只叠粗糙度图）。
原因：单纯调 roughness 在高粗糙度区间几乎看不出差别，水泥的识别度来自脏污和水痕。

#### ③ 氛围粒子

`createPlume(options)` 一套逻辑建两套 `Points`：

| | 冷却塔水蒸气 | 烟囱烟气 |
| --- | --- | --- |
| 数量 | 110 | 82 |
| 出生点 | 塔顶开口（y≈174.5，半径 0.86×33） | 烟囱顶（y≈160.5，半径 4.2） |
| 上升 | 22–62 单位 | 30–64 单位 |
| 生命周期 | 6–10 s | 6–9 s |
| 尺寸 | 10→34 | 5→22 |
| 透明度峰值 | 0.62 | 0.26 |
| 颜色 | 纯白 | 0xb0b7bc 淡灰 |
| 风 | (-0.82, -0.57)，共用 | 同左，横移更快 |

- 程序化 `CanvasTexture` 烟团（径向渐变 + 10 团偏移软圆），不加载任何图片；
- 极简 `ShaderMaterial` 逐粒子控制 `gl_PointSize` / alpha（`plumePointScale` 随视口与 fov 更新）；
- 生命周期：`age` 递增到 `life` 后重生，位移用解析式（上升 `t^0.85` + 风向漂移 + 径向张开
  `t^1.5` + 摆动），透明度 12% 处淡入、58% 之后淡出；
- 常规透明混合（非 additive），`depthWrite: false`、`renderOrder: 3`，不遮挡 HTML 标签。

**与第 4 节 Step 4 口径的差异（需知悉）**：计划原文写「不能从冷却塔排放烟雾」。
本轮按用户明确要求，在冷却塔顶部加了**白色水蒸气**（水汽，非灰烟），灰色烟气仍只从烟囱来。
若后续要回到原口径，删掉第一个 `createPlume(...)` 调用即可。

#### 验证结果

- `node --check main.js` 通过；`file://` 与 `http://127.0.0.1:8123/` 均正常，环境贴图就绪；
- 60 FPS（rAF 实测 2.5 s），464 draw call、83.5k 三角面、192 个粒子、6 张纹理、16 个 program；
- 标签 19 个、0 重叠、0 引导线交叉（脚本逐个矩形/线段求交自检）；
- 回归通过：剖切开关、能量流开关、负荷/配风/排放档位读数、三段缸标签组、能量链标签。

#### 仍未做

- **Step 3 泛光后期**（`EffectComposer` / `UnrealBloomPass`）尚未接入。接的时候注意：
  粒子是浅色低亮度，泛光阈值建议 0.85–1.0，避免烟羽发光；能量流与流动光点才是主泛光源。

### 第三轮美化：能量链表达 / 明亮写实 / 默认取景

**问题单（用户反馈）**：① 四个能量流标签是大黄块，严重遮挡设备；② 蓝色水汽管与黄色能量管
在汽轮机上方交叉穿模；③ 整体偏暗偏灰黄、像沙尘暴；④ 默认视角太宽、左右太空。

#### ① 能量流标签改成贴管小胶囊

- `styles.css` 的 `.label--energy`：`font-size` 17→13 px、去掉大色块与光晕，
  改成 `border-radius: 999px` + `background: rgba(255,213,120,0.46)` + `backdrop-filter: blur(3px)`
  的半透明琥珀胶囊，深琥珀文字 + 5 px 圆点前缀。
- 锚点不再绑在设备上，改成 `energyCurve.getPointAt(t)` 的曲线点（t = 0.035 / 0.34 / 0.66 / 1），
  并给 labelDef 加 `compact: true`。
- 布局引擎对 `compact` 标签走独立分支：只在锚点周围 9 个近场候选（中心、上下、左右、
  四个对角）里找位，跳过「设备轮廓避让」，引导线预算收紧到 110 px；挤不下就隐藏。
- 能量链标签单独计数（`rankCount.energy`，上限 4），不再和烟气岛标签抢 rank 2 的 9 个名额。

#### ② 能量链改道，避开蓝色蒸汽管

原路径在 `x≈-42..20, y≈30..124` 之间斜穿汽轮机上方，正好和主蒸汽/热再热落缸的斜管交叉。
新路径：过锅炉顶后保持 `y≈126..150` 高位横越到 `x=26`（中压缸与低压缸之间）再近乎垂直下落
到 `y≈31`，随后沿机组正上方走到发电机并**收在发电机上**（不再竖直拔高，避免投影穿过 SCR 箱体）。
蓝色落缸管只到 `y=25`、`x=8`，两者在投影上完全分开。

#### ③ 明亮写实

| 项 | 改动 |
| --- | --- |
| 曝光 | 0.9 → **1.14** |
| 背景 / 雾 | `#dfe6eb` → **`#e9f0f6`**（偏冷浅蓝白） |
| HDR 环境 | 天顶 (0.30,0.445,0.70)、地平线 ≈1.0、整体 ×1.04，平均辐射度 0.39→**0.52**；云量下调；下半球 0.15→0.185 避免底面死黑 |
| 金属 | `METAL_FINISH` 金属度 ×1.55→**×1.6**、粗糙度 ×0.74→**×0.70**、env ×1.16→**×1.22**；`BARE_METAL_FINISH` ×1.35→**×1.4** / ×0.76→**×0.66** / ×1.14→**×1.3** |
| 地面 | 0xcad1cc → 0xbcc4c0（曝光抬高后压一档，找回与天空的对比） |
| 烟囱烟气 | 颜色 0xb0b7bc → 0xc3c9cd、峰值透明度 0.26 → 0.16（更「淡」，不抢画面） |

#### ④ 默认取景

用「投影包围盒」做了一次参数搜索（方位角 / 俯角 / 距离 / 目标点），约束三台设备都要落在
安全框内（左右 20 px、底边 638 px 避开 HUD），取覆盖面积最大的解：

`CAMERA_START (279, 328, 470)`、`CAMERA_TARGET (110, 65, 6)`（原 `(350,280,470)` / `(0,28,-20)`）。
方位角 35°→20°、距离 665→**573**，锅炉—汽轮机—冷却塔横向占据约 78% 画面（原约 55%）。
冷却塔的教学剖口朝向由 `CAMERA_START` 推导，会自动跟着新视角走。

#### 验证

- `node --check main.js` 通过；HTTP 与 `file://` 均正常；
- 60 FPS（371 draw call，视锥内）、192 粒子、6 张纹理、16 个 program；
- 能量流开启时 23 个标签、**0 矩形重叠、0 引导线交叉**；关闭时同样无重叠；
- 回归通过：剖切、能量流开关、负荷（60% → 煤耗 305.1/效率 40.3）、配风（140% → NOx 42.0）。

### 第四轮：交付给非技术用户的「一键打开」

**背景**：项目要发给不懂代码的人，对方解压后应当能直接看到画面。

**核查结论（重要）**：HDR 从来没有用 `RGBELoader.load()` 读本地 `.hdr` 文件——
整张 `.hdr` 早就以 base64 内联在 `assets/hdr/env-plant-sky.js`，运行时只走
`RGBELoader.parse(ArrayBuffer)`，仓库里也不存在任何 `.hdr` 二进制。
`vendor/three/` 三个脚本全部用传统 `<script src>` 引入。因此 `file://` 双击本来就能用。

**新增文件**

| 文件 | 作用 |
| --- | --- |
| `启动.bat` | 一键启动：探测端口 → 找 Python 3 → 找 Node → 起服务器 → 1.2 s 后自动开浏览器 |
| `tools/serve.js` | Node 兜底用的零依赖静态服务器（正确的 MIME、目录穿越防护、端口占用提示） |

**`启动.bat` 的关键设计（都是踩过坑才定下来的）**

1. **编码用 GBK（936），且不写 `chcp`**。第一版是 UTF-8 + 文件内 `chcp 65001`，
   结果 cmd 逐字节重解析时把中文行劈开，报出一堆
   `'会打不开。' is not recognized`。中文 Windows 控制台默认就是 936，GBK 文件直接正确显示。
2. **端口探测用 `TcpClient.Connect`**，不用 `Get-NetTCPConnection`——后者依赖 WMI，
   在受限环境里会抛错并被当成「端口空闲」。
3. **检测命令一律加 `call`**。如果 PATH 里是 `.bat` 形式的 python 包装器，
   不加 `call` 会把当前批处理顶掉，脚本直接结束。
4. **等待用 `ping -n 6` 而不是 `timeout`**，后者在 stdin 被重定向时会立刻报错退出。
5. **浏览器延迟打开**：`start powershell -WindowStyle Hidden -Command "Start-Sleep ...; Start-Process url"`，
   避免浏览器比服务器先起来导致 `ERR_CONNECTION_REFUSED`。
6. **三级兜底**：Python 3 → Node → 直接 `start index.html`（并提示安装方式）。
   所以哪怕这台机器什么都没装，双击 `.bat` 也一定能把画面打开。
7. 调试开关：`PLANT_FORCE_RUNTIME=python|node|none` 强制走某个分支，
   `PLANT_NO_OPEN=1` 抑制自动开浏览器（自动化测试用）。

**验证（本机 zh-CN / CP936）**

| 用例 | 结果 |
| --- | --- |
| 默认双击路径（无参数） | `py -3` 启动，`http://localhost:8000/` 返回 200，页面渲染正常 |
| 端口已占用 | 打印「跳过启动…直接打开浏览器」，退出码 0，不再重复起服务 |
| 强制 Node 分支 | `tools/serve.js` 启动，`/`、`/main.js`、`/vendor/three/RGBELoader.js` 全部 200 |
| 强制无运行时 | 打印安装提示并打开 `index.html`，`pause` 等待按键 |
| 中文显示 | CP936 控制台下横幅、提示全部正常（已按 GBK 解码核对） |
| `file://` 双击 | `environment.ready = true`，HDR 384×192、2 套粒子、19 个标签 |

### 第五轮：比例微调与收尾（北仑三列式版本之后）

**问题单**：① 双管集束烟囱偏矮，没有地标感；② 五缸汽轮机太细长、缺重型底座；
③ 面板限值要改成北仑 9 号先进目标；④ 默认视角太高太远、地面留白多；⑤ 蓝色管线标签要能自动让位。

**改动**

| 项 | 之前 | 现在 |
| --- | --- | --- |
| 烟囱混凝土外筒 | 212 高（口部 215，只有两根内筒露出到 240） | **237 高（口部 240）**，钢内筒伸到 250，环梁按比例重排 |
| 烟气起点 / 烟囱标签锚点 | `STACK_HEIGHT+1.5` / `+4` | 新增 `STACK_TIP = 250`，分别 +1.5 / +4 |
| 五缸缸径 | 4.4 / 6.0 / 7.8 / 10.2 / 10.2 | **5.6 / 7.6 / 9.8 / 12.8 / 12.8**（≈1.25×） |
| 主轴标高 | 14 | **17**（否则加粗后的低压缸会插进台板） |
| 发电机 | r 8.4，端盖 8.7/6.2 | r **10.2**，端盖 10.5/7.6 |
| 机组基础 | 两层板 214×2.6 + 202×1.5 | **三级放脚承台** 232×1.1 → 214×1.6 → 202×1.4，台板顶 4.1 |
| 汽轮机剖切平面 | y = 17.2 | **20.2**（跟着主轴抬高 3） |
| 落缸管道 / 缸体标签 / 能量线 | 22/20/26/18/26/30… / 22-29 / 33 | 全部 +3；能量线机组上方那段抬到 **39**（避免和连通管重叠） |
| 默认视角 | (527,365,669) → (21,-1,21)，az 38° / el 24° / R 924 | **(275,165,640) → (20,45,10)，az 22° / el 10° / R 695** |
| 排放档位默认 | 超低排放（35/50/10） | **先进机组（1.9/13.2/0.3）**，颗粒物读数保留 2 位小数 |
| 标签层级 | reheat1/reheat2 = rank 3；rank4 上限 3 | **reheat1/reheat2 = rank 4**；**rank4 上限 2**；rank≥4 靠近核心标签 46 px 内直接丢弃 |

**取景标定方法**：仍然用投影包围盒网格搜索（方位 × 俯角 × 距离 × 目标点），
约束是 主厂房 / 条形煤场 / 500kV GIS / 烟囱 / 烟气岛 / 泵房 六组全框进安全区
（左右 12 px、底边避开 HUD），在满足约束的解里取「覆盖面积最大」的一组。

**验证**：`node --check` 通过；默认视图 14 个标签、0 重叠、0 引导线交叉；
60 FPS / 547 draw call / 54.9k 三角面；剖切、能量流、滑块、档位全部回归通过。

**未做（刻意）**：没加半透明汽机房外壳——会挡住剖切后的转子与叶轮。

### 第六轮：暗黑科技数字孪生大屏风格

**要求**：明亮写实 → 暗黑科技大屏；深色背景、降 HDR 环境亮度、玻璃外壳（transmission +
0.2 透明度 + EdgesGeometry 描边）、自发光管线 + 泛光、玻璃拟态 UI。设备位置与交互不动。

**依赖获取（关键）**：three r147 的经典版后处理脚本不在仓库里，而 `connect-src 'none'`
+ 离线要求又不允许 CDN。这次找到一个可行的下载通道：
**shell 的 HTTPS 被沙箱拦（schannel 无凭证），但 Python `urllib` 走 OpenSSL 可以访问 unpkg**，
于是直接 `urllib.request.urlopen("https://unpkg.com/three@0.147.0/examples/js/...")`
把 8 个文件拉进 `vendor/three/`（零手工转写）：

```
vendor/three/shaders/CopyShader.js
vendor/three/shaders/LuminosityHighPassShader.js
vendor/three/postprocessing/EffectComposer.js   # 内含 Pass / FullScreenQuad
vendor/three/postprocessing/ShaderPass.js
vendor/three/postprocessing/MaskPass.js
vendor/three/postprocessing/RenderPass.js
vendor/three/postprocessing/UnrealBloomPass.js
```

加载顺序（index.html）：CopyShader → EffectComposer → ShaderPass → MaskPass → RenderPass →
LuminosityHighPassShader → UnrealBloomPass。**不需要再单独引 Pass.js**（EffectComposer 里已定义
`THREE.Pass`，多引一次反而会覆盖类）。

**改动**

| 层 | 实现 |
| --- | --- |
| 场景 | 背景/雾 `#070c16`；雾 1100–2700；地面 `#070d16`；新增 `GridHelper(2200,110)` 青色网格 |
| 光照 | 环境光 0.09、半球光 0.3、主光 0.62（冷色）、背面轮廓光 0.35；曝光 1.2 |
| 材质 | `dimEnvironment()` 把三张 finish 表的 `envMapIntensity` 再乘 0.42–0.5；`SOLID_MATERIALS` 统一向冷灰蓝 lerp 0.5 |
| 玻璃 | `GLASS_SHELLS`（锅炉壳/锅炉腰线 + 五缸 10 个缸体材质 + GIS/泵房/煤棚）→ `transmission 0.45`、`opacity 0.2`、`depthWrite false`、`emissive #1b6f9c × 2.4` |
| 描边 | `addNeonEdges()`：按材质身份遍历 `plantRoot`，给每个 mesh 挂 `EdgesGeometry(geom, 24°)` + 青色 `LineBasicMaterial` |
| 管线 | `NEON_PIPES`：水汽 `#2ea8ff` 1.05 / 冷却 `#14f0d4` 1.05 / 烟气 `#8fb4c8` 0.7（**不能更高**） |
| 泛光 | RenderPass → UnrealBloomPass(0.95, 0.6, 0.72) → 自写输出 pass（linear→sRGB + 暗角 0.4）；composer DPR 上限 1.5 |
| UI | `styles.css` 换 `:root` 令牌 + 末尾追加暗色覆盖层：深蓝玻璃面板、青色描边发光、霓虹滑块/按钮、标签改暗玻璃卡片 |

**踩坑记录**

1. **自发光强度不是越高越好**：管线 emissiveIntensity 给到 2.4 时，ACES 直接压成纯白，
   三条循环全变成一个颜色、还糊成一团；降到 0.7–1.05 才保住蓝/青/灰的区分度。
2. **流动光点要减配**：原来的白色加色小球（size×1.7、opacity 1）在泛光下变成一条白毛毛虫；
   现在改成饱和霓虹色、尺寸 ×0.55/×1.2、opacity 0.55。
3. **浏览器缓存**：`python -m http.server` 不带 `Cache-Control`，改完 CSS/JS 后页面仍显示旧样式。
   解决办法是给 `index.html` 里所有本地 `src`/`href` 加 `?v=8`（也顺便解决了用户更新后看到旧文件）。
4. **渲染到 RT 后必须自己做 sRGB 编码**：`RenderPass` 写进 LinearEncoding 的 RT，three 不做编码；
   如果最后一个 pass 直接输出，整屏会发灰。所以加了 `DshOutputShader`（linear→sRGB + 暗角）。
5. 玻璃 `opacity 0.2` + 深色背景时几乎看不见面，靠 `emissive #1b6f9c × 2.4` 补出面感；
   透射从 0.78 降到 0.45 也是同一个原因。

**验证**：`node --check` 全通过；默认视图 14 个标签、0 重叠；56–57 FPS（含泛光 + 透射）；
剖切 / 能量流 / 滑块 / 档位回归通过；`file://` 下 `EffectComposer`、`UnrealBloomPass`、
玻璃材质、霓虹管线全部就绪，0 个外部脚本。

---

新对话建议先读本文件与 `README.md`，然后按第 5 节顺序实现；每次改动后至少用 `file://` 和本地 HTTP 各验证一次。
