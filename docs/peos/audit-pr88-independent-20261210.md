# PEOS — auditoria independente da PR #88

Data: 2026-12-10  
Escopo: revisão estática e reconciliação de evidências da PR #88, sem alteração da PR original.

## Identidade auditada

- Repositório: `alexoaraujo/sistema-agenciador`
- PR: #88 — aberta, Draft, não integrada
- Branch: `audit/peos-permanent-probe-contract-20261209`
- Head auditado: `ad82f860bd7fb0d0b77f5195548c08d81cee15bc`
- Base `main`: `54ea9b180a1996c942cfa850690acca7e55efa91`
- Inventário GitHub: 115 arquivos (7.034 adições, 3 remoções)
- Branch de trabalho desta auditoria: `audit/peos-pr88-independent-audit-20261210`, criada a partir da SHA da main acima.

## Evidências GitHub observadas

No head `ad82f860bd7fb0d0b77f5195548c08d81cee15bc`, foram listadas 11 execuções de workflows de pull_request. Todas estavam concluídas com conclusão `success`. Isso não demonstra que os jobs protegidos executaram: nas execuções examinadas, os jobs de dispatch/probe/live estavam `skipped`.

Os workflows específicos PEOS executaram os jobs de contrato. Os jobs condicionados a `workflow_dispatch`, branch `main` e SHA aprovado não foram exercitados pelo evento pull_request.

O combined status do commit apresenta os dois contextos Vercel como `failure`, ambos apontando para o limite diário de deployments do plano atual. Portanto, CI de Actions aprovado não equivale a todos os checks de PR aprovados.

## Achados e classificação

### PEOS-88-01 — E2E operacional intencionalmente indisponível
Severidade: bloqueador de admissão, não vulnerabilidade confirmada.

O workflow `.github/workflows/peos-permanent-preview-e2e.yml` executa preflight de configuração e valida toolchain, mas termina explicitamente com `HOLD_E2E_LIVE_EXECUTOR_NOT_INSTALLED` e código de saída 1. O módulo `permanent-e2e-executor.mjs` implementa apenas dispatch/preflight. Não há execução live de Chromium/Auth0/CRUD neste workflow.

Impacto: não é possível certificar o E2E permanente nem a admissão operacional com esta PR. A condição fail-closed deve ser preservada até existir executor completo, revisão independente e testes reais.

### PEOS-88-02 — Probe live ainda não comprovado
Severidade: bloqueador de evidência.

O workflow do Probe possui caminho de dispatch protegido e código para readback e consultas PG19 somente leitura/advisory locks. Porém, as execuções de pull_request observadas não executaram os jobs `audit` e `protected-probe`. O run #143 do workflow Probe concluiu com sucesso no nível do workflow, mas `protected-probe` foi `skipped`.

Impacto: os contratos e testes offline não comprovam o Probe Neon live. Não emitir PASS operacional com base nesse run.

### PEOS-88-03 — Custódia B2 não é prova operacional por si só
Severidade: bloqueador de evidência.

Os módulos de journal, B2, readback, assinatura e recuperação distinguem corretamente contratos de evidência operacional em seus retornos (`NOT_ATTESTED`, `liveExecutionAuthorized:false`). Adaptadores e callbacks injetáveis são contratos de composição; sua presença não prova configuração independente, execução remota, identidade separada, retenção efetiva nem recuperação realizada.

Impacto: exigir execução real com identidades distintas de writer/reader, versão imutável, retenção Compliance observada remotamente, verificação criptográfica dos bytes e recuperação a partir da cabeça externa autenticada.

### PEOS-88-04 — Check Vercel bloqueado por limite do plano
Severidade: bloqueio de CI externo, não falha de código demonstrada.

Os dois contextos Vercel do head atual apontam para `upgradeToPro=build-rate-limit`. Não alterar configuração, credenciais ou Production para contornar o limite. Reexecutar somente após janela de quota ou estratégia de build autorizada.



### PEOS-88-08 — Filtros `paths` não cobrem todos os executáveis chamados pelos workflows
Severidade: média; risco de CI não disparar após alteração de dependência.

Os dois workflows PEOS chamam `scripts/validation/agency-custody-audit.sh`, `scripts/validation/agency-toolchain-handoff.py` e `scripts/validation/agency-install-tool.sh` (o Probe chama diretamente o instalador actionlint/age; o E2E chama auditoria e handoff), mas esses caminhos não aparecem nos respectivos filtros `pull_request.paths`. Também não há cobertura explícita para todos os fixtures de runtime e arquivos de configuração de deploy que são consumidos por módulos importados. Uma alteração futura nesses helpers pode não disparar os contratos PEOS, criando uma lacuna de regressão.

Correção recomendada: enumerar todos os scripts, fixtures, workflows e configurações transitivamente consumidos pelos jobs; ou remover o filtro seletivo para esses workflows de segurança. Adicionar um teste de contrato que falhe se um executável/import crítico ficar fora do conjunto de paths.

### PEOS-88-09 — Permissão OIDC ausente para a futura composição de custódia E2E
Severidade: bloqueador de integração futura; não é bypass explorável no estado atual.

O módulo `createPreparedOidcIssuer` depende de `ACTIONS_ID_TOKEN_REQUEST_URL` e `ACTIONS_ID_TOKEN_REQUEST_TOKEN` para solicitar identidade OIDC. O workflow `.github/workflows/peos-permanent-preview-e2e.yml` não declara `id-token: write` nem no nível do workflow nem no job `protected-configuration`; suas permissões explícitas são `contents: read` e `actions: read`. Assim, se o executor protegido passar a chamar o issuer, a emissão OIDC será recusada pelo GitHub Actions.

Correção recomendada: não ampliar permissões agora, pois o workflow ainda termina deliberadamente em `HOLD_E2E_LIVE_EXECUTOR_NOT_INSTALLED`. Quando o executor live for implementado e revisado, conceder `id-token: write` somente ao job mínimo que precisa emitir o token, mantendo o restante sem essa permissão, e testar audience/sub/claims exatos.

### PEOS-88-07 — Contagens de testes revalidadas no head atual
Severidade: observação resolvida por readback de logs.

No head `ad82f860bd7fb0d0b77f5195548c08d81cee15bc`, os logs dos jobs dos runs `48461812785` (Probe) e `48461812655` (E2E) confirmam, respectivamente, 417/417 contratos do Probe e 231/231 contratos E2E, ambos com zero falhas e zero testes ignorados. O job Probe executou ainda o roundtrip age sintético (1/1 PASS). O job E2E executou Chromium real no runner descartável e aprovou o teste de callback/redirect GET/POST e escopo de token. Esses resultados são do SHA atual, ao contrário das contagens históricas 392/206.

Limite: esses números comprovam apenas os testes dos jobs `contract`. Os jobs `audit`, `protected-probe` e `protected-configuration` foram `skipped` no evento `pull_request`; portanto não comprovam conexão live Neon, Auth0 ou B2.

### PEOS-88-05 — Não confundir contrato de recibo com autenticidade da evidência
Severidade: alta para admissão.

O contrato `verifyProbePrerequisite` declara expressamente que valida forma, não autenticidade; a própria implementação exige transporte futuro para recuperar artefato imutável e jobs do run/attempt exatos. Essa fronteira precisa ser concluída antes de aceitar um recibo como pré-requisito de E2E.

## Controles revisados e preservados

- A PR #88 permanece Draft e não integrada.
- Nenhuma alteração foi feita na branch da PR #88.
- Nenhum workflow protegido foi disparado.
- Nenhuma conexão live Auth0, Neon ou B2 foi iniciada nesta auditoria.
- Nenhum segredo, variável, ruleset, branch permanente ou configuração Production foi alterado.
- Os secrets genéricos Auth0 permanecem preservados.
- O Probe mantém intenção de leitura/rollback e não deve ser convertido em teste de escrita.
- Nenhum job `skipped` foi reclassificado como PASS.

## Próximas correções isoladas

1. Implementar executor E2E em branch separada, mantendo a PR #88 intacta.
2. Separar preflight de configuração, execução live e admissão; cada etapa deve produzir evidência imutável ligada a SHA, deployment, run e attempt.
3. Implementar recuperação autenticada do recibo Probe a partir de artefatos do run exato, não de input manual ou marcador de log.
4. Fechar o ciclo B2 com leitura de versão específica e validação de retenção remota; comprovar recuperação independente.
5. Criar testes negativos para evidência expirada, revogada, duplicada, de SHA/run divergente, artefato ausente, alias trocado, cleanup parcial e falha após commit CAS.
6. Reexecutar CI e revisão independente no SHA final; manter os checks Vercel em falha até resolver o limite de quota.
7. Somente após gates e autorização específica, executar dispatch protegido e Probe/E2E reais.

## Decisão

**HOLD — não integrar PR #88.**  
Esta auditoria registra bloqueios e limites de evidência; não certifica admissão operacional. A branch desta auditoria é documental e independente da PR original.


## Correção isolada preparada — filtros de disparo dos workflows

- Branch: `fix/peos-pr88-workflow-path-coverage-20261210`
- Base: head original da PR #88 `ad82f860bd7fb0d0b77f5195548c08d81cee15bc`
- Arquivos alterados: somente os dois workflows PEOS.
- Correção: incluir os helpers `agency-custody-audit.sh`, `agency-toolchain-handoff.py`, `agency-install-tool.sh` e fixtures `test/fixtures/peos-runtime-attestation/**` nos filtros `pull_request.paths` dos workflows Probe e E2E.
- Commits: `547e0732573ce1326f282970437cf503e22bb20a` (Probe) e `b026d8440797faa0092a40e69d0c6aefda61ad0c` (E2E).
- Estado: preparado isoladamente; ainda sem execução de CI nesta branch, sem PR aberta, sem merge e sem alteração da PR #88.

A correção não altera permissões OIDC, secrets, Environment, branch protection, execução live, Neon, B2, Auth0 ou Production. A permissão `id-token: write` permanece como requisito futuro condicionado à implementação e revisão do executor live.
