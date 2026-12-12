#!/usr/bin/env python3
# @file scripts/i18n_audit.py
# @description 文案国际化审计：统计仍写死在源码里的中文文案，输出按文件分组的清单
# @version 1.0.0
"""国际化覆盖率审计。

为什么需要它：文案迁移是长期工程，靠人眼无法回答"还剩多少没迁"。
本脚本以"源码里还存在多少中文字符串字面量"为度量，把未迁移量变成可跟踪的数字，
并让 CI 在覆盖率倒退时失败——否则新增功能会悄悄把写死文案重新堆回来。

判定范围刻意保守：只统计**看起来是 UI 文案**的中文字面量，跳过注释、
正则、localeCompare 的语言参数、以及明显是数据/日志的字符串。
宁可少报也不多报——多报会让人习惯性忽略报告，审计就失效了。

用法：
    python3 scripts/i18n_audit.py            # 打印清单与汇总
    python3 scripts/i18n_audit.py --limit 0  # 打印全部
    python3 scripts/i18n_audit.py --check    # CI 模式：超出基线阈值则失败
"""
import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'app', 'src', 'main', 'assets')
BASELINE = os.path.join(ROOT, 'scripts', 'i18n_baseline.json')

# 这些目录不是应用源码：第三方库、字体、语言包本身
SKIP_DIRS = {
    'libs', 'asset', 'i18n', 'mails',
}
CJK = re.compile(r'[\u4e00-\u9fff]')
# 单引号或双引号字符串字面量，不含换行与未转义引号
LITERAL = re.compile(r"'((?:[^'\\\n]|\\.)*)'|\"((?:[^\"\\\n]|\\.)*)\"")
LINE_COMMENT = re.compile(r'//.*$')
BLOCK_COMMENT = re.compile(r'/\*.*?\*/', re.S)


def strip_comments(src: str) -> str:
    """去掉注释但保留行号：把注释替换成等长空白。"""
    out = []
    i = 0
    n = len(src)
    while i < n:
        two = src[i:i + 2]
        if two == '/*':
            end = src.find('*/', i + 2)
            end = n if end < 0 else end + 2
            out.append(re.sub(r'[^\n]', ' ', src[i:end]))
            i = end
        elif two == '//':
            end = src.find('\n', i)
            end = n if end < 0 else end
            out.append(' ' * (end - i))
            i = end
        elif src[i] in '\'"':
            quote = src[i]
            j = i + 1
            while j < n:
                if src[j] == '\\':
                    j += 2
                    continue
                if src[j] == quote or src[j] == '\n':
                    break
                j += 1
            out.append(src[i:j + 1])
            i = j + 1
        else:
            out.append(src[i])
            i += 1
    return ''.join(out)


def is_ui_copy(text: str) -> bool:
    """粗筛：含中文且不是明显的非文案（正则片段、语言代码）。"""
    if not CJK.search(text):
        return False
    # 纯中文语言代码/排序参数
    if text in ('zh', 'zh-CN', 'zh-Hans-CN', 'zh-Hans', 'zh-Hant'):
        return False
    # 正则片段（含反斜杠转义或正则元字符密集）
    if re.search(r'\\[dDsSwWb]|\[\^|\\u[0-9a-fA-F]{4}', text):
        return False
    return True


def scan_file(path: str):
    try:
        with open(path, encoding='utf-8') as f:
            src = f.read()
    except (UnicodeDecodeError, OSError):
        return []
    clean = strip_comments(src)
    hits = []
    for lineno, line in enumerate(clean.split('\n'), 1):
        for m in LITERAL.finditer(line):
            text = m.group(1) if m.group(1) is not None else m.group(2)
            if text and is_ui_copy(text):
                hits.append((lineno, text))
    return hits


def walk():
    for base, dirs, files in os.walk(ASSETS):
        rel_base = os.path.relpath(base, ASSETS)
        parts = [] if rel_base == '.' else rel_base.split(os.sep)
        if any(p in SKIP_DIRS for p in parts):
            continue
        for name in sorted(files):
            if name.endswith(('.js', '.html')):
                yield os.path.join(base, name)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=40, help='每文件最多列出多少条（0 = 全部）')
    ap.add_argument('--check', action='store_true', help='CI 模式：超过基线则失败')
    ap.add_argument('--update', action='store_true', help='用当前扫描结果刷新基线快照（文案入包后运行）')
    args = ap.parse_args()

    per_file = {}
    total = 0
    for path in walk():
        hits = scan_file(path)
        if hits:
            rel = os.path.relpath(path, ROOT)
            per_file[rel] = hits
            total += len(hits)

    ordered = sorted(per_file.items(), key=lambda kv: (-len(kv[1]), kv[0]))

    if args.update:
        data = {
            'total': total,
            'files': len(per_file),
            'note': '中文原文即源码字面量（运行时由 i18nDom 查表翻译）；覆盖率由 i18n_build.py --check 把关，此处只防新增文案漏进语言包',
        }
        with open(BASELINE, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
            f.write('\n')
        print(f'i18n audit: baseline updated -> {total} strings / {len(per_file)} files')
        return 0

    if args.check:
        baseline = {}
        if os.path.exists(BASELINE):
            with open(BASELINE, encoding='utf-8') as f:
                baseline = json.load(f)
        allowed = baseline.get('total', total)
        print(f'i18n audit: {total} hard-coded strings (baseline {allowed})')
        if total > allowed:
            print('FAIL: hard-coded UI copy increased. Move new strings into the locale files.')
            return 1
        print('ok')
        return 0

    for rel, hits in ordered:
        print(f'\n{rel}  ({len(hits)})')
        shown = hits if args.limit == 0 else hits[:args.limit]
        for lineno, text in shown:
            print(f'  {lineno:>5}  {text}')
        if args.limit and len(hits) > args.limit:
            print(f'  … {len(hits) - args.limit} more')

    print(f'\nfiles with hard-coded copy: {len(per_file)}')
    print(f'total hard-coded strings:   {total}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
