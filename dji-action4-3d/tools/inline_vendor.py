#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 vendor.bundle.js 重新内联进 HTML（就地替换旧的 vendor 段）。

用法:
    python inline_vendor.py <目标 html> <vendor.bundle.js>

替换范围：从 `<script type="module">` 下一行，到 `vendor 段结束` 那行标记的末尾。
所以应用代码（标记之后的部分）会原样保留 —— 只在升级 three.js 时用。
"""
import io
import sys

MARKER = 'vendor 段结束'
TAG = '<script type="module">\n'


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    html_path, vendor_path = sys.argv[1], sys.argv[2]

    html = io.open(html_path, encoding='utf-8').read()
    vendor = io.open(vendor_path, encoding='utf-8').read()

    if html.count(TAG) != 1:
        raise SystemExit('找不到唯一的 <script type="module">')
    start = html.index(TAG) + len(TAG)

    midx = html.index(MARKER)
    if midx < start:
        raise SystemExit('vendor 段结束标记不在 module script 里')
    end = html.index('\n', midx) + 1

    new = html[:start] + vendor + html[end:]
    io.open(html_path, 'w', encoding='utf-8', newline='\n').write(new)
    print('replaced vendor section: %d -> %d bytes'
          % (len(html.encode('utf-8')), len(new.encode('utf-8'))))
    return 0


if __name__ == '__main__':
    sys.exit(main())
