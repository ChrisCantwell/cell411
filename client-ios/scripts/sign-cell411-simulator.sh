#!/bin/bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 /path/to/cell411.app" >&2
  exit 2
fi

app=$1
root=$(cd "$(dirname "$0")/.." && pwd)
entitlements="$root/cell411/simulator-keychain.entitlements"

if [[ ! -d "$app" ]]; then
  echo "app bundle not found: $app" >&2
  exit 2
fi

bundle_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")

shopt -s nullglob
for appex in "$app"/PlugIns/*.appex; do
  appex_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$appex/Info.plist")
  codesign --force --sign - --timestamp=none --identifier "$appex_id" "$appex"
done

codesign --force --sign - --timestamp=none \
  --identifier "$bundle_id" \
  --entitlements "$entitlements" \
  "$app"

codesign -v --verbose=2 "$app"
