#!/usr/bin/env bash
# @file build.sh
# @description 便捷构建入口：默认 assembleDebug；可传入任意 Gradle 任务。
# @version 1.0.0
set -euo pipefail
cd "$(dirname "$0")"
exec ./gradlew --no-daemon "$@"
