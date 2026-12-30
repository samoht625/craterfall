#!/usr/bin/env bash
# Build the shared game bundle for iOS and open the Xcode project.
# Usage: npm run ios            (builds the bundle and opens Xcode)
#        npm run ios -- --build (builds the bundle and compiles for the Simulator)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

[[ -d node_modules ]] || npm ci
npm run build:ios

if [[ "${1:-}" == "--build" ]]; then
  xcodebuild -project ios/PocketTanks.xcodeproj -scheme PocketTanks \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/build \
    CODE_SIGNING_ALLOWED=NO build
else
  open ios/PocketTanks.xcodeproj
fi
