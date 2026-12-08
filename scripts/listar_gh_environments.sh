#!/usr/bin/env bash
set -euo pipefail
umask 077

REPO="${1:-alexoaraujo/sistema-agenciador}"
if [[ ! "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
  echo "ERRO: repositório inválido." >&2
  exit 2
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "ERRO: GitHub CLI (gh) não encontrado." >&2
  exit 1
fi

if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  echo "ERRO: autenticação GitHub indisponível." >&2
  exit 1
fi

print_scope() {
  local scope="$1" env="${2:-}"
  local -a flags=(--repo "$REPO")
  if [[ -n "$env" ]]; then
    flags+=(--env "$env")
  fi

  printf '\n============================================================\n'
  printf '%s\n' "$scope"
  printf '============================================================\n'

  printf '\n[VARIABLES — nomes e datas; valores omitidos]\n'
  printf 'NOME\tATUALIZADA_EM\n'
  gh variable list "${flags[@]}" --json name,updatedAt \
    --jq '.[] | [.name, .updatedAt] | @tsv'

  printf '\n[SECRETS — nomes e datas; valores não recuperáveis]\n'
  printf 'NOME\tATUALIZADA_EM\n'
  gh secret list "${flags[@]}" --json name,updatedAt \
    --jq '.[] | [.name, .updatedAt] | @tsv'
}

printf 'REPOSITÓRIO: %s\n' "$REPO"
print_scope "REPOSITÓRIO (fora de Environments)"

# Consulta paginada: não omite Environments além da primeira página.
envs="$(gh api --paginate "repos/$REPO/environments?per_page=100" \
  --jq '.environments[].name')"

if [[ -z "$envs" ]]; then
  printf '\nNenhum GitHub Environment encontrado.\n'
else
  while IFS= read -r env; do
    [[ -n "$env" ]] || continue
    print_scope "ENVIRONMENT: $env" "$env"
  done <<< "$envs"
fi
