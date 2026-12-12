#!/usr/bin/env bash
# Run from the empty output directory; the downloaded artifact buckets stay intact.
set -euo pipefail
export LC_ALL=C
TAG="${1:?usage: normalize-release-assets.sh <tag> <input-directory>}"
INPUT="${2:?usage: normalize-release-assets.sh <tag> <input-directory>}"
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z]+([.-][0-9A-Za-z]+)*)?$ ]] || { echo "Invalid release tag: $TAG" >&2; exit 1; }
[[ -d "$INPUT" ]] || { echo "Missing input directory: $INPUT" >&2; exit 1; }
shopt -s nullglob dotglob
existing=(*)
(( ${#existing[@]} == 0 )) || { echo "Normalize into an empty output directory" >&2; exit 1; }

expected=(
  android.apk fnos-all.fpk
  win-x64-setup.exe win-x64-portable.exe win-x64.msi
  win-arm64-setup.exe win-arm64-portable.exe
  mac-x64.dmg mac-x64.zip mac-arm64.dmg mac-arm64.zip
  linux-x64.deb linux-x64.rpm linux-x64.AppImage
  linux-arm64.deb linux-arm64.rpm linux-arm64.AppImage
)
declare -A seen=()
failed=0
while IFS= read -r -d '' file; do
  name="${file##*/}"
  case "$name" in
    广职课表.apk) suffix=android.apk ;;
    guangzhi-schedule-linux-amd64.deb) suffix=linux-x64.deb ;;
    guangzhi-schedule-linux-x86_64.rpm) suffix=linux-x64.rpm ;;
    guangzhi-schedule-linux-x86_64.AppImage) suffix=linux-x64.AppImage ;;
    guangzhi-schedule-linux-aarch64.rpm) suffix=linux-arm64.rpm ;;
    guangzhi-schedule-linux-aarch64.deb) suffix=linux-arm64.deb ;;
    guangzhi-schedule-linux-aarch64.AppImage) suffix=linux-arm64.AppImage ;;
    guangzhi-schedule-*) suffix="${name#guangzhi-schedule-}" ;;
    *) echo "Unexpected build asset: $file" >&2; failed=1; continue ;;
  esac
  known=0
  for target in "${expected[@]}"; do
    if [[ "$target" == "$suffix" ]]; then known=1; break; fi
  done
  if (( ! known )); then
    echo "Unsupported asset: $file" >&2; failed=1; continue
  fi
  if [[ ! -f "$file" || ! -s "$file" || -L "$file" ]]; then
    echo "Empty or non-regular asset: $file" >&2; failed=1; continue
  fi
  if [[ -n "${seen[$suffix]:-}" ]]; then
    echo "Duplicate $suffix: ${seen[$suffix]} and $file" >&2; failed=1; continue
  fi
  seen["$suffix"]="$file"
done < <(find "$INPUT" \( -type f -o -type l \) -print0)

for suffix in "${expected[@]}"; do
  if [[ -z "${seen[$suffix]:-}" ]]; then echo "Missing asset: $suffix" >&2; failed=1; fi
done
(( ! failed )) || exit 1

for suffix in "${expected[@]}"; do
  cp -- "${seen[$suffix]}" "guangzhi-schedule-${TAG}-$suffix"
done
sha256sum -- guangzhi-schedule-"$TAG"-* > SHA256SUMS.txt
echo "Verified ${#expected[@]} required artifacts; SHA256SUMS.txt generated."
