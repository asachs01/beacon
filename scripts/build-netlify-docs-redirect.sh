#!/bin/bash
# Write a one-file Netlify publish directory for the docs cutover.
# _redirects 301s the old Netlify docs site to https://beaconfamily.app.
# Netlify uses the first rule that matches, so the specific rules come first:
#   /                 -> the landing page
#   /docs/*           -> the same /docs/ path (never /docs/docs/)
#   /<section>/*      -> /docs/<section>/* for each folder in
#                        docs-site/src/content/docs/ (old bare deep links)
#   /*                -> the same path (llms.txt, sitemaps, robots.txt,
#                        favicons and /whats-new/ live at the root there)
# Netlify keeps the query string. This does not delete the Netlify site.

set -euo pipefail

if [ "$#" -ne 1 ] || [ -z "$1" ]; then
  echo "usage: scripts/build-netlify-docs-redirect.sh <output-dir>" >&2
  exit 1
fi

out="$1"
host="https://beaconfamily.app"
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
content="$repo_root/docs-site/src/content/docs"

sections=()
for dir in "$content"/*/; do
  sections+=("$(basename "$dir")")
done
if [ "${#sections[@]}" -eq 0 ]; then
  echo "No section folders found in $content" >&2
  exit 1
fi

mkdir -p "$out"
{
  printf '%s\n' "/  $host/  301!"
  printf '%s\n' "/docs/*  $host/docs/:splat  301!"
  for s in "${sections[@]}"; do
    printf '%s\n' "/$s/*  $host/docs/$s/:splat  301!"
  done
  printf '%s\n' "/*  $host/:splat  301!"
} > "$out/_redirects"
echo "Wrote $out/_redirects"
cat "$out/_redirects"
