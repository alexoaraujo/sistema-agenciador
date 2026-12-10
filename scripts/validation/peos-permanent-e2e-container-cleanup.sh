#!/usr/bin/env bash
set -euo pipefail
# Cleanup de containers do próprio run/attempt. Não exclui journal, toolchain,
# objetos B2, usuários Auth0 ou dados Neon. Não constitui prova de custódia.
[[ "$GITHUB_REPOSITORY" == alexoaraujo/sistema-agenciador && "$GITHUB_EVENT_NAME" == workflow_dispatch && "$GITHUB_REF" == refs/heads/main ]]
[[ "$GITHUB_WORKFLOW_REF" == alexoaraujo/sistema-agenciador/.github/workflows/peos-permanent-preview-e2e.yml@refs/heads/main ]]
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ && "$GITHUB_WORKFLOW_SHA" == "$GITHUB_SHA" ]]
[[ "$GITHUB_RUN_ID" =~ ^[1-9][0-9]{0,15}$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]{0,15}$ ]]
scope="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
label="label=io.peos.permanent-e2e=$scope"
docker_local=(/usr/bin/docker --host unix:///var/run/docker.sock)
status=0
ids=$("${docker_local[@]}" ps -aq --no-trunc --filter "$label") || status=1
if [[ "$status" == 0 && -n "$ids" ]]; then
  while IFS= read -r id; do
    [[ "$id" =~ ^[a-f0-9]{64}$ ]] || { status=1; continue; }
    observed=$("${docker_local[@]}" container inspect --format '{{.Id}} {{.Name}} {{index .Config.Labels "io.peos.permanent-e2e"}}' "$id") || { status=1; continue; }
    read -r actual name actual_scope extra <<< "$observed"
    [[ "$actual" == "$id" && "$actual_scope" == "$scope" && -z "$extra" ]] || { status=1; continue; }
    [[ "$name" =~ ^/peos-permanent-audit-[a-f0-9]{32}$ || "$name" =~ ^/peos-e2e-b2-$scope-[a-f0-9]{24}$ ]] || { status=1; continue; }
    "${docker_local[@]}" rm -f "$id" >/dev/null 2>&1 || status=1
  done <<< "$ids"
fi
remaining=$("${docker_local[@]}" ps -aq --no-trunc --filter "$label") || status=1
[[ -z "$remaining" ]] || status=1
[[ "$status" == 0 ]] || { echo HOLD_PERMANENT_E2E_CONTAINER_CLEANUP >&2; exit 1; }
echo PASS_PERMANENT_E2E_CONTAINER_CLEANUP_ONLY
