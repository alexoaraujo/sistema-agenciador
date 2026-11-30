#!/usr/bin/env bash
set -euo pipefail
umask 077
tool=$1
dest=$2
mkdir -p "$dest"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
case "$tool" in
  age)
    url=https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-linux-amd64.tar.gz
    digest=cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10
    ;;
  actionlint)
    url=https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz
    digest=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
    ;;
  *) exit 2;;
esac
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 "$url" -o "$tmp/tool.tar.gz"
echo "$digest  $tmp/tool.tar.gz" | sha256sum --check
if test "$tool" = age; then
  tar -xzf "$tmp/tool.tar.gz" -C "$tmp" age/age age/age-keygen
  install -m 700 "$tmp/age/age" "$tmp/age/age-keygen" "$dest/"
  "$dest/age" --version
else
  tar -xzf "$tmp/tool.tar.gz" -C "$tmp" actionlint
  install -m 700 "$tmp/actionlint" "$dest/"
  "$dest/actionlint" -version
fi
