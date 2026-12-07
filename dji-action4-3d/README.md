# DJI Osmo Action 4 · 3D 结构拆解演示

单文件 WebGL 演示：一个 13 零件的运动相机拆解模型，青绿平面风，交互式爆炸视图。

**双击 `dji-action4-skeleton.html` 即可打开** —— 不需要装任何东西，不需要联网，
不需要起服务器（three.js 已经内联进 HTML 了）。

> 建议用 Chrome / Edge / Firefox 的较新版本。老旧的 IE 内核浏览器不行（需要 WebGL2 + ES2020）。

## 交互

| 操作 | 效果 |
|---|---|
| 左键拖拽 | 旋转视角 |
| 滚轮 | 缩放 |
| 单击零件 / 清单项 | 拆解该零件、展开标签卡片、右侧切到该零件参数 |
| 再次单击同一零件 | 取消选中 |
| 自动旋转 | 环绕演示（默认关） |
| 标注 | 显示 / 隐藏所有 3D 标签 |
| 全部拆解 | 在「全拆解」和「全装配」之间切换 |
| 恢复 | 相机与零件全部归位 |

页面默认就是**拆解态**（对齐参考视频首帧），进度条按 `已拆开的非基准件 / 12` 计数。

## 目录结构

```
dji-action4-3d/
├── dji-action4-skeleton.html       交付物本体：782 KB 单文件，内联 three.js r169
├── README.md                       本文件
├── HANDOFF.md                      开发交接：架构、既定数值、改代码的六个坑、离线打包原理
├── dji-action4-v3-dark-backup.html 上一版（深空灰 + 7 零件），需要联网，留档对照
├── 启动.bat                        直接打开演示（等价于双击 HTML）
├── screenshots/                    成品截图 + 对标视频抽帧
├── .verify/                        几何审计脚本与四视图线框
└── tools/                          重新打包 three.js / 重新出 zip 的脚本
```

## 自检

在**本目录**下执行：

```bash
node .verify/audit.js      # 几何尺寸 / 装配关系 / 排版参数，期望 ALL CHECKS PASSED
python .verify/sketch.py   # 可选：从审计结果画正 / 俯 / 侧 / 轴测四视图线框
```

脚本用的是相对路径，整个目录挪到哪都能跑。审计会自动跳过文件开头那段压缩过的
three.js（靠 `vendor 段结束` 标记切分）。

## 尺寸约定

1 世界单位 = 10 mm。机身 70.5 × 44.2 × 32.8 mm 居中于原点，各零件坐标都由这个尺度派生。

## 想改点什么

- **改排布 / 配色 / 参数**：直接编辑 `dji-action4-skeleton.html` 里 `vendor 段结束`
  标记之后的代码，刷新即可，不用重新打包。
- **升级 three.js**：见 `HANDOFF.md` 第六节，或用 `tools/bundle_vendor.py` +
  `tools/inline_vendor.py`。开头那段压缩代码手改会出事。
- **重新出 zip**：`python tools/pack.py`，会在上级目录生成 `dji-action4-3d-final.zip`。
