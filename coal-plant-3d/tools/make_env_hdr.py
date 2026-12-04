#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""生成离线 HDR 环境贴图数据模块（assets/hdr/env-plant-sky.js）。

为什么是程序化生成：
    本项目的 CSP 为 `connect-src 'none'`，且必须支持直接双击 index.html（file://）。
    任何 `fetch` / `XMLHttpRequest` / `RGBELoader.load()` 读取 .hdr 都会被阻断，
    因此环境贴图必须以「经典 <script> 内联数据」的形式随页面一起加载。
    外网二进制资源在当前环境下也不可下载，所以这里用 numpy 合成一张
    与场景光照方向一致的晴空等距圆柱（equirectangular）HDR：
      - 天顶偏冷蓝，地平线偏暖白雾，
      - 与 main.js 中 sun 方向一致的太阳盘 + 宽光晕，
      - 低频云层，
      - 地面半球为深灰地坪。
    数值以线性辐射度写出，太阳盘峰值远大于 1，是真正的 HDR 数据。

输出格式：
    Radiance .hdr（RGBE），flat（非 RLE）像素块。RGBELoader 的 RLE 读取函数在
    首字节不是 `2 2 hi lo` 时会原样返回 flat 像素，因此 flat 完全兼容。

替换成真实 CC0 HDR 的方法：
    任取一张 1K 左右的 .hdr，直接整文件 base64 后替换 PLANT_HDR_ENV_BASE64 的内容：
        python -c "import base64;open('assets/hdr/env-plant-sky.js','w')..."
    本脚本只负责生成默认那张。整文件（含头）都参与 base64，
    所以 RGBELoader.parse() 拿到的仍是标准 .hdr 字节流。

用法：
    python tools/make_env_hdr.py
"""

import base64
import math
import os
import sys

import numpy as np

# 环境贴图尺寸：等距圆柱 2:1。384x192 兼顾太阳轮廓、反射细节与模块体积
# （flat RGBE 约 288 KB，base64 约 393 KB）。PMREM 会做重度预滤波，
# 再高的分辨率只会让内联数据变大，画面上看不出差别。
WIDTH = 384
HEIGHT = 192

# 与 main.js 中 DirectionalLight(sun) 完全一致的方向：
#   position (-285, 460, 335) -> target (-20, 45, -35)
SUN_DIR = np.array([-265.0, 415.0, 370.0])
SUN_DIR = SUN_DIR / np.linalg.norm(SUN_DIR)

RNG = np.random.default_rng(20261129)


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def bilinear_upsample(grid, height, width):
    """把 (gh, gw) 的低频噪声层双线性放大到 (height, width)。"""
    gh, gw = grid.shape
    ys = np.linspace(0, gh - 1, height)
    xs = np.linspace(0, gw - 1, width)
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    y1 = np.minimum(y0 + 1, gh - 1)
    x1 = np.minimum(x0 + 1, gw - 1)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    top = grid[y0][:, x0] * (1 - fx) + grid[y0][:, x1] * fx
    bottom = grid[y1][:, x0] * (1 - fx) + grid[y1][:, x1] * fx
    return top * (1 - fy) + bottom * fy


def cloud_field():
    """低频云层：三层不同尺度的噪声叠加，横向可平铺（用参数化采样保证接缝连续）。"""
    u = (np.arange(WIDTH) + 0.5) / WIDTH
    v = (np.arange(HEIGHT) + 0.5) / HEIGHT
    phi = (u - 0.5) * 2.0 * math.pi
    elev = (v - 0.5) * math.pi

    # 用球面方向的三角函数和来造噪声，天然没有经度接缝。
    x = np.cos(elev)[:, None] * np.cos(phi)[None, :]
    y = np.sin(elev)[:, None] * np.ones_like(phi)[None, :]
    z = np.cos(elev)[:, None] * np.sin(phi)[None, :]

    field = np.zeros((HEIGHT, WIDTH))
    for freq, amp in ((1.7, 0.55), (3.1, 0.28), (5.9, 0.14), (11.3, 0.07)):
        ax, ay, az = RNG.normal(size=3)
        a = RNG.uniform(0.0, 2.0 * math.pi)
        field += amp * np.sin(freq * (ax * x + ay * y + az * z) + a)

    # 一层可控的低频结构，让云带成片而不是满屏噪点。
    field += 0.42 * bilinear_upsample(RNG.normal(size=(10, 20)), HEIGHT, WIDTH)
    return field


def build_radiance():
    u = (np.arange(WIDTH) + 0.5) / WIDTH
    v = 1.0 - (np.arange(HEIGHT) + 0.5) / HEIGHT  # 第 0 行 = 天顶（v≈1）

    phi = (u - 0.5) * 2.0 * math.pi
    elev = (v - 0.5) * math.pi

    cos_elev = np.cos(elev)
    dirs = np.stack([
        cos_elev[:, None] * np.cos(phi)[None, :],
        np.sin(elev)[:, None] * np.ones_like(phi)[None, :],
        cos_elev[:, None] * np.sin(phi)[None, :],
    ], axis=-1)
    dirs /= np.linalg.norm(dirs, axis=-1, keepdims=True)
    y = dirs[..., 1]

    # --- 天空底色：地平线暖白 -> 天顶冷蓝 ---------------------------------
    # 明亮晴天：天顶更蓝更亮、地平线接近纯白，整体抬一档。
    # 早先版本天顶偏灰、地平线偏暖，ACES 之下会读成「沙尘暴」的土黄感。
    zenith = np.array([0.300, 0.445, 0.700])
    horizon = np.array([0.955, 0.975, 1.000])
    t = np.clip(y, 0.0, 1.0) ** 0.58
    sky = horizon[None, None, :] * (1.0 - t[..., None]) + zenith[None, None, :] * t[..., None]
    sky *= 1.04

    # --- 太阳：宽光晕 + 锐利日盘 ------------------------------------------
    # 先裁到非负，再取分数次幂：负的 cos 会直接产生 NaN 并污染整张图。
    cos_sun = np.clip(dirs @ SUN_DIR, 0.0, 1.0)
    sun_color = np.array([1.0, 0.86, 0.68])
    glow = 0.55 * cos_sun ** 5.0 + 0.16 * cos_sun ** 1.6
    sky += sun_color[None, None, :] * glow[..., None] * np.clip(y, 0.0, 1.0)[..., None] ** 0.25

    sun_radius = math.radians(2.1)  # 略大于真实 0.53°，让小尺寸等距图也能采样到日盘
    disk = smoothstep(math.cos(sun_radius * 1.65), math.cos(sun_radius * 0.55), cos_sun)
    sky += sun_color[None, None, :] * (disk * 48.0)[..., None]

    # --- 云层：只加亮度、向白色靠拢 --------------------------------------
    clouds = cloud_field()
    cloud_amt = smoothstep(0.35, 0.95, clouds) * np.clip(y, 0.0, 1.0) ** 0.35 * 0.48
    cloud_color = np.array([0.99, 0.995, 1.0])
    sky = sky * (1.0 - cloud_amt[..., None]) + cloud_color[None, None, :] * (
        cloud_amt[..., None] * 1.4
    )

    # --- 地面半球：深灰地坪 --------------------------------------------
    # 下半球辐射度会被当成「地面反弹光」照到设备底面，
    # 太亮等于在模型下方放了一块大反光板，所有阴影都会被填平，画面发灰发平；
    # 太暗又会让底面死黑。明亮写实取中间值。
    ground_col = np.array([0.185, 0.192, 0.200])
    ground = ground_col[None, None, :] * (
        0.82 + 0.34 * smoothstep(0.16, -0.62, y)[..., None]
    )
    ground += np.array([0.020, 0.021, 0.022])[None, None, :] * clouds[..., None]

    # 地平线附近让地面略亮（水泥地坪 + 米氏散射），并让过渡柔和。
    blend = smoothstep(-0.16, 0.02, y)[..., None]
    radiance = ground * (1.0 - blend) + sky * blend

    return np.maximum(radiance, 0.0).astype(np.float64)


def encode_rgbe(radiance):
    """线性辐射度 -> RGBE（Radiance 变体），返回 (H, W, 4) uint8。"""
    rgb = np.nan_to_num(radiance, nan=0.0, posinf=65504.0, neginf=0.0)
    v = np.maximum(rgb.max(axis=-1), 1e-32)
    mant, expo = np.frexp(v)
    scale = mant * 256.0 / v
    channels = np.clip(rgb * scale[..., None], 0.0, 255.0).astype(np.uint8)
    exponent = np.clip(expo + 128, 0, 255).astype(np.uint8)
    out = np.dstack([channels, exponent])
    # 辐射度为 0 的像素保持全 0，避免出现 0.5/256 的抬底。
    out[v <= 1e-30] = 0
    return out


def decode_check(rgbe):
    r = rgbe[..., :3].astype(np.float64)
    e = rgbe[..., 3].astype(np.int32)
    scale = np.where(e > 0, np.exp2(e - 128) / 256.0, 0.0)
    return (r + 0.5) * scale[..., None]


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    project = os.path.dirname(here)
    out_dir = os.path.join(project, 'assets', 'hdr')
    os.makedirs(out_dir, exist_ok=True)

    radiance = build_radiance()
    rgbe = encode_rgbe(radiance)

    header = (
        '#?RADIANCE\n'
        'FORMAT=32-bit_rle_rgbe\n'
        '# procedurally generated by tools/make_env_hdr.py for coal-plant-3d\n'
        '# sky aligned with the scene DirectionalLight; CC0 / project-internal\n'
        'EXPOSURE=1.0\n'
        '\n'
        '-Y {h} +X {w}\n'
    ).format(h=HEIGHT, w=WIDTH)

    hdr_bytes = header.encode('ascii') + rgbe.tobytes()
    b64 = base64.b64encode(hdr_bytes).decode('ascii')

    js_path = os.path.join(out_dir, 'env-plant-sky.js')
    with open(js_path, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write(
            '/* HDR 环境贴图（离线内联，供 RGBELoader.parse + PMREMGenerator 使用）。\n'
            ' *\n'
            ' * 由 tools/make_env_hdr.py 程序化生成，内容是一张完整的 Radiance .hdr\n'
            ' * 文件（flat RGBE，%d x %d），整体 base64 后内联为经典脚本。\n'
            ' * 这样就可以在 connect-src \'none\' + file:// 下使用真实 HDR 数据，\n'
            ' * 既不需要 fetch，也不放宽任何 CSP。\n'
            ' *\n'
            ' * 需要换成真实 CC0 全景 HDR 时：整文件 base64 后替换下面的字符串即可，\n'
            ' * 运行时会自动读取 .hdr 自带的 width/height 头。\n'
            ' *\n'
            ' * 生成时间：脚本可重复执行；随机种子固定，输出稳定。\n'
            ' */\n'
            'window.PLANT_HDR_ENV = {\n'
            '  name: \'plant-day-sky\',\n'
            '  width: %d,\n'
            '  height: %d,\n'
            '  format: \'radiance-rgbe-flat\',\n'
            '  license: \'project-generated / CC0\',\n'
            '  base64: \'%s\'\n'
            '};\n' % (WIDTH, HEIGHT, WIDTH, HEIGHT, b64)
        )

    # 自检：解码回线性值，确认动态范围与太阳位置符合预期。
    back = decode_check(rgbe)
    peak = float(back.max())
    mean = float(back.mean())
    zenith_px = back[2, WIDTH // 2]
    horizon_px = back[HEIGHT // 2 - 2, WIDTH // 2]
    sun_azimuth = int((math.atan2(SUN_DIR[2], SUN_DIR[0]) / (2 * math.pi) + 0.5) * WIDTH) % WIDTH
    sun_row = int(round((0.5 - math.asin(SUN_DIR[1]) / math.pi) * HEIGHT))
    sun_px = back[sun_row, sun_azimuth]

    print('output   :', js_path)
    print('hdr bytes:', len(hdr_bytes), ' base64 chars:', len(b64))
    print('js bytes :', os.path.getsize(js_path))
    print('peak rad : %.2f  mean rad: %.3f' % (peak, mean))
    print('zenith   :', np.round(zenith_px, 3))
    print('horizon  :', np.round(horizon_px, 3))
    print('sun px   :', np.round(sun_px, 2), 'at row', sun_row, 'col', sun_azimuth)
    if peak < 8.0:
        print('WARNING: 峰值亮度过低，可能不是 HDR', file=sys.stderr)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
