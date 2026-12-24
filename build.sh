#!/bin/bash
set -eu
cd "$(dirname "$0")"
bundle="${FOLIO_BUNDLE:-build/折页.app}"
app="$bundle/Contents"
mkdir -p "$app/MacOS" "$app/Resources/web" build/Folio.iconset
node_modules/.bin/tsc --noEmit
node bundle.mjs
cp mac/Info.plist "$app/"
cp -R build/web/ "$app/Resources/web/"
# Default builds own one temporary compiler cache. Respect a developer's shared cache.
if [[ -z "${CLANG_MODULE_CACHE_PATH:-}" ]]; then
  module_cache="$(mktemp -d "$PWD/build/ModuleCache.XXXXXXXX")"
  trap 'rm -rf -- "$module_cache"' EXIT
  export CLANG_MODULE_CACHE_PATH="$module_cache"
fi
swift mac/Icon.swift
cp build/Folio.icns "$app/Resources/"
cp tests/smoke.js build/ThirdPartyNotices.txt "$app/Resources/"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos13.0" mac/main.swift mac/Alerts.swift mac/BatchExport.swift mac/Storage.swift mac/Library.swift mac/FolderBackup.swift mac/Workspace.swift mac/Media.swift mac/Vault.swift mac/Extras.swift mac/Render.swift mac/Research.swift mac/Portable.swift -o "$app/MacOS/Folio"
codesign --force --sign - --identifier app.folio.localnotes "$bundle"
codesign --verify --strict "$bundle"
