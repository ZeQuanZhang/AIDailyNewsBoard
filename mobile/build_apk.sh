#!/usr/bin/env bash
# 一键编译前端产物、同步 Capacitor Android 资源并打包生成 APK
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="/opt/homebrew/share/android-commandlinetools"
export PATH="${JAVA_HOME}/bin:/opt/homebrew/bin:${PATH}"

cd "${SCRIPT_DIR}"
pnpm run build
npx cap sync android

cd "${SCRIPT_DIR}/android"
printf "sdk.dir=%s\n" "${ANDROID_HOME}" > local.properties
./gradlew assembleDebug --no-daemon

APK_PATH="${SCRIPT_DIR}/android/app/build/outputs/apk/debug/app-debug.apk"
echo "[OK] APK 编译完成：${APK_PATH}"
ls -lh "${APK_PATH}"
