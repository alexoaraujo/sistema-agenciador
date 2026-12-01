#!/usr/bin/env bash
set -euo pipefail
umask 077
tool=$1
dest=$2
mkdir -p "$dest"
dest=$(realpath "$dest")
tmp=$(mktemp -d)
cleanup() {
  local rc=$?
  trap - EXIT
  # Go intentionally creates read-only module cache directories by default.
  # Limit permission remediation to the private mktemp tree; never chmod shared caches.
  if ! find "$tmp" -type d -exec chmod u+w {} + || ! rm -rf -- "$tmp" || test -e "$tmp"; then
    echo BLOCKED_GO_BUILD_CACHE_CLEANUP >&2
    exit 1
  fi
  echo PASS_GO_BUILD_CACHE_CLEANUP
  exit "$rc"
}
trap cleanup EXIT
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 \
  https://go.dev/dl/go1.27.4.linux-amd64.tar.gz -o "$tmp/go.tar.gz"
echo "7226736c2339719cda28fbf3a54d71aa63bcefe376e98cef00034268dab24840  $tmp/go.tar.gz" | sha256sum --check
tar -xzf "$tmp/go.tar.gz" -C "$tmp"
export GOTOOLCHAIN=local GOWORK=off GOENV=off GOFLAGS=-modcacherw GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org
export GOPRIVATE= GONOPROXY= GONOSUMDB= CGO_ENABLED=0 GOOS=linux GOARCH=amd64
export GOBIN="$dest" GOMODCACHE="$tmp/modules" GOCACHE="$tmp/cache"
go="$tmp/go/bin/go"
"$go" version
case "$tool" in
  age)
    "$go" install -trimpath -buildvcs=false filippo.io/age/cmd/age@v1.3.2 filippo.io/age/cmd/age-keygen@v1.3.2
    "$go" version -m "$dest/age" "$dest/age-keygen"
    ;;
  actionlint)
    "$go" install -trimpath -buildvcs=false github.com/rhysd/actionlint/cmd/actionlint@v1.7.12
    "$go" version -m "$dest/actionlint"
    ;;
  gosu)
    "$go" install -trimpath -buildvcs=false github.com/tianon/gosu@29b939aa5bd4dc588af765b8248f6e39150d2565
    "$go" version -m "$dest/gosu"
    ;;
  *) exit 2;;
esac
