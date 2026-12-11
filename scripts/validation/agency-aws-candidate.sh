#!/usr/bin/env bash
# Build on the official amd64 CLI, verify patched RPMs, scan and round-trip
# the exact image. Never publish to a registry or use provider credentials.
set -euo pipefail
umask 077
work=$1
trivy=$2
out=${AGENCY_AWS_EXPORT_DIR:-"$work/aws-export"}
mkdir -m 700 "$out"
tag=agency-aws-remediation:local
docker build --platform linux/amd64 -t "$tag" - <<'DOCKERFILE'
FROM amazon/aws-cli@sha256:02b9eea77480e2c5d9a784aced984fa12db3f63915a65fa6274b14656b6f3372
RUN set -eu; dnf --releasever=2023.12.20261209 -y upgrade glibc glibc-common glibc-minimal-langpack libyaml; \
    for pkg in glibc glibc-common glibc-minimal-langpack; do \
      test "$(rpm -q --qf '%{VERSION}-%{RELEASE}' "$pkg")" = 2.34-231.amzn2023.0.8; \
    done; \
    test "$(rpm -q --qf '%{VERSION}-%{RELEASE}' libyaml)" = 0.2.5-5.amzn2023.0.3; \
    rpm -q glibc glibc-common glibc-minimal-langpack libyaml; \
    dnf clean all
DOCKERFILE
id=$(docker image inspect --format '{{.Id}}' "$tag")
[[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
test "$(docker inspect --type image --format '{{.Os}}/{{.Architecture}}' "$id")" = linux/amd64
"$trivy" image --image-src docker --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m --format json --list-all-pkgs --output "$work/aws.json" "$tag" || {
  test ! -f "$work/aws.json" || "$trivy" convert --format table "$work/aws.json"
  exit 1
}
python3 - "$work/aws.json" "$id" <<'PY'
import json,sys
report=json.load(open(sys.argv[1]))
if report["Metadata"]["ImageID"]!=sys.argv[2]: raise SystemExit("AWS_SCAN_ID_MISMATCH")
packages={p["Name"]:p["Version"]+"-"+p.get("Release","") for r in report["Results"] if r.get("Type")=="amazon" for p in r.get("Packages",[])}
for name in ("glibc","glibc-common","glibc-minimal-langpack","libyaml"):
    expected="0.2.5-5.amzn2023.0.3" if name=="libyaml" else "2.34-231.amzn2023.0.8"
    if packages.get(name)!=expected: raise SystemExit("AWS_SCAN_INVENTORY_MISMATCH_"+name)
PY
docker save -o "$out/aws.tar" "$tag"
python3 scripts/validation/agency-aws-handoff.py seal "$out" "$id"
docker image rm "$tag"
digest=$(sha256sum "$out/manifest.json" | cut -d' ' -f1)
AGENCY_AWS_MANIFEST_SHA="$digest" GITHUB_ENV="$work/aws.env" python3 scripts/validation/agency-aws-handoff.py load "$out"
grep -Fx "AGENCY_AWS_IMAGE_ID=$id" "$work/aws.env"
docker image rm "$tag"
echo PASS_AWS_PATCHED_SCAN_AND_RELOAD
