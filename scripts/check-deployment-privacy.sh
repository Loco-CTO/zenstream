#!/usr/bin/env bash
set -euo pipefail

base_url="${1:?Provide the Web base URL}"
response_dir="$(mktemp -d)"
trap 'rm -f -- "$response_dir/headers" "$response_dir/body"; rmdir -- "$response_dir"' EXIT

check_response() {
  local path="$1" expected="$2" status
  shift 2
  status="$(curl --silent --show-error --max-time 10 --dump-header "$response_dir/headers" \
    --output "$response_dir/body" --write-out '%{http_code}' "$@" "$base_url$path")"
  if [[ "$status" != "$expected" ]]; then
    echo "$path returned HTTP $status, expected $expected." >&2
    return 1
  fi
  if ! tr -d '\r' < "$response_dir/headers" | grep -Fxi \
    -e 'X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex' >/dev/null ||
    ! tr -d '\r' < "$response_dir/headers" | grep -Fxi -e 'Referrer-Policy: no-referrer' >/dev/null; then
    echo "$path (HTTP $status) did not return both deployment privacy headers." >&2
    return 1
  fi
}

check_response / 200
grep -Fq '<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex"' "$response_dir/body"
grep -Fq '<meta name="referrer" content="no-referrer"' "$response_dir/body"
# Read an asset from the rendered page so the check also covers the current build's hashed files.
next_asset="$(sed 's/</\n</g' "$response_dir/body" | sed -n 's|.*src="\(/_next/static/[^"]*\.js\)".*|\1|p' | sed -n '1p')"
check_response "${next_asset:?No Next.js asset found in the landing page}" 200
check_response /runtime-config.js 200
check_response /icon.png 206 --header 'Range: bytes=0-15'
check_response '/library/indexing-smoke/?from=smoke' 308
tr -d '\r' < "$response_dir/headers" | grep -Fxi 'Location: /library/indexing-smoke?from=smoke' >/dev/null
check_response "$next_asset/" 308
check_response /robots.txt 404
echo "Deployment privacy headers and landing-page metadata passed."
