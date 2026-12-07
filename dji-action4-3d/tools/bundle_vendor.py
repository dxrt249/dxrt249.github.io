#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 three.js 的 ESM 源码摊平成一段「无 import / 无 export」的普通代码。

用法:
    python bundle_vendor.py <源码目录> <输出文件>

源码目录里需要有这五个文件（从 CDN 下载，版本要一致）:
    three.module.min.js      https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.min.js
    OrbitControls.js         .../examples/jsm/controls/OrbitControls.js
    CSS2DRenderer.js         .../examples/jsm/renderers/CSS2DRenderer.js
    RoomEnvironment.js       .../examples/jsm/environments/RoomEnvironment.js
    RoundedBoxGeometry.js    .../examples/jsm/geometries/RoundedBoxGeometry.js

原理:
  1. three.module.min.js 自己没有任何 import，只有末尾一条 export{a as Mesh,...}：
     留下 body，把 export 列表转成 const THREE = {Mesh:a, ...}。
  2. 每个 addon 只有一条 `import {...} from 'three'` 和一条 `export {...}`：
     删掉 import，改成在 IIFE 里从 THREE 解构；删掉 export，改成 return。
     套一层 IIFE 是为了不和压缩后的 three 内部符号撞名。
  3. 输出可以直接放进 <script type="module"> 内联，file:// 打开也不发任何请求。
"""
import io
import os
import re
import sys

ADDONS = [
    'OrbitControls.js',
    'CSS2DRenderer.js',
    'RoomEnvironment.js',
    'RoundedBoxGeometry.js',
]

MARKER = '/* ======================= vendor 段结束，下面是应用代码 ======================= */'


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    src_dir, out_path = sys.argv[1], sys.argv[2]

    def rd(name):
        return io.open(os.path.join(src_dir, name), encoding='utf-8').read()

    three = rd('three.module.min.js')
    m = re.search(r'export\s*\{', three)
    if not m:
        raise SystemExit('three.module.min.js: 找不到 export 列表')
    body = three[:m.start()]
    export_src = three[m.start():]

    inner = export_src[export_src.index('{') + 1:export_src.rstrip().rindex('}')]
    pairs = []
    for item in inner.split(','):
        item = item.strip()
        if not item:
            continue
        local, exported = ([p.strip() for p in item.split(' as ')] if ' as ' in item
                           else (item, item))
        pairs.append((exported, local))
    print('three exports:', len(pairs))
    three_ns = 'const THREE = {' + ','.join('%s:%s' % (e, l) for e, l in pairs) + '};'

    chunks = []
    for fname in ADDONS:
        src = rd(fname)
        imps = re.findall(r'import\s*\{([\s\S]*?)\}\s*from\s*[\'"]three[\'"]\s*;?', src)
        if not imps:
            raise SystemExit(fname + ': 找不到 from "three" 的 import')
        names = []
        for block in imps:
            for item in block.split(','):
                item = item.strip()
                if not item:
                    continue
                if ' as ' in item:
                    a, b_ = [p.strip() for p in item.split(' as ')]
                    names.append('%s:%s' % (b_, a))
                else:
                    names.append(item)
        src = re.sub(r'import\s*\{[\s\S]*?\}\s*from\s*[\'"]three[\'"]\s*;?', '', src)

        exp = re.search(r'export\s*\{([^}]*)\}\s*;?\s*$', src)
        if not exp:
            raise SystemExit(fname + ': 结尾找不到 export')
        exported = [p.strip() for p in exp.group(1).split(',') if p.strip()]
        src = src[:exp.start()]
        if 'import ' in src or '\nexport ' in src:
            raise SystemExit(fname + ': 还残留模块语法')

        chunks.append(
            '  // ---- ' + fname + ' ----\n'
            '  Object.assign(__A, (function(){\n'
            '    const {' + ','.join(names) + '} = THREE;\n'
            + src + '\n'
            '    return {' + ','.join(exported) + '};\n'
            '  })());'
        )
        print('addon %-24s imports=%2d exports=%s' % (fname, len(names), exported))

    out = [
        '/* =============================================================================',
        '   vendor 段：three.js r169 + OrbitControls / CSS2DRenderer / RoomEnvironment /',
        '   RoundedBoxGeometry。由 tools/bundle_vendor.py 从官方 ESM 源码生成，',
        '   import/export 已全部摊平，没有任何网络请求，可以直接 file:// 打开。',
        '   —— 下面这坨是压缩过的第三方代码，不要手改 ——',
        '   ============================================================================= */',
        body.rstrip(),
        three_ns,
        'const __A = {};',
        '{',
        '\n'.join(chunks),
        '}',
        'const { OrbitControls, CSS2DRenderer, CSS2DObject, RoomEnvironment, RoundedBoxGeometry } = __A;',
        MARKER,
    ]
    text = '\n'.join(out) + '\n'
    io.open(out_path, 'w', encoding='utf-8', newline='\n').write(text)
    print('\nwrote %s  (%.0f KB)' % (out_path, len(text.encode('utf-8')) / 1024))
    return 0


if __name__ == '__main__':
    sys.exit(main())
