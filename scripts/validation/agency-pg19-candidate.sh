#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$1
trivy=$2
mkdir -p "$work/candidate"
bash scripts/validation/agency-install-tool.sh gosu "$work/candidate"
cat > "$work/candidate/Dockerfile" <<'DOCKERFILE'
FROM postgres@sha256:b13f1941cef69ebbd67354088a7c110fa85af3e7ada9fff86f216d3959084c2c
RUN apk upgrade --no-cache 'libxml2=2.13.9-r5' && test "$(apk info -v libxml2)" = libxml2-2.13.9-r5
COPY --chmod=0755 gosu /usr/local/bin/gosu
DOCKERFILE
tag="agency-pg19-remediation-candidate:local"
trap 'docker image rm "$tag" >/dev/null 2>&1 || true' EXIT
docker build --pull=false --platform linux/amd64 -t "$tag" "$work/candidate"
docker run --rm --network none "$tag" postgres --version
docker run --rm --network none --entrypoint gosu "$tag" postgres id -u
"$trivy" image --image-src docker --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$tag"
echo PASS_PG19_DERIVED_CANDIDATE_SCAN_NOT_ACTIVATED
