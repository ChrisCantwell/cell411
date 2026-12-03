#!/bin/sh
# Build without a developer-specific SDK path; private Firebase resources stay local.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
: "${ANDROID_HOME:=${ANDROID_SDK_ROOT:-}}"
if [ -z "$ANDROID_HOME" ] || [ ! -d "$ANDROID_HOME" ]; then
  echo 'Set ANDROID_HOME to your Android SDK (platform 37.0; build-tools 36.0.0).' >&2
  exit 1
fi
export ANDROID_HOME
FIREBASE="$ROOT/client-android/cell411/src/main/res/values/firebase.xml"
if [ ! -f "$FIREBASE" ]; then
  echo "WARNING: Firebase resources absent; this APK cannot receive background push." >&2
  if [ "${REQUIRE_FIREBASE:-0}" = 1 ]; then
    echo "Restore the existing ignored Firebase resource file before a push-enabled build." >&2
    exit 1
  fi
fi
RESOURCE="$ROOT/client-android/cell411/src/main/res/values/secrets.xml"
if [ ! -f "$RESOURCE" ]; then
  cp "$ROOT/docs/recovery-secrets.xml" "$RESOURCE"
fi
cd "$ROOT/client-android"
exec ./gradlew --no-daemon --console=plain :cell411:assembleDebug "$@"
