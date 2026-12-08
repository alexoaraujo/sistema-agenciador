#!/usr/bin/env bash
set -euo pipefail
umask 077
REPO=alexoaraujo/sistema-agenciador
API="repos/$REPO"
BACKUP=AGENCY-Backup-Custody
READBACK=AGENCY-B2-Readback
RESTORE=AGENCY-Restore-Validation
BUCKET=sistema-agenciador-backups
BUCKET_ID=559262fbf4512aaeaa280611
PREFIX=sistema-agenciador/backups/
REGION=us-east-005
ENDPOINT=https://s3.us-east-005.backblazeb2.com
WRITE_KEY_ID=005522b41aea8610000000013
READ_KEY_ID=005522b41aea8610000000014
RESTORE_KEY_ID=005522b41aea8610000000015
SOURCE_HOST=ep-mute-lab-b6pm6iwg.c-2.sa-east-1.aws.neon.tech
TARGET_HOST=ep-weathered-bread-b63z2akl.c-2.sa-east-1.aws.neon.tech
die(){ echo "BLOCKED_$1" >&2; exit 1; }

python_bin(){
  local candidate
  for candidate in python3 python3.14 python; do
    if command -v "$candidate" >/dev/null 2>&1 &&
       "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)' >/dev/null 2>&1; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

valid_url(){
  local py
  py="$(python_bin)" || return 1
  printf '%s' "$1" | "$py" -c '
import sys
from urllib.parse import urlsplit,parse_qs,unquote
h,d,r=sys.argv[1:4]
try:
 u=urlsplit(sys.stdin.read()); q=parse_qs(u.query,strict_parsing=True,keep_blank_values=True)
 ok=u.scheme in ("postgres","postgresql") and u.hostname==h and u.port in (None,5432) and u.path=="/"+d and unquote(u.username or "")==r and bool(u.password) and not u.fragment and q=={"sslmode":["verify-full"],"channel_binding":["require"]}
except Exception: ok=False
raise SystemExit(0 if ok else 1)
' "$2" "$3" "$4"
}
valid_days(){ [[ "$1" =~ ^[1-9][0-9]?$ ]] && (( 10#$1 <= 90 )); }
valid_key_id(){ [[ "$1" =~ ^[0-9a-f]{25}$ ]]; }
valid_public(){ [[ "$1" =~ ^age1[0-9a-z]{58}$ ]]; }
valid_private(){ [[ "$1" =~ ^AGE-SECRET-KEY-1[0-9A-Z]+$ ]]; }

self_test(){
  local good bad pub priv
  python_bin >/dev/null || die SELFTEST_PYTHON
  good="postgresql://agenciador_backup_login:synthetic@$SOURCE_HOST/agenciador_db?sslmode=verify-full&channel_binding=require"
  valid_url "$good" "$SOURCE_HOST" agenciador_db agenciador_backup_login || die SELFTEST_VALID_URL
  bad="postgresql://agenciador_owner:synthetic@$SOURCE_HOST/agenciador_db?sslmode=verify-full&channel_binding=require"
  if valid_url "$bad" "$SOURCE_HOST" agenciador_db agenciador_backup_login; then die SELFTEST_OWNER_ACCEPTED; fi
  bad="postgresql://agenciador_backup_login:synthetic@$SOURCE_HOST/agenciador_db?sslmode=require&channel_binding=require"
  if valid_url "$bad" "$SOURCE_HOST" agenciador_db agenciador_backup_login; then die SELFTEST_WEAK_TLS_ACCEPTED; fi
  bad="postgresql://agenciador_backup_login:synthetic@$SOURCE_HOST/agenciador_db?sslmode=verify-full"
  if valid_url "$bad" "$SOURCE_HOST" agenciador_db agenciador_backup_login; then die SELFTEST_NO_CHANNEL_BINDING_ACCEPTED; fi
  valid_days 1 && valid_days 30 && valid_days 90 || die SELFTEST_DAYS_VALID
  valid_key_id "$WRITE_KEY_ID" && valid_key_id "$READ_KEY_ID" && valid_key_id "$RESTORE_KEY_ID" || die SELFTEST_B2_KEY_IDS
  if valid_days 0 || valid_days 91 || valid_days 030; then die SELFTEST_DAYS_INVALID; fi
  pub="age1$(printf 'a%.0s' {1..58})"; priv="AGE-SECRET-KEY-1$(printf 'A%.0s' {1..58})"
  valid_public "$pub" && valid_private "$priv" || die SELFTEST_AGE_KEYS
  echo PASS_AGENCY_B2_ENVIRONMENT_HELPER_SELFTEST
}
plan(){
  echo "Repository: $REPO"
  echo "Environments: $BACKUP, $READBACK, $RESTORE"
  echo "Protection: reviewer alexoaraujo; self-review allowed; bypass disabled; only main"
  echo "Backup variables: AGENCY_B2_WRITE_KEY_ID AGENCY_B2_BUCKET AGENCY_B2_BUCKET_ID AGENCY_B2_PREFIX AGENCY_B2_REGION AGENCY_B2_ENDPOINT AGENCY_B2_RETENTION_DAYS"
  echo "Backup secrets: AGENCY_B2_WRITE_KEY AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY AGENCY_BACKUP_DATABASE_URL"
  echo "Readback variables: AGENCY_B2_READ_KEY_ID plus bucket binding variables"
  echo "Readback secrets: AGENCY_B2_READ_KEY"
  echo "Restore variables: AGENCY_B2_RESTORE_KEY_ID plus bucket binding variables"
  echo "Restore secrets: AGENCY_B2_RESTORE_KEY AGENCY_RESTORE_DATABASE_URL AGENCY_BACKUP_DECRYPTION_KEY"
  echo "Retention: explicitly chosen from 1 to 90 Compliance days"
}
admin_check(){
  command -v gh >/dev/null && command -v jq >/dev/null || die REQUIRED_TOOLS
  python_bin >/dev/null || die REQUIRED_PYTHON
  gh auth status --hostname github.com >/dev/null 2>&1 || die GH_AUTH
  [[ "$(gh api user --jq .login)" == alexoaraujo ]] || die WRONG_OPERATOR
  REVIEWER_ID=$(gh api user --jq .id)
  [[ "$REVIEWER_ID" =~ ^[0-9]+$ ]] || die REVIEWER_ID
  [[ "$(gh api "$API" --jq '.permissions.admin // false')" == true ]] || die REPOSITORY_ADMIN_REQUIRED
}
configure_env(){
  local env="$1" base payload current nonmain mains keep id
  base="$API/environments/$env"
  payload=$(jq -n --argjson id "$REVIEWER_ID" '{wait_timer:0,reviewers:[{type:"User",id:$id}],prevent_self_review:false,can_admins_bypass:false,deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}}')
  printf '%s' "$payload" | gh api --method PUT "$base" --input - >/dev/null
  current=$(gh api "$base/deployment-branch-policies")
  nonmain=$(jq -r '.branch_policies[]? | select(.name!="main") | .id' <<<"$current")
  for id in $nonmain; do gh api --method DELETE "$base/deployment-branch-policies/$id" >/dev/null; done
  current=$(gh api "$base/deployment-branch-policies")
  mains=$(jq -r '.branch_policies[]? | select(.name=="main") | .id' <<<"$current")
  keep=""
  for id in $mains; do
    if [[ -z "$keep" ]]; then keep="$id"; else gh api --method DELETE "$base/deployment-branch-policies/$id" >/dev/null; fi
  done
  if [[ -z "$keep" ]]; then printf '{"name":"main"}' | gh api --method POST "$base/deployment-branch-policies" --input - >/dev/null; fi
  echo CONFIGURED_POLICY "$env"
}
setvar(){ gh variable set "$2" --repo "$REPO" --env "$1" --body "$3" >/dev/null; }
putsecret(){
  local env="$1" name="$2" value
  read -r -s -p "Enter $name for $env (hidden): " value </dev/tty || die SECRET_INPUT
  printf '\n' >/dev/tty
  [[ -n "$value" && "$value" != *$'\r'* ]] || die EMPTY_SECRET
  case "$name" in
    AGENCY_BACKUP_DATABASE_URL) valid_url "$value" "$SOURCE_HOST" agenciador_db agenciador_backup_login || die BACKUP_URL_BINDING ;;
    AGENCY_RESTORE_DATABASE_URL) valid_url "$value" "$TARGET_HOST" agenciador_restore_db agenciador_restore_login || die RESTORE_URL_BINDING ;;
    AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY) valid_public "$value" || die AGE_PUBLIC_KEY ;;
    AGENCY_BACKUP_DECRYPTION_KEY) valid_private "$value" || die AGE_PRIVATE_KEY ;;
  esac
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" --env "$env" >/dev/null || die SECRET_WRITE
  unset value
  echo SAVED_SECRET_NAME "$env" "$name"
}
secrets(){
  local env="$1" names name overwrite
  shift
  names=$(gh api "$API/environments/$env/secrets" --jq '.secrets[]?.name')
  overwrite=$(printenv AGENCY_OVERWRITE_SECRETS 2>/dev/null || printf 0)
  for name in "$@"; do
    if grep -Fxq "$name" <<<"$names" && [[ "$overwrite" != 1 ]]; then
      echo PRESERVED_SECRET_NAME "$env" "$name"
    else
      putsecret "$env" "$name"
    fi
  done
}
verify_env(){
  local env="$1" data policies branches names name
  shift
  data=$(gh api "$API/environments/$env")
  jq -e --argjson id "$REVIEWER_ID" '.can_admins_bypass==false and .deployment_branch_policy.custom_branch_policies==true and .deployment_branch_policy.protected_branches==false and any(.protection_rules[]?; .type=="required_reviewers" and .prevent_self_review==false and any(.reviewers[]?; .type=="User" and .reviewer.id==$id))' <<<"$data" >/dev/null || die POLICY_READBACK
  policies=$(gh api "$API/environments/$env/deployment-branch-policies")
  branches=$(jq -r '[.branch_policies[]?.name] | sort | join(",")' <<<"$policies")
  [[ "$branches" == main ]] || die BRANCH_POLICY_READBACK
  names=$(gh api "$API/environments/$env/secrets" --jq '.secrets[]?.name')
  for name in "$@"; do grep -Fxq "$name" <<<"$names" || die SECRET_NAME_READBACK; done
  echo PASS_ENVIRONMENT_POLICY_AND_SECRET_NAMES "$env"
}
verify_var(){
  local env="$1" name="$2" expected="$3" data actual
  data=$(gh api "$API/environments/$env/variables")
  actual=$(jq -r --arg n "$name" '.variables[]? | select(.name==$n) | .value' <<<"$data")
  [[ "$actual" == "$expected" ]] || die VARIABLE_READBACK
}
apply(){
  local days confirm env
  admin_check
  read -r -p "Object Lock COMPLIANCE retention days (1-90; cannot be shortened): " days </dev/tty || die RETENTION_INPUT
  valid_days "$days" || die RETENTION_RANGE
  echo "Only the three B2 Environments will be changed; no Neon data, PR merge or Production deployment."
  read -r -p "Type APPLY B2 ENVIRONMENTS: " confirm </dev/tty || die CONFIRMATION
  [[ "$confirm" == "APPLY B2 ENVIRONMENTS" ]] || die NOT_CONFIRMED
  for env in "$BACKUP" "$READBACK" "$RESTORE"; do configure_env "$env"; done
  for env in "$BACKUP" "$READBACK" "$RESTORE"; do
    setvar "$env" AGENCY_B2_BUCKET "$BUCKET"
    setvar "$env" AGENCY_B2_BUCKET_ID "$BUCKET_ID"
    setvar "$env" AGENCY_B2_PREFIX "$PREFIX"
    setvar "$env" AGENCY_B2_REGION "$REGION"
    setvar "$env" AGENCY_B2_ENDPOINT "$ENDPOINT"
  done
  setvar "$BACKUP" AGENCY_B2_WRITE_KEY_ID "$WRITE_KEY_ID"
  setvar "$READBACK" AGENCY_B2_READ_KEY_ID "$READ_KEY_ID"
  setvar "$RESTORE" AGENCY_B2_RESTORE_KEY_ID "$RESTORE_KEY_ID"
  setvar "$BACKUP" AGENCY_B2_RETENTION_DAYS "$days"
  secrets "$BACKUP" AGENCY_B2_WRITE_KEY AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY AGENCY_BACKUP_DATABASE_URL
  secrets "$READBACK" AGENCY_B2_READ_KEY
  secrets "$RESTORE" AGENCY_B2_RESTORE_KEY AGENCY_RESTORE_DATABASE_URL AGENCY_BACKUP_DECRYPTION_KEY
  verify_env "$BACKUP" AGENCY_B2_WRITE_KEY AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY AGENCY_BACKUP_DATABASE_URL
  verify_env "$READBACK" AGENCY_B2_READ_KEY
  verify_env "$RESTORE" AGENCY_B2_RESTORE_KEY AGENCY_RESTORE_DATABASE_URL AGENCY_BACKUP_DECRYPTION_KEY
  verify_var "$BACKUP" AGENCY_B2_BUCKET "$BUCKET"
  verify_var "$BACKUP" AGENCY_B2_BUCKET_ID "$BUCKET_ID"
  verify_var "$BACKUP" AGENCY_B2_PREFIX "$PREFIX"
  verify_var "$BACKUP" AGENCY_B2_REGION "$REGION"
  verify_var "$BACKUP" AGENCY_B2_ENDPOINT "$ENDPOINT"
  verify_var "$BACKUP" AGENCY_B2_WRITE_KEY_ID "$WRITE_KEY_ID"
  verify_var "$BACKUP" AGENCY_B2_RETENTION_DAYS "$days"
  verify_var "$READBACK" AGENCY_B2_BUCKET "$BUCKET"
  verify_var "$READBACK" AGENCY_B2_BUCKET_ID "$BUCKET_ID"
  verify_var "$READBACK" AGENCY_B2_PREFIX "$PREFIX"
  verify_var "$READBACK" AGENCY_B2_REGION "$REGION"
  verify_var "$READBACK" AGENCY_B2_ENDPOINT "$ENDPOINT"
  verify_var "$READBACK" AGENCY_B2_READ_KEY_ID "$READ_KEY_ID"
  verify_var "$RESTORE" AGENCY_B2_BUCKET "$BUCKET"
  verify_var "$RESTORE" AGENCY_B2_BUCKET_ID "$BUCKET_ID"
  verify_var "$RESTORE" AGENCY_B2_PREFIX "$PREFIX"
  verify_var "$RESTORE" AGENCY_B2_REGION "$REGION"
  verify_var "$RESTORE" AGENCY_B2_ENDPOINT "$ENDPOINT"
  verify_var "$RESTORE" AGENCY_B2_RESTORE_KEY_ID "$RESTORE_KEY_ID"
  echo PASS_AGENCY_B2_ENVIRONMENTS_REGULARIZED
}
mode=--plan
if [[ "$#" -gt 0 ]]; then mode="$1"; fi
case "$mode" in
  --self-test) self_test ;;
  --plan) plan ;;
  --apply) apply ;;
  *) die USAGE ;;
esac
