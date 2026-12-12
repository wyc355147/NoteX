#!/usr/bin/env python3
# @file scripts/export_release_repo.py
# @description 从本地工作仓库导出纯净的 GitHub 发布仓库副本（单一事实源，生成物不手工维护）
# @version 1.0.0
"""本地工作仓库 → GitHub 发布仓库 导出器。

为什么需要它
------------
本项目有两套仓库形态，职责不同：

* **本地工作仓库**（当前目录）：日常开发用，允许存在本机路径、临时脚本、分析产物、
  历史实验分支等"过程性内容"。它追求的是开发效率，不是对外观感。
* **GitHub 发布仓库**（导出目标）：给外部贡献者与用户看的门面。它必须干净、克制、标准，
  只包含Source of truth 的子集：源码、双语文档、构建脚本、CI、许可证。

如果手工维护两份，必然漂移：修了本地忘记同步到发布、发布里混进本机路径。
本脚本把"发布仓库"降级为**单向生成物**：每次发布从头复制一遍，规则集中在
`RELEASE_INCLUDE` / `RELEASE_EXCLUDE` 两个清单里。发布仓库不 accept 手工修改，
所有改动先落到本地工作仓库，再重新导出。

用法
----
    python3 scripts/export_release_repo.py --out /path/to/note-x-github
    python3 scripts/export_release_repo.py --out /path/to/note-x-github --verify

`--verify` 在导出后重跑仓库自检（链接/双语/文件头 + i18n 覆盖率 + 审计基线），
确保发布副本与本地工作仓库一样健康。
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 白名单：发布仓库里允许出现的一级条目。
# 采用白名单而非黑名单，新增本机产物不会意外混进发布仓库。
RELEASE_INCLUDE = (
    ".editorconfig",
    ".gitattributes",
    ".github",
    ".gitignore",
    "LICENSE",
    "README.md",
    "README.zh-CN.md",
    "CHANGELOG.md",
    "CHANGELOG.zh-CN.md",
    "CONTRIBUTING.md",
    "CONTRIBUTING.zh-CN.md",
    "CODE_OF_CONDUCT.md",
    "CODE_OF_CONDUCT.zh-CN.md",
    "SECURITY.md",
    "SECURITY.zh-CN.md",
    "build.gradle.kts",
    "build.sh",
    "gradle.properties",
    "gradle",
    "gradlew",
    "gradlew.bat",
    "settings.gradle.kts",
    "app",
    "docs",
    "i18n",
    "scripts",
)

# 黑名单：即使在白名单目录内，这些相对路径也不进入发布仓库。
# 忽略规则：构建产物、缓存、本机配置、内部工作痕迹。
# 注意：app/src/main/assets/asset（字体/图标）是运行时必需资源，CSS 与 webapp.json
# 直接引用，克隆后必须能独立构建出可用 APK，因此**不**排除。
RELEASE_EXCLUDE = (
    "app/build",
    "i18n/baseline-zh.json",              # 内部基线，如存在
    "scripts/__pycache__",
    "scripts/tests",
    "local.properties",
    "gradle-local.properties",
)

# 这些后缀在任何位置都不进入发布仓库。
EXCLUDE_SUFFIXES = (".pyc", ".pyo", ".log", ".tmp", ".swp", ".idsig", ".apk", ".aab")


def should_exclude(rel: str) -> bool:
    """按相对路径判断是否排除。"""
    parts = rel.replace(os.sep, "/").split("/")
    if any(part == "__pycache__" for part in parts):
        return True
    for pattern in RELEASE_EXCLUDE:
        pattern = pattern.replace("/", os.sep)
        if rel == pattern or rel.startswith(pattern + os.sep):
            return True
    return rel.endswith(EXCLUDE_SUFFIXES)


def copy_tree(src: str, dst: str) -> int:
    """复制单个白名单条目，跳过黑名单与垃圾后缀。返回复制的文件数。"""
    count = 0
    if os.path.isfile(src):
        if not should_exclude(os.path.basename(src)):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            count += 1
        return count

    for base, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if not should_exclude(os.path.relpath(os.path.join(base, d), ROOT))]
        for name in files:
            s = os.path.join(base, name)
            rel = os.path.relpath(s, ROOT)
            if should_exclude(rel):
                continue
            d = os.path.join(dst, os.path.relpath(s, src))
            os.makedirs(os.path.dirname(d), exist_ok=True)
            shutil.copy2(s, d)
            count += 1
    return count


def export(out: str) -> int:
    """把本地工作仓库导出到 out 目录。out 必须为空或不存在。"""
    out = os.path.abspath(out)
    if os.path.exists(out) and os.listdir(out):
        print(f"FAIL: output directory is not empty: {out}")
        return 1
    os.makedirs(out, exist_ok=True)
    total = 0
    for name in RELEASE_INCLUDE:
        src = os.path.join(ROOT, name)
        if not os.path.exists(src):
            print(f"WARN: missing include target, skipped: {name}")
            continue
        total += copy_tree(src, os.path.join(out, name))
    print(f"Exported {total} files to {out}")
    return 0


def verify(out: str) -> int:
    """在导出副本上跑与 CI 相同的自检。"""
    out = os.path.abspath(out)
    checks = [
        ("docs + headers", [sys.executable, os.path.join(out, "scripts/check_docs.py")]),
        ("i18n coverage", [sys.executable, os.path.join(out, "scripts/i18n_build.py"), "--check"]),
        ("i18n audit", [sys.executable, os.path.join(out, "scripts/i18n_audit.py"), "--check"]),
        ("native i18n", [sys.executable, os.path.join(out, "scripts/check_native_i18n.py"), "--check"]),
    ]
    for label, cmd in checks:
        print(f"\n[verify] {label}")
        r = subprocess.run(cmd, cwd=out)
        if r.returncode != 0:
            print(f"FAIL: {label} failed with exit {r.returncode}")
            return 1
    print("\nAll release-repo checks passed.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="发布仓库输出目录（必须为空或不存在）")
    ap.add_argument("--verify", action="store_true", help="导出后重跑自检")
    args = ap.parse_args()
    rc = export(args.out)
    if rc != 0:
        return rc
    if args.verify:
        return verify(args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
