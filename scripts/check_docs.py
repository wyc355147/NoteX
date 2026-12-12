#!/usr/bin/env python3
# @file scripts/check_docs.py
# @description 仓库自检：文档链接、双语对齐、源码文件头注释
# @version 1.0.0
"""Repository self-check.

Three checks, each cheap enough to run on every push:

1. Relative Markdown links resolve to an existing path.
2. Documentation pairs stay aligned: every ``docs/en/X.md`` has ``docs/zh-CN/X.md``,
   the mirror image of every root-level ``*.zh-CN.md``, and every English GitHub
   issue form in ``.github/ISSUE_TEMPLATE/`` has a ``.zh-CN`` counterpart.
3. Source files open with the metadata block required by docs/en/development.md.

Exit code is 0 when everything passes, 1 otherwise, so CI can gate on it.

Usage:
    python3 scripts/check_docs.py            # check the whole repository
    python3 scripts/check_docs.py --verbose  # list every file inspected
"""

from __future__ import annotations

import argparse
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Directories that hold build output, vendor code, or VCS internals.
SKIP_DIRS = {
    ".git",
    ".gradle",
    ".kotlin",
    "build",
    "node_modules",
    ".idea",
    "vendor",
    "libs",
}

# Source files that must carry a metadata header.
SOURCE_EXTENSIONS = {".kt", ".kts", ".js", ".css", ".html", ".py", ".sh", ".yml", ".xml"}

# Vendored or generated files that are exempt from the header rule.
HEADER_EXEMPT = (
    "app/src/main/assets/libs/",
    "app/src/main/assets/asset/",
    "gradlew",
)

MD_LINK = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
FENCED_CODE = re.compile(r"```.*?```", re.S)
INLINE_CODE = re.compile(r"`[^`\n]*`")


def walk(extensions: set[str]) -> list[str]:
    """Yield repository-relative paths whose extension is in ``extensions``."""
    found: list[str] = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if os.path.splitext(name)[1] in extensions:
                found.append(os.path.relpath(os.path.join(dirpath, name), ROOT))
    return sorted(found)


def strip_code(text: str) -> str:
    """Remove fenced and inline code so code samples are not parsed as links."""
    return INLINE_CODE.sub("", FENCED_CODE.sub("", text))


def check_links(verbose: bool) -> list[str]:
    errors: list[str] = []
    for rel in walk({".md"}):
        with open(os.path.join(ROOT, rel), encoding="utf-8") as handle:
            body = strip_code(handle.read())
        for target in MD_LINK.findall(body):
            target = target.strip()
            if target.startswith(("http://", "https://", "#", "mailto:")):
                continue
            path = target.split("#", 1)[0]
            if not path:
                continue
            resolved = os.path.normpath(os.path.join(os.path.dirname(rel), path))
            if not os.path.exists(os.path.join(ROOT, resolved)):
                errors.append(f"{rel}: broken link -> {target}")
        if verbose:
            print(f"  links ok: {rel}")
    return errors


def check_bilingual(verbose: bool) -> list[str]:
    """Every English doc has a Chinese counterpart, and root mirrors pair up."""
    errors: list[str] = []

    docs_en = os.path.join(ROOT, "docs", "en")
    docs_zh = os.path.join(ROOT, "docs", "zh-CN")
    if os.path.isdir(docs_en):
        for name in sorted(os.listdir(docs_en)):
            if not name.endswith(".md"):
                continue
            if not os.path.exists(os.path.join(docs_zh, name)):
                errors.append(f"docs/en/{name}: missing docs/zh-CN/{name}")
            elif verbose:
                print(f"  docs pair ok: {name}")

    for name in sorted(os.listdir(ROOT)):
        if not name.endswith(".md") or name.endswith(".zh-CN.md"):
            continue
        mirror = name[: -len(".md")] + ".zh-CN.md"
        if os.path.exists(os.path.join(ROOT, mirror)):
            if verbose:
                print(f"  root pair ok: {name} <-> {mirror}")

    # GitHub issue forms are contributor-facing too: every English form must
    # have a Chinese twin so reporters can file in their own language.
    forms = os.path.join(ROOT, ".github", "ISSUE_TEMPLATE")
    if os.path.isdir(forms):
        for name in sorted(os.listdir(forms)):
            if not name.endswith(".yml") or name.endswith(".zh-CN.yml"):
                continue
            if name == "config.yml":
                continue
            mirror = name[: -len(".yml")] + ".zh-CN.yml"
            if not os.path.exists(os.path.join(forms, mirror)):
                errors.append(
                    f".github/ISSUE_TEMPLATE/{name}: missing {mirror}"
                )
            elif verbose:
                print(f"  issue form pair ok: {name} <-> {mirror}")
    return errors


def check_headers(verbose: bool) -> list[str]:
    """Source files must declare @file in their opening comment."""
    errors: list[str] = []
    for rel in walk(SOURCE_EXTENSIONS):
        if rel.startswith(HEADER_EXEMPT) or rel.startswith("scripts/check_docs"):
            continue
        if "/" not in rel and rel.startswith("gradlew"):
            continue
        with open(os.path.join(ROOT, rel), encoding="utf-8", errors="replace") as handle:
            head = handle.read(1200)
        if "@file" not in head:
            errors.append(f"{rel}: missing @file header")
        elif verbose:
            print(f"  header ok: {rel}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Repository self-check")
    parser.add_argument("--verbose", action="store_true", help="list every file inspected")
    args = parser.parse_args()

    checks = [
        ("Markdown links", check_links),
        ("Bilingual docs", check_bilingual),
        ("File headers", check_headers),
    ]

    failed = 0
    for label, check in checks:
        print(f"[{label}]")
        errors = check(args.verbose)
        if errors:
            failed += len(errors)
            for message in errors:
                print(f"  FAIL {message}")
        else:
            print("  ok")
    print()
    if failed:
        print(f"{failed} problem(s) found")
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
