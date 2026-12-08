#!/usr/bin/env bash
# Normalize electron-builder output filenames to exactly what CHANGELOG.md
# "安装包说明" lists. Run from the downloaded artifacts directory.
set -euo pipefail

TAG="${1:?usage: normalize-release-assets.sh <tag>}"

mv "广职课表.apk" "guangzhi-schedule-${TAG}-android.apk"

# Windows: only per-arch installers are listed in CHANGELOG; drop the
# dual-arch combined setup/portable so they don't get published.
for f in guangzhi-schedule-win-*; do
  [[ -f "$f" ]] || continue
  case "$f" in
    guangzhi-schedule-win-setup.exe|guangzhi-schedule-win-portable.exe)
      rm -f "$f"
      continue
      ;;
  esac
  suffix="${f#guangzhi-schedule-}"
  mv "$f" "guangzhi-schedule-${TAG}-${suffix}"
done

# macOS names already match CHANGELOG
for f in guangzhi-schedule-mac-*; do
  [[ -f "$f" ]] || continue
  suffix="${f#guangzhi-schedule-}"
  mv "$f" "guangzhi-schedule-${TAG}-${suffix}"
done

# Linux: electron-builder emits amd64/x86_64/aarch64, CHANGELOG uses x64/arm64
declare -A LINUX_NAMES=(
  [amd64.deb]=x64.deb
  [arm64.deb]=arm64.deb
  [x86_64.rpm]=x64.rpm
  [aarch64.rpm]=arm64.rpm
  [x86_64.AppImage]=x64.AppImage
  [arm64.AppImage]=arm64.AppImage
)
for f in guangzhi-schedule-linux-*; do
  [[ -f "$f" ]] || continue
  suffix="${f#guangzhi-schedule-linux-}"
  target="${LINUX_NAMES[$suffix]:-$suffix}"
  mv "$f" "guangzhi-schedule-${TAG}-linux-${target}"
done

ls -lh
LC_ALL=C sha256sum guangzhi-schedule-"${TAG}"-* > SHA256SUMS.txt
cat SHA256SUMS.txt
