#!/bin/bash
set -euo pipefail

# Re-sign a device/App Store build of cell411.app for TestFlight.
# Conventions mirror sign-cell411-simulator.sh: extensions are signed
# inside-out first (--force, no --deep, so the extension keeps its own
# identifier and entitlements), then the parent app, then verify.
#
# Required environment:
#   SIGNING_IDENTITY  e.g. "Apple Distribution: <name> (<TEAM_ID>)"
#   TEAM_ID           Apple Developer Team ID (10 characters)

usage() {
  echo "usage: SIGNING_IDENTITY=\"Apple Distribution: ...\" TEAM_ID=\"XXXXXXXXXX\" $0 /path/to/cell411.app" >&2
  echo "  SIGNING_IDENTITY  distribution identity for codesign (required)" >&2
  echo "  TEAM_ID           Apple Developer Team ID (required)" >&2
  exit 2
}

if [[ $# -ne 1 ]]; then
  usage
fi

: "${SIGNING_IDENTITY:?SIGNING_IDENTITY is required}"
: "${TEAM_ID:?TEAM_ID is required}"

app=$1
if [[ ! -d "$app" ]]; then
  echo "app bundle not found: $app" >&2
  exit 2
fi

bundle_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")

# 1. Notification service extension first (fixed extension id).
shopt -s nullglob
for appex in "$app"/PlugIns/*.appex; do
  codesign --force --sign "$SIGNING_IDENTITY" --timestamp \
    --identifier "org.example.cell411.notificationservice" "$appex"
done

# 2. Parent app (identifier as built; Xcode builds org.example.cell411).
codesign --force --sign "$SIGNING_IDENTITY" --timestamp \
  --identifier "$bundle_id" \
  "$app"

# 3. Verify signature and team.
codesign -v --verbose=2 "$app"
team=$(/usr/bin/codesign -dv "$app" 2>&1 | sed -n 's/^TeamIdentifier=//p')
if [[ "$team" != "$TEAM_ID" ]]; then
  echo "TeamIdentifier mismatch: got '$team', expected '$TEAM_ID'" >&2
  exit 1
fi

echo "signed OK: $app ($bundle_id, team $TEAM_ID)"
