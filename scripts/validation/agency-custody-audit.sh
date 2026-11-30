#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Public immutable release asset; check independently recorded SHA-256 before extraction.
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 \
  https://github.com/aquasecurity/trivy/releases/download/v0.76.2/trivy_0.76.2_Linux-64bit.tar.gz -o "$work/trivy.tar.gz"
echo "bc0fc726e017b8927a62b2d3531d7a84ee01769daf5c99ed866dced54089fdbf  $work/trivy.tar.gz" | sha256sum --check
tar -xzf "$work/trivy.tar.gz" -C "$work" trivy
"$work/trivy" --version
export TRIVY_CACHE_DIR="$work/cache"
"$work/trivy" image --download-db-only --timeout 5m
status=0
for image in \
  'postgres@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e' \
  'amazon/aws-cli@sha256:1f09692d3f91a0f41f76c286329fd5ca424b41b586b1853b4206414fb9ca4ac3'; do
  echo "SCAN_IMAGE $image"
  if "$work/trivy" image --image-src remote --platform linux/amd64 --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$image"; then
    echo "PASS_IMAGE $image"
  else
    echo "BLOCKED_IMAGE_SCAN_OR_FINDINGS $image"
    status=1
  fi
done
# Scan actual executable Go build metadata; fail closed if no package inventory.
mkdir "$work/bin"
bash scripts/validation/agency-install-tool.sh age "$work/bin"
bash scripts/validation/agency-install-tool.sh actionlint "$work/bin"
for tool in age age-keygen actionlint; do
  report="$work/$tool.json"
  echo "SCAN_GO_BINARY $tool"
  if "$work/trivy" rootfs --skip-db-update --scanners vuln --list-all-pkgs --severity HIGH,CRITICAL --format json --output "$report" --exit-code 1 --timeout 3m "$work/bin/$tool"; then
    scan_status=0
  else
    scan_status=1
  fi
  if python3 - "$report" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
go=[x for x in r.get("Results",[]) if x.get("Type")=="gobinary"]
assert go and any(x.get("Packages") for x in go), "GO_PACKAGE_INVENTORY_MISSING"
for x in go:
    for v in x.get("Vulnerabilities",[]) or []:
        print(v.get("VulnerabilityID"),v.get("PkgName"),v.get("InstalledVersion"),v.get("FixedVersion"),v.get("Severity"))
assert not any(x.get("Vulnerabilities") for x in go), "GO_VULNERABILITIES_PRESENT"
PY
  then
    if test "$scan_status" = 0; then echo "PASS_GO_BINARY $tool"; else status=1; fi
  else
    echo "BLOCKED_GO_BINARY $tool"
    status=1
  fi
done
# Candidate only. Never use with real credentials; adoption requires separate reviewed pin.
candidate='postgres@sha256:b13f1941cef69ebbd67354088a7c110fa85af3e7ada9fff86f216d3959084c2c'
echo "SCAN_PG19_CANDIDATE $candidate"
if "$work/trivy" image --image-src remote --platform linux/amd64 --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$candidate"; then
  echo "PASS_CANDIDATE_SCAN_NOT_ACTIVATED"
else
  echo "BLOCKED_CANDIDATE_SCAN_OR_FINDINGS"
fi
# Build and scan a derived candidate without secrets. It is never the active pin.
if bash scripts/validation/agency-pg19-candidate.sh "$work" "$work/trivy"; then
  echo PASS_PG19_REMEDIATION_CANDIDATE
else
  echo BLOCKED_PG19_REMEDIATION_CANDIDATE
fi
# Existing PostgreSQL pin still blocks activation.
exit "$status"
