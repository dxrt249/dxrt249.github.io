# DJI Osmo Action 4 · 3D 拆解演示 — 交接说明（v4 · 对标视频版）

> 本轮把 v3 的「赛博深灰」整体改造成参考视频的「青绿平面风」：
> 换配色、补几何到 13 件、标签常显、HUD 全量还原。
> 上一版留在 `dji-action4-v3-dark-backup.html`，需要对照或回退时看它。

## 一、当前产物

整个项目收在 `dji-action4-3d/` 一个目录里，`cd` 进去即可，脚本全用相对路径。

| 文件 | 说明 |
|---|---|
| `dji-action4-skeleton.html` | **唯一交付物**，单文件、内联 three.js r169，双击（`file://`）即可离线运行，782 KB / 3974 行 |
| `dji-action4-v3-dark-backup.html` | 上一版（深空灰 + 7 零件），需要走 CDN，留档对照 |
| `README.md` | 使用说明：打开方式、交互表、目录结构 |
| `启动.bat` | 直接打开演示（等价于双击 HTML） |
| `screenshots/v4-final.png` | 拆解态截图（默认视图） |
| `screenshots/v4-assembled.png` | 装配态截图（点「全部拆解」收起后） |
| `screenshots/v4-selected.png` | 选中「机身中框」时的卡片 / 面板 / 清单联动 |
| `screenshots/file-protocol.png` | `file://` 直接打开的效果（离线自检留档） |
| `screenshots/ref-14s.png`、`ref-contact-sheet.png` | 对标视频抽帧 |
| `.verify/audit.js` | 几何 / 装配 / 排版参数审计（`node .verify/audit.js`） |
| `.verify/boxes.json`、`.verify/sketch.py`、`.verify/layout-check.png` | 审计输出与四视图线框（可随时重跑再生成） |
| `.verify/zoom.html` | 截图任意区域放大 3 倍看像素（调试用） |
| `tools/bundle_vendor.py`、`tools/inline_vendor.py` | 升级 three.js 时重新打包 vendor 段 |
| `tools/pack.py` | 重新出 `../dji-action4-3d-final.zip` |

## 二、这套代码的既定事实（改之前先读）

- **尺度**：1 世界单位 = 10 mm。机身 7.05 × 4.42 × 3.28，中心 (0,0,0)，正 ±z 是镜头面 / 屏幕面。
- **13 个零件**（顺序即左侧清单顺序，也是审计顺序）：
  `body 机身中框` / `lensCover 镜头保护盖` / `lensModule 前置镜头模组` / `sensor 影像传感器` /
  `frontScreen 前置触摸屏` / `rearScreen 后置触摸屏` / `recordButton 录制按键` / `qsButton 模式切换键` /
  `micArray 麦克风阵列` / `batteryDoor 电池仓门` / `mainBoard 影像处理主板` / `battery 耐寒电池` /
  `magneticBase 磁吸快拆底座`。
  其中 `sensor / mainBoard / battery` 是**内部件**，装配态完全包在机身里（不可见、不可拾取），
  只能从清单点开；审计里有专门的「完整包在机身内」断言守着。
- **相机**：固定 3/4 俯视 `CAM_DIR=(6,5,8)`、`CAM_DIST=31`；`setViewOffset(…, 30, 26, …)`
  把模型居中在左右面板之间（可用区间 `[264, W-324]`）。
- **拆解排版是「屏幕空间」写的**，这是这版最重要的结构：
  `PART_DEFS` 里每个零件写 `r / u / d / spin`，其中 `r/u` 是**拆开后在屏幕上的绝对落点**
  （相对机身中心，单位 = 世界单位，1 单位 ≈ 31 px），`d` 是朝相机方向推多少（决定遮挡顺序），
  `spin` 是原地旋转角度。`layoutOffset()` 用
  `VIEW_RIGHT=(0.8,0,-0.6)` / `VIEW_UP=(带符号的叉乘)` 把落点换算成世界位移。
  **所以改排布只需要改 r/u/d，不要去改几何坐标。**
  1 单位 ≈ 31px 这个换算只在默认机位成立 —— 这是刻意为之，跟参考视频一样是「为这个机位排版」。
- **质心 pivot**：每个零件 = `root`（管位移）→ `pivot`（原点在零件质心，管 spin）→ `inner`
  （组内网格用绝对坐标，整体平移 −质心）。`spin` 才是「原地转」，否则会绕机身中心甩出去。
- **标签**：常显，挂在 `root` 上；锚点由 `side` 方向取零件包围盒在屏幕两轴上的投影包络，
  引线从零件外缘出发。选中时卡片展开成「名称 + 规格 + 点击拆解」。
- **标签避让**：`relayoutLabels()` 在所有零件停稳后跑一次（另加 300 ms 补一次），
  从上到下贪心排：只和「水平方向真会撞上」的卡片比，撞了就把它往下挪到不重叠。
  挪位用的是 `margin-top`——**不能用 transform**：上/下侧卡片靠 `translateX(-50%)` 居中，
  而 CSS2DRenderer 每帧都在写 `label3d` 的 transform。
  同理 `.label3d .card` 的 `transition` **必须逐条列属性、不能写 `all`**，
  否则 margin 也被做成动画，量到的永远是中间态，避让会算错（踩过）。
  三个内部件在装配态直接 `is-hidden`，不然右侧会糊成一片。
- **交互**：`selectPart()` 是唯一入口（3D 拾取 / 清单点击 / 全部拆解 都收敛到它）；
  选中会把该零件额外朝相机推 0.85（`FOCUS_DIST`）、亮加色壳、切右面板与 toast。
- **状态**：初始就是全拆解态（对齐参考视频），入场上演 0.8 s easeOutCubic 的摊开动画。
  「全部拆解」是开关，「恢复」= 相机归位 + 全部合拢 + 清选中。
- **进度条口径**：`已拆开的非基准件 / 12`（机身中框是基准件不计数），所以默认视图显示 `12 / 12`。
- **材质关键值**：机身 `#0c6a7a / rough .55 / metal .05`（渲出来正面正好是参考视频的 `#007d91`）；
  屏 `#04121a`；镜筒 `#073f4a`；镜圈 `#2fa8b6`；底座 `#0a4a56`；琥珀点缀 `#d99a3c`。
  机体圆角 `RoundedBoxGeometry(…, 5, 0.14)`。
- **灯光**：环境 0.4 + 主光 1.24 @ (-4,5,14)（正面偏左压下来）+ 右冷边 1.3 + 背光 0.7 + 底补 0.4；
  ACES 色调映射、曝光 1.05、`environmentIntensity 0.5`。
- **背景**：CSS 径向渐变（不靠雾）；地台 5 圈同心 `LineLoop` + `ShadowMaterial`；
  背后一张加色 glow sprite + 900 星点。

## 三、改代码时的六个坑

1. **`.verify/audit.js` 是文本解析脚本**，认的是 `function build*()` 里**第一个**几何体 +
   紧跟其后的 `.position.set(…)` / `.rotation.x=…`（只在这条 `g.add(` 之前找）。
   所以：不要在两个语句之间插别的东西；`new RoundedBoxGeometry(` 是直接 import 的，
   `new THREE.CylinderGeometry(` 带前缀，正则两种都认，但**换别的构造方式要同步改脚本**。
2. **内部件必须完整包在机身里**，否则装配态会穿模（审计会 FAIL）。
3. **改 `r/u` 就是改画面排布**：右侧几个零件已经贴到右面板边缘（可用宽度到 x≈956），
   再往右加就要同时缩小 `CAM_DIST` 之外的东西。
4. **标签锚点走的是装配态包围盒**，零件 `spin` 之后锚点不会跟着转 —— 目前肉眼看不出问题，
   但如果给某个零件加很大的 spin，要重新看一眼引线起点。
5. **描边线会抢鼠标**：`addEdgeHighlights()` 加的 `LineSegments` 必须 `raycast = () => {}`，
   否则 Raycaster 默认 1 个世界单位的 Line threshold 会把所有点击都吞掉。
6. **`<script type="module">` 最前面那 660 KB 是内联的 three.js**，压缩过、不要手改；
   应用代码在 `vendor 段结束` 那行标记之后再往下。审计脚本也靠这行标记切分，
   改这行文字会让 `audit.js` 把压缩代码当零件解析。

## 四、自检方法

```powershell
node .verify/audit.js          # 期望：13 项尺寸/坐标 + 4 项清单完整性 + 21 项装配
                               #       + 4 项排版参数 + 2 项标签/内部件标记 = 全 PASS
python .verify/sketch.py       # 四视图线框，肉眼核对装配（可选）
```

启动本地服务看效果（在本目录下）：`python -m http.server 8931`，
打开 `http://127.0.0.1:8931/dji-action4-skeleton.html`。
**也可以直接双击 HTML**（`file://`），内联了 three.js，不需要服务器也不需要联网。

**标签不重叠**已经用脚本量过（读所有 `.card` 的 `getBoundingClientRect` 两两求交）：
拆解态 / 装配态 / 逐个选中 5 个零件 / 收起再展开，全部 0 重叠、0 出画。

**离线自检**：`file://` 打开后 `performance.getEntriesByType('resource')` 长度为 0，
即页面不发任何外部请求；13 零件 / 13 标签 / `12 / 12` 进度与 CDN 版逐像素一致。

Console 无报错已验（含清单点击 / 二次点击取消 / 标注开关 / 自动旋转 / 全部拆解 / 恢复一整轮）。
注意：用**合成 PointerEvent** 模拟点击时 OrbitControls 会抛 `setPointerCapture: No active pointer`，
那是测试假象，真实鼠标点击不会出现。

## 五、跟参考视频的最后几毫米（本轮已补齐）

上一轮列的 4 条差距，本轮全部处理掉了：

1. **零件边缘高光** —— `addEdgeHighlights()` 给每个网格挂一层 `EdgesGeometry` 描边
   （`EDGE_ANGLE = 26°`，圆角机身和圆柱面自动跳过，只描折角明显的棱），
   `EDGE_MAT` 是加色 + `toneMapped:false` + `opacity 0.22`。
   **注意**：`LineSegments` 必须 `raycast = () => {}`，否则 Raycaster 的 Line threshold
   会把所有点击都吞掉。
2. **机身正面竖向渐变** —— 贴图会被 box UV 的方向牵着走，所以改成给 `MAT.body` 打
   `onBeforeCompile` 补丁，按**世界 Y** 压暗（`uGradTop / uGradBottom / uGradSpan`）。
   电池仓门用的是另一份 `MAT.bodyPanel`，因为它会飞出去，跟着世界 Y 走会莫名变暗。
3. **右面板细节** —— toast 从「参与流内布局」改成**绝对定位压在滚动区底上**
   （跟参考视频一样，最后一行参数会被它压住半行），滚动区补了细滚动条样式，
   内容真的超高时才出现。
4. **自动旋转** —— 复核了抽帧：参考视频其实是**固定机位**（0 s 与 28.7 s 的零件位置一致），
   所以默认仍然关着。「自动旋转」按钮保留，要环绕演示时点一下即可。

镜头内部也不再是纯黑：`MAT.lensGlass` 挂了一张径向渐变贴图
（圆柱端面 UV 是「圆内接于方」，径向渐变正好落在镜片上）。

### 还能再推的（不影响交付）

- 参考视频的机身有极轻的**环境光遮蔽**（零件接缝处的暗部），我们是硬投影 + 描边。
- 顶栏 / 底栏的小装饰件（扫描线、角标括号）没做，属于锦上添花。
- 想让开场就有环绕动作的话，`controls.autoRotate = true` 一行即可；
  但注意「屏幕空间排版」是为固定机位写的，转起来后零件落点会跟着旋转。

### 调试小工具

`.verify/zoom.html?src=../screenshots/v4-final.png&x=470&y=270&w=300&h=270&s=3`
—— 把截图任意区域放大 3 倍看像素级细节（配合 `browser_screenshot` 用）。
页面还导出了 `window.__OSMO__`（含 `THREE`、`relayoutLabels`），
可以在控制台直接算包围盒复核装配、或手动重排标签。

## 六、离线打包是怎么做的

目标：**别人电脑上双击就能看** —— 不能依赖 CDN（国内经常打不开）、不能依赖 Python/Node 起服务器。

原来两个依赖：

| 依赖 | 症状 | 处理 |
|---|---|---|
| `importmap` → jsdelivr 上的 three.js | 断网 / CDN 被墙 → 白屏 | 内联进 HTML |
| `file://` 下的 ES module 跨域 | 双击打开 → CORS 报错 | 去掉所有 import 后才成立 |

做法（`tools/` 里有可复用的脚本）：

1. 下载 `three.module.min.js`（r169）。它**没有 import**，只有末尾一条 `export{a as Mesh,...}`，
   所以把 body 留下、把 export 列表转成 `const THREE = {Mesh:a, ...}` 就行。
2. 四个 addon（OrbitControls / CSS2DRenderer / RoomEnvironment / RoundedBoxGeometry）
   各自只有一条 `import {...} from 'three'` 和一条 `export {...}`：
   去掉 import、改成在 IIFE 里从 `THREE` 解构，去掉 export、改成 `return`。
   包一层 IIFE 是为了避免和压缩后的 three 内部符号撞名。
3. 拼出来的 `vendor.bundle.js`（715 KB）直接插到 `<script type="module">` 最前面，
   删掉 importmap 和那 5 行 import —— 此时整段代码没有 import/export，
   `type="module"` 只是为了让顶层 `const` 保持原本的作用域语义（换成普通 script 也能跑）。

结果：**782 KB 单文件，零外部请求**。

**改应用代码不需要重新打包**：vendor 段下面是可读的原代码，直接改、刷新即可。
只有在**升级 three.js 版本**时才需要跑脚本：

```bash
python tools/bundle_vendor.py  <放三个源码的文件夹> tools/vendor.bundle.js
python tools/inline_vendor.py  dji-action4-skeleton.html tools/vendor.bundle.js
```

用到的五个源文件（脚本头注释里也写了）：

```
https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.min.js
https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/controls/OrbitControls.js
https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/renderers/CSS2DRenderer.js
https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/environments/RoomEnvironment.js
https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/geometries/RoundedBoxGeometry.js
```

