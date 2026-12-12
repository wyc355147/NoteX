#!/usr/bin/env bash
# @file build.sh
# @description 便捷构建入口：无参数时执行 assembleDebug，可传入任意 Gradle 任务。
# @version 1.0.1
set -euo pipefail
cd "$(dirname "$0")"
# 无参数时补上默认任务，避免裸跑 gradlew 只打印帮助信息。
if [ "$#" -eq 0 ]; then
  set -- assembleDebug
fi
exec ./gradlew --no-daemon "$@"
