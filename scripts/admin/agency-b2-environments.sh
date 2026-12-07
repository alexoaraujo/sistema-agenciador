#!/usr/bin/env bash
set -euo pipefail
umask 077

REPO=alexoaraujo/sistema-agenciador
BACKUP=AGENCY-Backup-Custody
READBACK=AGENCY-B2-Readback
RESTORE=AGENCY-Restore-Validation

die(){ printf 'BLOCKED_%s\n' "$1" >&2; exit 1; }

valid_url(){
  printf '%s' "$1" | python3 -c '
import sys
from urllib.parse import urlsplit, parse_qs, unquote
host, database, role = sys.argv[1:4]
try:
    url = urlsplit(sys.stdin.read())
    query = parse_qs(url.query, strict_parsing=True, keep_blank_values=True)
    valid = (
        url.scheme in ("postgres", "postgresql")
        and url.hostname == host
        and url.port in (None, 5432)
        and url.path == "/" + database
        and unquote(url.username or "") == role
        and bool(url.password)
        and not url.fragment
        and query == {"sslmode": ["verify-full"], "channel_binding": ["require"]}
    )
except Exception:
    valid = False
raise SystemExit(0 if valid else 1)
' "$2" "$3" "$4"
}

valid_days(){
  [[ "$1" =~ ^[1-9][0-9]?$ ]] && (( 10#$1 <= 90 ))
}
valid_key_id(){ [[ "$1" =~ ^[0-9a-f]{25}$ ]]; }
valid_public(){ [[ "$1" =~ ^age1[0-9a-z]{58}$ ]]; }
valid_private(){ [[ "$1" =~ ^AGE-SECRET-KEY-1[0-9A-Z]+$ ]]; }

self_test(){
  local host=ep-synthetic-123.c-2.sa-east-1.aws.neon.tech
  local good bad public_key private_key key_id
  good="postgresql://agenciador_backup_login:synthetic@$host/agenciador_db?sslmode=verify-full&channel_binding=require"
  valid_url "$good" "$host" agenciador_db agenciador_backup_login || die SELFTEST_VALID_URL

  bad="postgresql://agenciador_owner:synthetic@$host/agenciador_db?sslmode=verify-full&channel_binding=require"
  if valid_url "$bad" "$host" agenciador_db agenciador_backup_login; then die SELFTEST_OWNER_ACCEPTED; fi

  bad="postgresql://agenciador_backup_login:synthetic@$host/agenciador_db?sslmode=require&channel_binding=require"
  if valid_url "$bad" "$host" agenciador_db agenciador_backup_login; then die SELFTEST_WEAK_TLS_ACCEPTED; fi

  bad="postgresql://agenciador_backup_login:synthetic@$host/agenciador_db?sslmode=verify-full"
  if valid_url "$bad" "$host" agenciador_db agenciador_backup_login; then die SELFTEST_NO_CHANNEL_BINDING_ACCEPTED; fi

  valid_days 1 && valid_days 30 && valid_days 90 || die SELFTEST_DAYS_VALID
  if valid_days 0 || valid_days 91 || valid_days 030; then die SELFTEST_DAYS_INVALID; fi

  key_id="$(printf 'a%.0s' {1..25})"
  valid_key_id "$key_id" || die SELFTEST_KEY_ID
  public_key="age1$(printf 'a%.0s' {1..58})"
  private_key="AGE-SECRET-KEY-1$(printf 'A%.0s' {1..58})"
  valid_public "$public_key" && valid_private "$private_key" || die SELFTEST_AGE_KEYS

  echo PASS_AGENCY_B2_READ_ONLY_HELPER_SELFTEST
}

plan(){
  echo "Repository: $REPO"
  echo "Environments: $BACKUP, $READBACK, $RESTORE"
  echo "Mode: READ_ONLY"
  echo "Bucket: sistema-agenciador-backups"
  echo "Prefix: sistema-agenciador/backups/"
  echo "Region: us-east-005"
  echo "Endpoint: https://s3.us-east-005.backblazeb2.com"
  echo "PostgreSQL: direct/unpooled; sslmode=verify-full; channel_binding=require"
  echo "Provisioning: disabled until current B2 key and Neon endpoint readbacks are reconciled"
  echo "No GitHub, Neon, B2, secret, variable, or Environment API writes are performed"
}

mode=${1:---plan}
case "$mode" in
  --self-test) self_test ;;
  --plan) plan ;;
  --apply) die LEGACY_HELPER_APPLY_DISABLED ;;
  *) die USAGE ;;
esac
