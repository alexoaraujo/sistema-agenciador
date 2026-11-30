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
  'amazon/aws-cli@sha256:1f09692d3f91a0f41f76c286329fd5ca424b41b586b1853b4206414fb9ca4ac3' \
  'rhysd/actionlint@sha256:887a259a5a534f3c4f36cb02dca341673c6089431057242cdc931e9f133147e9'; do
  echo "SCAN_IMAGE $image"
  if "$work/trivy" image --image-src remote --platform linux/amd64 --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 5m "$image"; then
    echo "PASS_IMAGE $image"
  else
    echo "BLOCKED_IMAGE_SCAN_OR_FINDINGS $image"
    status=1
  fi
done
# Audit installed age executables for embedded language dependencies and exact signed package.
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends age=1.1.1-1ubuntu0.24.04.3
test "$(dpkg-query -W -f='${Version}' age)" = '1.1.1-1ubuntu0.24.04.3'
mkdir "$work/age"
cp /usr/bin/age /usr/bin/age-keygen "$work/age/"
if "$work/trivy" fs --skip-db-update --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --timeout 3m "$work/age"; then
  echo PASS_AGE_EMBEDDED_DEPENDENCIES_SCAN
else
  echo BLOCKED_AGE_SCAN_OR_FINDINGS
  status=1
fi
# This scan does not prove the security of the complete hosted runner OS or provider.
exit "$status"
