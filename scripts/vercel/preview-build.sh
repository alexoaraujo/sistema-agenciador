#!/bin/sh
# A positive decision requires both successful execution and the expected output.
# vercel.json handles Vercel's inverted exit status, including helper failures.
set -eu
export LC_ALL=C

[ "${VERCEL_PROJECT_ID:-}" = prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx ] || exit 0
[ "${VERCEL_ENV:-}" = preview ] || exit 0
[ "${VERCEL_TARGET_ENV:-}" = preview ] || exit 0
[ "${VERCEL_GIT_PROVIDER:-}" = github ] || exit 0
[ "${VERCEL_GIT_REPO_ID:-}" = 1475209225 ] || exit 0
[ "${VERCEL_GIT_REPO_OWNER:-}" = alexoaraujo ] || exit 0
[ "${VERCEL_GIT_REPO_SLUG:-}" = sistema-agenciador ] || exit 0
[ "${VERCEL_GIT_COMMIT_REF:-}" = preview ] || exit 0

approved=${PEOS_PREVIEW_BUILD_APPROVED_SHA:-}
[ "${#approved}" -eq 40 ] || exit 0
case "$approved" in *[!0-9a-f]*) exit 0 ;; esac
[ "${VERCEL_GIT_COMMIT_SHA:-}" = "$approved" ] || exit 0

printf '%s\n' build
