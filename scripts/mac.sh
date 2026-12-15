#!/bin/sh
# Builds Climb for this Mac (Apple Silicon, "Designed for iPad") and installs it to ~/Applications.
set -e
cd "$(dirname "$0")/.."
npm run native
DD="$(mktemp -d)"
MAC=$(xcodebuild -project ios/App/App.xcodeproj -scheme App -showdestinations 2>/dev/null | grep 'name:My Mac' | sed -E 's/.*id:([^,]+),.*/\1/' | head -1)
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination "id=$MAC" \
  -derivedDataPath "$DD" -allowProvisioningUpdates -quiet build
rm -rf ~/Applications/Climb.app
mkdir -p ~/Applications/Climb.app/Wrapper
cp -R "$DD/Build/Products/Release-iphoneos/App.app" ~/Applications/Climb.app/Wrapper/
ln -s Wrapper/App.app ~/Applications/Climb.app/WrappedBundle
rm -rf "$DD"
echo "Installed ~/Applications/Climb.app"
open ~/Applications/Climb.app
