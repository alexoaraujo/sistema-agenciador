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
aws_cli_image='peos-aws-cli:2.43.6-al2023-20261209'
docker pull amazon/aws-cli:2.43.6
base_digest="$(docker image inspect --format='{{index .RepoDigests 0}}' amazon/aws-cli:2.43.6)"
[[ "$base_digest" =~ ^amazon/aws-cli@sha256:[a-f0-9]{64}$ ]] || { echo "AWS_CLI_BASE_DIGEST_INVALID" >&2; exit 1; }
expected_base_digest='amazon/aws-cli@sha256:79f6b42c51f4a3666db5f387a68c997e68910d2f1224183381cf6f39e947bbb9'
[[ "$base_digest" == "$expected_base_digest" ]] || { echo "AWS_CLI_BASE_DIGEST_MISMATCH" >&2; exit 1; }
printf 'AWS_CLI_BASE_IMMUTABLE_REF=%s\\n' "$base_digest"
docker build --pull --file scripts/validation/Dockerfile.aws-cli --tag "$aws_cli_image" .
docker image inspect --format='AWS_CLI_PATCHED_IMAGE_ID={{.Id}}' "$aws_cli_image"
docker run --rm --entrypoint /bin/sh "$aws_cli_image" -c 'rpm -q glibc glibc-common glibc-minimal-langpack libyaml'
docker run --rm "$aws_cli_image" --version
echo "SCAN_IMAGE $aws_cli_image"
if "$work/trivy" image --image-src docker --platform linux/amd64 --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$aws_cli_image"; then
  echo "PASS_IMAGE $aws_cli_image"
else
  echo "BLOCKED_IMAGE_SCAN_OR_FINDINGS $aws_cli_image"
  status=1
fi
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
# Only the corrected image will be used by the external executor.
test "$status" = 0
bash scripts/validation/agency-pg19-candidate.sh "$work" "$work/trivy" "${1:-}"
echo PASS_CUSTODY_TOOLCHAIN_AUDIT