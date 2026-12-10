#!/bin/sh
# Only an explicit decision plus a successful script may request a build.
# vercel.json translates that pair to Vercel's inverted exit status.
set -eu
export LC_ALL=C

[ "${VERCEL_ENV:-}" = preview ] || exit 0
case "${VERCEL_PROJECT_ID:-}" in
  prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP)
    # Keep the principal project's existing Preview policy.
    ;;
  prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx)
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
    ;;
  *) exit 0 ;;
esac

# Build eligibility alone grants no API, promotion or runtime authorization.
printf '%s\n' build
