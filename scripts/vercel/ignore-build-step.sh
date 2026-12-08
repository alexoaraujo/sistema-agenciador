#!/usr/bin/env bash
set -u

case "${VERCEL_PROJECT_ID:-}" in
  prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx)
    if [ "${VERCEL_ENV:-}" = "preview" ] \
      && [ "${VERCEL_GIT_COMMIT_REF:-}" = "peos-postmerge-preview-main-20261208" ] \
      && [ "${VERCEL_GIT_COMMIT_SHA:-}" = "9bcbfaa9e6d533157d86c74b9fe4665c5bb51204" ]; then
      echo "PEOS P2: allow exact main-SHA Preview"
      exit 1
    fi
    echo "PEOS P2: skip non-authorized branch or environment"
    exit 0
    ;;
  prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP)
    if [ "${VERCEL_ENV:-}" = "preview" ]; then
      echo "PEOS original: preserve Preview"
      exit 1
    fi
    echo "PEOS original: block Production"
    exit 0
    ;;
  *)
    echo "PEOS: unknown Vercel project; fail closed"
    exit 0
    ;;
esac
