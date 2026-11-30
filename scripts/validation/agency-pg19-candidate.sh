#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$1
trivy=$2
mkdir -p "$work/candidate"
bash scripts/validation/agency-install-tool.sh gosu "$work/candidate"
# Resolve amd64 child manifest; require the independently reviewed prefix.
base_digest=$(docker buildx imagetools inspect --raw docker.io/library/postgres:19.0-alpine3.24 | python3 -c '
import json,re,sys
m=json.load(sys.stdin)
d=[x["digest"] for x in m["manifests"] if x.get("platform",{}).get("os")=="linux" and x.get("platform",{}).get("architecture")=="amd64"]
assert len(d)==1 and re.fullmatch(r"sha256:8e81a4840971[0-9a-f]{52}",d[0]),"UNREVIEWED_AMD64_MANIFEST"
print(d[0])')
echo "PG19_AMD64_CANDIDATE_BASE=$base_digest"
base="postgres@$base_digest"
docker pull --platform linux/amd64 "$base"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$base")" = linux/amd64
cat > "$work/candidate/Dockerfile" <<'DOCKERFILE'
ARG PG_BASE
FROM ${PG_BASE}
RUN set -eux; \
    printf '%s\n' 'https://dl-cdn.alpinelinux.org/alpine/v3.24/main' 'https://dl-cdn.alpinelinux.org/alpine/v3.24/community' > /tmp/agency-apk-repositories; \
    apk --repositories-file /tmp/agency-apk-repositories update; \
    apk --repositories-file /tmp/agency-apk-repositories policy libxml2; \
    apk --repositories-file /tmp/agency-apk-repositories add --no-cache --upgrade 'libxml2>=2.13.9-r5'; \
    apk info --exists 'libxml2>=2.13.9-r5'; \
    apk list --installed libxml2; \
    rm -f /tmp/agency-apk-repositories; \
    rm -rf /var/cache/apk/*
COPY --chmod=0755 gosu /usr/local/bin/gosu
DOCKERFILE
tag="agency-pg19-remediation-candidate:local"
trap 'docker image rm "$tag" >/dev/null 2>&1 || true' EXIT
docker build --pull=false --platform linux/amd64 --build-arg "PG_BASE=$base" -t "$tag" "$work/candidate"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")" = linux/amd64
docker run --rm --network none "$tag" postgres --version
docker run --rm --network none --entrypoint gosu "$tag" postgres id -u
"$trivy" image --image-src docker --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$tag"
docker image inspect --format 'CANDIDATE_LOCAL_IMAGE_ID={{.Id}}' "$tag"
docker run --rm --network none --entrypoint apk "$tag" info --exists 'libxml2>=2.13.9-r5'
docker run --rm --network none --entrypoint apk "$tag" list --installed libxml2
# A passing scan must precede any candidate recovery test. Never use a real URL.
if test -f scripts/validation/agency-backup-roundtrip.py; then
  PATH="$work/bin:$PATH" python3 scripts/validation/agency-backup-roundtrip.py --candidate-image "$tag"
else
  name="agency-candidate-smoke-$"
  cleanup_smoke() {
    docker rm -fv "$name" >/dev/null
    test -z "$(docker ps -aq --filter "name=^/$name$")"
    docker image rm "$tag" >/dev/null
  }
  trap cleanup_smoke EXIT
  docker run -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=agency_smoke "$tag" >/dev/null
  for i in $(seq 1 60); do
    if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d agency_smoke >/dev/null 2>&1; then break; fi
    sleep 1
  done
  test "$(docker exec "$name" psql -XAt -U postgres -d agency_smoke -c "SELECT current_setting('server_version_num')::int/10000")" = 19
  docker rm -fv "$name" >/dev/null
  test -z "$(docker ps -aq --filter "name=^/$name$")"
  trap 'docker image rm "$tag" >/dev/null' EXIT
  echo PASS_PG19_CANDIDATE_SMOKE_CLEANUP
fi
echo PASS_PG19_DERIVED_CANDIDATE_SCAN_NOT_ACTIVATED
