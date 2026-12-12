#!/usr/bin/env python3
# @file scripts/check_native_i18n.py
# @description 原生层国际化自检：禁止 Kotlin 代码硬编码中文，并保证 values / values-en 字符串键一一对应
# @version 1.0.0
"""原生层（Android）国际化守护。

Web 层的中文由 `scripts/i18n_audit.py` 盯着；本脚本负责它的另一半——Kotlin 与
`res/values*` 资源：

1. **无硬编码用户文案**：扫描 `app/src/main/java/**/*.kt`，剥掉注释后不允许出现
   中文字符串字面量（技术性日志/注释不算，因为它们不面向用户）；
2. **双语键对齐**：`res/values/strings.xml`（中文默认）与 `res/values-en/strings.xml`
   （英文）的 `<string name>` 集合必须完全一致，防止英文环境缺 key 时崩到默认中文。

CI 中以 `--check` 运行；本地直接运行可查看报告。
"""
from __future__ import annotations

import argparse
import glob
import os
import re
import sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KT_GLOB = os.path.join(ROOT, "app/src/main/java/**/*.kt")
RES_ZH = os.path.join(ROOT, "app/src/main/res/values/strings.xml")
RES_EN = os.path.join(ROOT, "app/src/main/res/values-en/strings.xml")

CJK = re.compile(r"[\u4e00-\u9fff]")


def scan_hardcoded_cn() -> list[tuple[str, int, str]]:
    """返回 (文件相对路径, 行号, 字面量) 列表。"""
    bad = []
    for path in glob.glob(KT_GLOB, recursive=True):
        text = open(path, encoding="utf-8").read()
        # 去掉 // 行注释与 /* */ 块注释，避免把说明性中文误判为 UI 文案
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
        text = re.sub(r"//[^\n]*", "", text)
        for m in re.finditer(r'"((?:[^"\\\n]|\\.)*)"', text):
            if CJK.search(m.group(1)):
                line = text.count("\n", 0, m.start()) + 1
                bad.append((os.path.relpath(path, ROOT), line, m.group(1)))
    return bad


def string_keys(path: str) -> set[str]:
    """读取 strings.xml 中所有 <string name>，重复 name 视为错误。"""
    root = ET.parse(path).getroot()
    names = [e.get("name") for e in root.findall("string") if e.get("name")]
    if len(names) != len(set(names)):
        dup = {n for n in names if names.count(n) > 1}
        raise ValueError(f"duplicate string names in {path}: {sorted(dup)}")
    return set(names)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="CI 模式：失败返回非 0")
    args = ap.parse_args()

    ok = True
    bad = scan_hardcoded_cn()
    if bad:
        ok = False
        print("[FAIL] hard-coded Chinese literals in Kotlin source:")
        for path, line, lit in bad:
            print(f"  {path}:{line}: {lit!r}")
    else:
        print("[ok] no hard-coded Chinese literals in Kotlin source")

    try:
        zh = string_keys(RES_ZH)
        en = string_keys(RES_EN)
        missing_en = sorted(zh - en)
        extra_en = sorted(en - zh)
        if missing_en or extra_en:
            ok = False
            if missing_en:
                print(f"[FAIL] keys missing from values-en: {missing_en}")
            if extra_en:
                print(f"[FAIL] keys only in values-en: {extra_en}")
        else:
            print(f"[ok] values/values-en string keys aligned ({len(zh)} keys)")
    except Exception as e:
        ok = False
        print(f"[FAIL] string resource check: {e}")

    if args.check and not ok:
        return 1
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
