#!/bin/sh
# Builds Climb and installs it on the iPhone connected to this Mac (cable or same Wi-Fi).
# Free Apple ID: the install works for 7 days, then run this again.
set -e
cd "$(dirname "$0")/.."
npm run native
PHONE=$(xcodebuild -project ios/App/App.xcodeproj -scheme App -showdestinations 2>/dev/null | grep 'platform:iOS, arch' | sed -E 's/.*id:([^,]+),.*/\1/' | head -1)
[ -n "$PHONE" ] || { echo "No iPhone found. Plug it in, unlock it, and trust this Mac."; exit 1; }
DD="$(mktemp -d)"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination "id=$PHONE" \
  -derivedDataPath "$DD" -allowProvisioningUpdates -quiet build
xcrun devicectl device install app --device "$PHONE" "$DD/Build/Products/Release-iphoneos/App.app" >/dev/null
rm -rf "$DD"
xcrun devicectl device process launch --device "$PHONE" app.climb.personal >/dev/null 2>&1 \
  && echo "Installed and opened on your iPhone." \
  || echo "Installed. First time only: iPhone Settings > General > VPN & Device Management > trust your Apple ID, then open Climb."
