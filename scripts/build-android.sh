#!/bin/sh
# Build without private resources or a developer-specific SDK path.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
: "${ANDROID_HOME:=${ANDROID_SDK_ROOT:-}}"
if [ -z "$ANDROID_HOME" ] || [ ! -d "$ANDROID_HOME" ]; then
  echo 'Set ANDROID_HOME to your Android SDK (platform 33; build-tools 30.0.3).' >&2
  exit 1
fi
export ANDROID_HOME
RESOURCE="$ROOT/client-android/cell411/src/main/res/values/secrets.xml"
if [ ! -f "$RESOURCE" ]; then
  cp "$ROOT/docs/recovery-secrets.xml" "$RESOURCE"
fi
cd "$ROOT/client-android"
exec ./gradlew --no-daemon --console=plain :cell411:assembleDebug "$@"
