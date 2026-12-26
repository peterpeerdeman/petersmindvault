#!/usr/bin/env bash
# Builds custom/publish-fixture and fails if anything not marked `publish: true` ends up in the site.
# Every unpublished fixture note/file contains a LEAK_* marker; published ones contain PUBLIC_OK_*.
set -euo pipefail

cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

npx quartz build -d custom/publish-fixture -o "$out" > "$out.log" 2>&1 || {
  cat "$out.log"
  echo "FAIL: build failed"
  exit 1
}

fail=0
if grep -rIl "LEAK_" "$out"; then
  echo "FAIL: unpublished content found in the files above"
  fail=1
fi
if find "$out" -iname "*leak*" -o -iname "*secret*" -o -iname "*.canvas" -o -iname "*.base" | grep .; then
  echo "FAIL: unpublished files emitted (see above)"
  fail=1
fi
# Images: one embedded by a published note must be published (it shows on the page).
if [ ! -f "$out/attachments/public-pic.png" ]; then
  echo "FAIL: attachments/public-pic.png (embedded by a published note) is missing"
  fail=1
fi
published=$(grep -rlE "PUBLIC_OK_[0-9]" "$out" --include="*.html" | wc -l | tr -d ' ')
if [ "$published" -ne 7 ]; then
  echo "FAIL: expected 7 published notes with PUBLIC_OK markers, found $published"
  fail=1
fi

# The note text must be in the page body, not only in <head> (meta description): a broken
# component renderer (e.g. an incompatible preact) leaves the body empty but keeps the marker.
while IFS= read -r page; do
  if ! tr '\n' ' ' < "$page" | grep -oE "<article[^>]*>.*</article>" | grep -qE "PUBLIC_OK_[0-9]"; then
    echo "FAIL: ${page#"$out"/} has no note text inside <article>"
    fail=1
  fi
done < <(grep -rlE "PUBLIC_OK_[0-9]" "$out" --include="*.html")

[ "$fail" -eq 0 ] && echo "OK: only publish: true notes were emitted ($published notes)"
exit "$fail"
