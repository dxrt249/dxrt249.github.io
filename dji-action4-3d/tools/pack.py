#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把本目录打成一个带根目录的 zip，输出到上级目录。

用法:
    python tools/pack.py

产物: ../dji-action4-3d-final.zip
"""
import os
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)              # dji-action4-3d/
NAME = os.path.basename(ROOT)             # dji-action4-3d
OUT = os.path.join(os.path.dirname(ROOT), NAME + '-final.zip')


def main():
    if os.path.exists(OUT):
        os.remove(OUT)
    count = 0
    total = 0
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for dirpath, dirnames, filenames in os.walk(ROOT):
            dirnames.sort()
            rel = os.path.relpath(dirpath, os.path.dirname(ROOT)).replace(os.sep, '/')
            z.write(dirpath, rel + '/')
            for fn in sorted(filenames):
                p = os.path.join(dirpath, fn)
                z.write(p, rel + '/' + fn)
                count += 1
                total += os.path.getsize(p)
    print('%d files, raw %.2f MB -> %s (%.2f MB)'
          % (count, total / 1048576, OUT, os.path.getsize(OUT) / 1048576))
    with zipfile.ZipFile(OUT) as z:
        bad = z.testzip()
        print('integrity:', 'OK' if bad is None else 'BROKEN ' + bad)


if __name__ == '__main__':
    main()
