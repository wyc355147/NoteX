#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
* @file       scripts/i18n_build.py
* @description 从 i18n/*.json 生成 assets/i18n/*.js 语言包，并校验覆盖率与键一致性
* @version     2.0.0
"""
# @region 模块说明
# 译文以 JSON 为唯一事实来源(便于审阅、diff、外部工具校验),
# 但运行时不能读 JSON——应用完全离线运行(file:// 协议),
# 运行时 fetch/XHR 读取 JSON 在部分 WebView 下会被 CORS 拦截,
# 且异步加载会让首帧出现"先中文后外文"的闪变。
# 因此构建期把 JSON 编译成普通 <script>,同步提供 window.__NOTEX_LOCALES__。
#
# 支持 4 个译文语言包:en / ja / ru / zh-TW。zh-CN 是基线(key 即中文原文),
# 不需要语言包。所有译文包的 key 集合必须与 en.json 完全一致:
# 少一个 key -> 该语言回退中文;多一个 key -> 人工失误,一律视为错误。
#
# 用法:
#   python3 scripts/i18n_build.py            # 生成语言包 + 覆盖率报告
#   python3 scripts/i18n_build.py --check    # 只校验,不写文件(CI 用)
# @endregion
import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
I18N_DIR = os.path.join(ROOT, "i18n")
OUT_DIR = os.path.join(ROOT, "app", "src", "main", "assets", "i18n")
ASSETS = os.path.join(ROOT, "app", "src", "main", "assets")

# 基线 zh-CN 无语言包;其余 4 个语言包的 (JSON 源, JS 输出, 自称) 三元组
LOCALES = {
    "en": ("en.json", "en.js", "English"),
    "ja": ("ja.json", "ja.js", "日本語"),
    "ru": ("ru.json", "ru.js", "Русский"),
    "zh-TW": ("zh-TW.json", "zh-TW.js", "繁體中文"),
}
BASE_JSON = "en.json"  # key 集合的权威来源

# @region 源码扫描
# 与 scripts/i18n_audit.py 共用同一套"去注释"与"取字面量"策略,
# 但目的不同:审计脚本统计的是"写死的中文有多少条",
# 这里统计的是"渲染后真正会显示成文本的中文片段有没有译文"。
# 因此额外按 HTML 标签与 JS 拼接点把长字面量切碎——
# '...<div class="lab">主题模式</div>...' 里的"主题模式"才是文本节点,
# 整串拿去查表永远不会命中。
def _strip_js(text):
    text = re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", "", m.group(0)), text, flags=re.S)
    text = re.sub(r"^\s*//.*$", "", text, flags=re.M)
    return text


def _strip_html(text):
    out = []
    i = 0
    while True:
        a = text.find("<!--", i)
        if a < 0:
            out.append(text[i:])
            break
        out.append(text[i:a])
        b = text.find("-->", a)
        if b < 0:
            break
        out.append(re.sub(r"[^\n]", "", text[a : b + 3]))
        i = b + 3
    return "".join(out)


LITERAL = re.compile(r"'((?:[^'\\\n]|\\.){1,400})'|\"((?:[^\"\\\n]|\\.){1,400})\"")
# 切分点:HTML 标签、模板占位、字符串拼接。
# 标签整体切开后,标签内的属性值还得单独捞回来——
# title / placeholder / aria-label 的取值同样要翻译,
# 只是它们走的是属性通道(见 i18nDom.js 的 _localizeAttrs),
# 所以这里要把 ="..." 里的内容也切出来当候选片段。
SPLIT = re.compile(
    r'<[^>]*>|\$\{[^}]*\}|\+\s*[A-Za-z_$][\w$.\[\]\'"]*\s*\+'
    r'|=(?:\'[^\'\n]*\'|"[^"\n]*")'
)
# 只有中文原文(基线)片段需要检查译文覆盖;
# 日文假名/俄文西里尔字母如果出现在这里,说明是语言包自身的文案,不参与扫描。
CJK = re.compile(r"[\u4e00-\u9fff]")
# JS 字符串字面量里的转义在运行时才会还原成真实字符,
# 而文本节点查表用的是还原后的内容(真实换行、真实引号)。
# 不还原就会拿 '\n' 两个字符去比对 en.json 里的换行,永远不命中。
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", "'": "'", '"': '"', "`": "`", "0": "\0"}


def _unescape_js(s):
    out = []
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch != "\\" or i + 1 >= n:
            out.append(ch)
            i += 1
            continue
        nxt = s[i + 1]
        if nxt in _ESCAPES:
            out.append(_ESCAPES[nxt])
            i += 2
            continue
        if nxt == "u" and i + 5 < n:
            try:
                out.append(chr(int(s[i + 2 : i + 6], 16)))
                i += 6
                continue
            except ValueError:
                pass
        if nxt == "x" and i + 3 < n:
            try:
                out.append(chr(int(s[i + 2 : i + 4], 16)))
                i += 4
                continue
            except ValueError:
                pass
        # 未知转义:保留反斜杠本身,与 JS 行为一致
        out.append(ch)
        i += 1
    return "".join(out)


# 明显不是界面文案的片段:代码、正则、模板语法
NOISE = re.compile(
    r"[{};]|=>|\bfunction\b|\breturn\b|\\u[0-9a-f]{4}|^\^|\[\^"
    # 表格语法与属性切分残留:片段里出现 | 或 '">' 说明它跨了标签/表格边界,
    # 不是单一文本节点,查表不可能命中,列进报告只会制造噪声
    r'|\||">'
)


def iter_source_files():
    for base, dirs, files in os.walk(ASSETS):
        # libs/ 是第三方代码,asset/ 是图片,mails/ 是邮件模板正文,
        # i18n/ 是本脚本自己生成的产物——扫描它会把自己的译文
        # 当成"源码里未覆盖的中文"重复计入,导致覆盖率虚降
        dirs[:] = [d for d in dirs if d not in ("libs", "asset", "mails", "i18n")]
        for name in files:
            if name.endswith(".js") or name.endswith(".html"):
                yield os.path.join(base, name)


def collect_fragments():
    frags = set()
    for path in iter_source_files():
        # 协议正文(js/resources/agreements.js)是法律文本,由常量按语言直接提供,
        # 语言版本不进入 i18n 短语表;扫描它会把 zh-TW/ja/ru 正文里的汉字
        # 当成"未翻译的界面片段"重复计入。文件级跳过。
        if os.path.basename(path) == 'agreements.js':
            continue
        try:
            raw = open(path, encoding="utf-8").read()
        except (OSError, UnicodeDecodeError):
            continue
        text = _strip_html(_strip_js(raw)) if path.endswith(".html") else _strip_js(raw)
        for m in LITERAL.finditer(text):
            s = m.group(1) if m.group(1) is not None else m.group(2)
            s = _unescape_js(s)
            if not CJK.search(s):
                continue
            for piece in SPLIT.split(s):
                p = piece.strip()
                if not p or not CJK.search(p) or len(p) > 90:
                    continue
                if NOISE.search(p):
                    continue
                frags.add(p)
    return frags


# @endregion
# @region 语言包生成
def header(locale, name, src):
    return (
        "/*\n"
        "* @file       i18n/" + locale + ".js\n"
        "* @description " + name + " locale pack (generated from i18n/" + src + ", do not edit by hand)\n"
        "* @version     2.0.0\n"
        "*/\n"
        "/* 本文件由 scripts/i18n_build.py 从 i18n/" + src + " 生成,请勿手工编辑。\n"
        "   修改译文请改 i18n/" + src + " 后重新运行:python3 scripts/i18n_build.py\n"
        "\n"
        "   为什么用 .js 而不是 .json:\n"
        "   - 应用完全离线运行(assets 内,file:// 协议),\n"
        "     运行时 fetch/XHR 读取 JSON 在部分 WebView 下会被 CORS 拦截;\n"
        "   - <script> 同步执行,语言包在 js/core/i18n.js 之前就绪,\n"
        "     启动路径不需要等待异步资源,避免\"先渲染中文再闪成外文\";\n"
        "   - 体积代价可忽略,本地读取无网络开销。\n"
        "\n"
        "   键就是中文原文(gettext msgid 方案),见 js/core/i18n.js 的说明。 */\n"
        "'use strict';\n"
        "(function(){\n"
        "var L="
    )


def render_js(table, locale, name, src):
    # JSON 对象本身就是合法的 JS 表达式,直接赋值给 L;
    # 绝不能再用双引号包裹——JSON 以 { 开头、内部有 ",
    # 包进字符串会在第一个键的引号处提前截断(历史缺陷)。
    body = json.dumps(table, ensure_ascii=False, separators=(",", ":"), sort_keys=False)
    # </ 在 HTML <script> 内会被解析器当成结束标签的起点,转义成 <\/ 保持语义不变
    body = body.replace("</", "<\\/")
    return (
        header(locale, name, src)
        + body
        + ";\n"
        + "if(typeof window!=='undefined'){\n"
        + "window.__NOTEX_LOCALES__=window.__NOTEX_LOCALES__||{};\n"
        + "window.__NOTEX_LOCALES__[" + json.dumps(locale) + "]=L;\n"
        + "}\n"
        + "})();\n"
    )


# @endregion
# @region 校验
# 各语言译文里允许出现的"源语言字符"白名单:
# - en:纯拉丁,不应含中日韩文字;
# - ja:日文假名/汉字是正常译文(注意日文里保留汉字是常态,不能简单禁止 CJK),
#   但不应含西里尔字母;
# - ru:西里尔字母正常,不应含日文假名;
# - zh-TW:繁体中文,允许 CJK,但不应含平假名/片假名(那是日文译文误入)。
KANA = re.compile(r"[\u3040-\u30ff]")
CYRILLIC = re.compile(r"[\u0400-\u04ff]")


def validate(locale, table):
    errors = []
    for k, v in table.items():
        if not isinstance(k, str) or not k.strip():
            errors.append("空键: %r" % (k,))
            continue
        if not isinstance(v, str):
            errors.append("非字符串译文: %r -> %r" % (k, v))
            continue
        if not v.strip():
            errors.append("空译文: %r" % (k,))
        if locale == "en" and CJK.search(v):
            errors.append("英文译文含中文: %r -> %r" % (k, v))
        if locale == "ru" and KANA.search(v):
            errors.append("俄文译文含日文假名: %r -> %r" % (k, v))
        if locale == "zh-TW" and KANA.search(v):
            errors.append("繁中译文含日文假名: %r -> %r" % (k, v))
        if locale in ("en", "zh-TW") and CYRILLIC.search(v):
            errors.append("%s 译文含西里尔字母: %r -> %r" % (locale, k, v))
    return errors


def check_keys(base, table, locale):
    """译文 key 集合必须与基线 en.json 完全一致。"""
    errors = []
    if len(table) != len(base):
        errors.append("%s key 数 %d != 基线 %d" % (locale, len(table), len(base)))
    missing = sorted(set(base) - set(table))
    extra = sorted(set(table) - set(base))
    if missing:
        errors.append("%s 缺失 %d 个 key: %s" % (locale, len(missing), missing[:10]))
    if extra:
        errors.append("%s 多余 %d 个 key: %s" % (locale, len(extra), extra[:10]))
    # 占位符集合必须与原文一致:漏掉 {n} 会让运行时显示未替换的占位符
    ph = re.compile(r"\{\w+\}")
    for k in set(base) & set(table):
        a = ph.findall(str(base[k]))
        b = ph.findall(str(table[k]))
        if sorted(a) != sorted(b):
            errors.append("%s 占位符不一致: %r 原文%s 译文%s" % (locale, k, a, b))
    return errors


# @endregion
def main():
    ap = argparse.ArgumentParser(description="Build locale packs and report coverage.")
    ap.add_argument("--check", action="store_true", help="只校验，不写文件")
    args = ap.parse_args()

    base_path = os.path.join(I18N_DIR, BASE_JSON)
    if not os.path.exists(base_path):
        print("FAIL: 缺少 %s" % base_path)
        return 1
    base = json.load(open(base_path, encoding="utf-8"))

    tables = {}
    failed = False
    for loc, (src_name, out_name, name) in LOCALES.items():
        src = os.path.join(I18N_DIR, src_name)
        if not os.path.exists(src):
            print("FAIL: 缺少 %s" % src)
            failed = True
            continue
        table = json.load(open(src, encoding="utf-8"))
        tables[loc] = (table, out_name, name)
        errs = validate(loc, table) + check_keys(base, table, loc)
        if errs:
            failed = True
            print("FAIL: i18n/%s 校验未通过（%d 项）" % (src_name, len(errs)))
            for e in errs[:20]:
                print("  -", e)
        else:
            print("OK: i18n/%s 结构合法，%d 条译文，key 与基线一致" % (src_name, len(table)))
    if failed:
        return 1

    frags = collect_fragments()
    missing = sorted(f for f in frags if f not in base)
    covered = len(frags) - len(missing)
    rate = (covered / len(frags) * 100) if frags else 100.0
    print("覆盖率: %d/%d 渲染片段 (%.1f%%)" % (covered, len(frags), rate))
    if missing:
        print("未覆盖 %d 条（各语言界面会回退中文）:" % len(missing))
        for m in missing[:40]:
            print("  -", m)
        if len(missing) > 40:
            print("  ... 其余 %d 条" % (len(missing) - 40))

    if args.check:
        # CI 阈值:覆盖率低于 95% 视为失败,防止新增硬编码文案导致倒退
        return 0 if rate >= 95.0 else 1

    os.makedirs(OUT_DIR, exist_ok=True)
    for loc, (table, out_name, name) in tables.items():
        out = os.path.join(OUT_DIR, out_name)
        open(out, "w", encoding="utf-8").write(render_js(table, loc, name, LOCALES[loc][0]))
        print("OK: 已生成 %s (%d 字节)" % (os.path.relpath(out, ROOT), os.path.getsize(out)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
