#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
session="$(mktemp -d "$PWD/build/StorageTest.XXXXXXXX")"
trap 'rm -rf -- "$session"' EXIT
export CLANG_MODULE_CACHE_PATH="${CLANG_MODULE_CACHE_PATH:-$session/modules}"
for test in Database FolderTests; do
  swiftc -swift-version 5 mac/Vault.swift mac/Portable.swift mac/Storage.swift \
    mac/Library.swift mac/FolderBackup.swift "tests/$test.swift" -o "$session/$test"
  "$session/$test"
done
