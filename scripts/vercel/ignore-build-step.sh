#!/usr/bin/env bash
set -u
# Vercel: exit 0 skips a build, exit 1 allows a build.
skip() { echo "PEOS: skip unapproved build"; exit 0; }
[[ "${VERCEL_ENV:-}" == preview && "${VERCEL_TARGET_ENV:-}" == preview ]] || skip
[[ "${VERCEL_GIT_PROVIDER:-}" == github && "${VERCEL_GIT_REPO_ID:-}" == 1475209225 ]] || skip
[[ "${VERCEL_GIT_REPO_OWNER:-}" == alexoaraujo && "${VERCEL_GIT_REPO_SLUG:-}" == sistema-agenciador ]] || skip
[[ "${VERCEL_GIT_COMMIT_SHA:-}" =~ ^[a-f0-9]{40}$ ]] || skip

case "${VERCEL_PROJECT_ID:-}" in
  prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP)
    # Preserve the principal project's existing Preview build policy.
    echo "PEOS: preserve principal Preview build policy"
    exit 1
    ;;
  prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx)
    case "${VERCEL_GIT_COMMIT_REF:-}" in
      preview) approved="${PEOS_PREVIEW_BUILD_APPROVED_SHA:-}" ;;
      peos-postmerge-preview-main-20261208) approved="${AGENCY_OPERATIONAL_APPROVED_SHA:-}" ;;
      *) skip ;;
    esac
    [[ "$approved" =~ ^[a-f0-9]{40}$ && "${VERCEL_GIT_COMMIT_SHA:-}" == "$approved" ]] || skip
    echo "PEOS P2: allow exact reviewed Preview build (not operational admission)"
    exit 1
    ;;
  *) skip ;;
esac
