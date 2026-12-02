#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$1
trivy=$2
mkdir -p "$work/candidate"
bash scripts/validation/agency-install-tool.sh gosu "$work/candidate"
# Full amd64 manifest confirmed by previous CI readback.
base_digest=sha256:8e81a484097154610d0b72f2fd1b70e1f8c31fd6b743b6d0da8b2a8c1ab2ea1d
echo "PG19_AMD64_CANDIDATE_BASE=$base_digest"
base="postgres@$base_digest"
docker pull --platform linux/amd64 "$base"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$base")" = linux/amd64
cat > "$work/candidate/Dockerfile" <<'DOCKERFILE'
FROM postgres@sha256:8e81a484097154610d0b72f2fd1b70e1f8c31fd6b743b6d0da8b2a8c1ab2ea1d
RUN set -eux; \
    printf '%s\n' 'https://dl-cdn.alpinelinux.org/alpine/v3.24/main' 'https://dl-cdn.alpinelinux.org/alpine/v3.24/community' > /tmp/agency-apk-repositories; \
    apk --repositories-file /tmp/agency-apk-repositories update; \
    apk --repositories-file /tmp/agency-apk-repositories policy busybox busybox-binsh ssl_client libxml2 libcrypto3 libssl3; \
    apk --repositories-file /tmp/agency-apk-repositories add --no-cache --upgrade 'busybox=1.37.0-r32' 'busybox-binsh=1.37.0-r32' 'ssl_client=1.37.0-r32' 'libxml2=2.13.9-r5' 'libcrypto3=3.5.10-r0' 'libssl3=3.5.10-r0'; \
    apk info --exists 'busybox=1.37.0-r32' 'busybox-binsh=1.37.0-r32' 'ssl_client=1.37.0-r32' 'libxml2=2.13.9-r5' 'libcrypto3=3.5.10-r0' 'libssl3=3.5.10-r0'; \
    apk list --installed busybox busybox-binsh ssl_client libxml2 libcrypto3 libssl3; \
    rm -f /tmp/agency-apk-repositories; \
    rm -rf /var/cache/apk/*
COPY --chmod=0755 gosu /usr/local/bin/gosu
DOCKERFILE
tag="agency-pg19-remediation-candidate:local"
name=""
cleanup_candidate() {
  local rc=$?
  trap - EXIT
  if test -n "$name" && docker container inspect "$name" >/dev/null 2>&1; then
    docker rm -fv "$name" >/dev/null || exit 1
  fi
  if test -n "$name"; then
    test -z "$(docker ps -aq --filter "name=^/$name$")" || exit 1
  fi
  if docker image inspect "$tag" >/dev/null 2>&1; then
    docker image rm "$tag" >/dev/null || exit 1
  fi
  if docker image inspect "$tag" >/dev/null 2>&1; then exit 1; fi
  rm -f -- "$work/candidate-image.tar"
  test ! -e "$work/candidate-image.tar" || exit 1
  echo PASS_PG19_CANDIDATE_LOCAL_CLEANUP
  exit "$rc"
}
trap cleanup_candidate EXIT
docker build --pull=false --platform linux/amd64 -t "$tag" "$work/candidate"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")" = linux/amd64
docker run --rm --network none "$tag" postgres --version
docker run --rm --network none --entrypoint gosu "$tag" postgres id -u
"$trivy" image --image-src docker --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$tag"
image_id=$(docker image inspect --format '{{.Id}}' "$tag")
echo "CANDIDATE_LOCAL_IMAGE_ID=$image_id"
# Demonstrate immutable byte-level handoff, without publishing any image.
archive="$work/candidate-image.tar"
docker save --output "$archive" "$tag"
archive_digest=$(sha256sum "$archive" | cut -d ' ' -f 1)
echo "CANDIDATE_ARCHIVE_SHA256=$archive_digest"
docker image rm "$tag" >/dev/null
echo "$archive_digest  $archive" | sha256sum --check
docker load --input "$archive"
test "$(docker image inspect --format '{{.Id}}' "$tag")" = "$image_id"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")" = linux/amd64
echo PASS_PG19_CANDIDATE_ARCHIVE_RELOAD_IDENTITY
for package in busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32 libxml2=2.13.9-r5 libcrypto3=3.5.10-r0 libssl3=3.5.10-r0; do
  docker run --rm --network none --entrypoint apk "$tag" info --exists "$package"
done
docker run --rm --network none --entrypoint apk "$tag" list --installed busybox busybox-binsh ssl_client libxml2 libcrypto3 libssl3
# A passing scan must precede any candidate recovery test. Never use a real URL.
if test -f scripts/validation/agency-backup-roundtrip.py; then
  PATH="$work/bin:$PATH" python3 scripts/validation/agency-backup-roundtrip.py --candidate-image "$tag"
else
  name="agency-candidate-smoke-$(python3 -c 'import uuid; print(uuid.uuid4().hex)')"
  docker run -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=agency_smoke "$tag" >/dev/null
  for i in $(seq 1 60); do
    if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d agency_smoke >/dev/null 2>&1; then break; fi
    sleep 1
  done
  test "$(docker exec "$name" psql -XAt -U postgres -d agency_smoke -c "SELECT current_setting('server_version_num')::int/10000")" = 19
  python3 scripts/validation/agency-neon-concurrency-fixture.py "$name"
  docker rm -fv "$name" >/dev/null
  test -z "$(docker ps -aq --filter "name=^/$name$")"
  name=""
  echo PASS_PG19_CANDIDATE_SMOKE_CLEANUP
fi
if test -n "${3:-}"; then
  mkdir -p "$3"
  cp "$archive" "$3/pg19.tar"
  cp "$work/bin/age" "$work/bin/age-keygen" "$3/"
  python3 scripts/validation/agency-toolchain-handoff.py seal "$3" "$image_id"
fi
echo PASS_PG19_DERIVED_CANDIDATE_SCAN_NOT_ACTIVATED
