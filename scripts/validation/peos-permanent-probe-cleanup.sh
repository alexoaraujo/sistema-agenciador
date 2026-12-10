#!/usr/bin/env bash
set -euo pipefail
# Sem secrets e sem acesso SQL. Não remover containers de outra execução.
[[ "$GITHUB_REPOSITORY" == alexoaraujo/sistema-agenciador && "$GITHUB_EVENT_NAME" == workflow_dispatch && "$GITHUB_REF" == refs/heads/main ]]
[[ "$GITHUB_WORKFLOW_REF" == alexoaraujo/sistema-agenciador/.github/workflows/peos-permanent-preview-probe.yml@refs/heads/main ]]
[[ "$GITHUB_RUN_ID" =~ ^[1-9][0-9]{0,15}$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]{0,15}$ ]]
[[ "$RUNNER_TEMP" == /* && "$RUNNER_TEMP" != / && -d "$RUNNER_TEMP" && "$(realpath -- "$RUNNER_TEMP")" == "$RUNNER_TEMP" ]]
scope="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
label="label=io.peos.permanent-probe=$scope"
docker_local=(/usr/bin/docker --host unix:///var/run/docker.sock)
status=0
ids=$("${docker_local[@]}" ps -aq --filter "$label") || status=1
if [[ "$status" == 0 && -n "$ids" ]]; then
  while IFS= read -r id; do
    [[ "$id" =~ ^[a-f0-9]{12,64}$ ]] || { status=1; continue; }
    "${docker_local[@]}" rm -f "$id" >/dev/null 2>&1 || status=1
  done <<< "$ids"
fi
remaining=$("${docker_local[@]}" ps -aq --filter "$label") || status=1
[[ -z "$remaining" ]] || status=1
for dir in "$RUNNER_TEMP/peos-permanent-probe-private-$scope" "$RUNNER_TEMP/peos-permanent-probe-toolchain"; do
  rm -rf -- "$dir" || status=1
  [[ ! -e "$dir" && ! -L "$dir" ]] || status=1
done
[[ "$status" == 0 ]] || { echo HOLD_PERMANENT_PROBE_CLEANUP >&2; exit 1; }
echo PASS_PERMANENT_PROBE_RUN_SCOPED_CLEANUP
