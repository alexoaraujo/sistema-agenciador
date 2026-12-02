# Auditoria integral — Sistema Agenciador

**Data da auditoria:** 2026-12-02  
**Repositório:** `alexoaraujo/sistema-agenciador`  
**Branch de auditoria:** `audit/p0-integral-20261202`  
**Base da branch de auditoria:** PR #12, SHA `e61dabab341df8857d4389fee8165b1356b03475`  
**SHA da main examinado:** `e35921a3e2ac7428782d26ecdae96d78b0e335f3`  
**PR #2:** `4e71bbb44b3cea7fc03c472f9ef5101fe063e416`  
**PR #12:** `e61dabab341df8857d4389fee8165b1356b03475`

## Decisão executiva

**BLOCKED — não elegível para integração final ou Production.**

A fundação apresenta evidências positivas reais de CI, Auth0 E2E e backup/restauração B2. Entretanto, há bloqueios de segurança, custódia, validação do executor PostgreSQL 19 e completude funcional. Production permaneceu sem alterações; nenhuma PR foi integrada durante esta auditoria.

## P0 — inventário

O snapshot da PR #12 contém **100 arquivos** e 27 diretórios:

| Área | Quantidade |
|---|---:|
| Workflows GitHub Actions | 10 |
| Migrations PostgreSQL | 7 |
| Arquivos SQL de validação | 4 |
| Documentação | 27 |
| Scripts | 18 |
| Código da aplicação, bibliotecas, testes e ferramentas | 23 |
| Arquivos de raiz | 10 |
| **Total** | **100** |

Foram inventariados os arquivos de aplicação, bibliotecas, migrations, validações SQL, workflows, scripts, testes, documentação, lockfiles e configurações. Lockfiles foram analisados estruturalmente e por dependências; não foram tratados como código executável.

## Evidências positivas

| Evidência | Execução | Resultado |
|---|---|---|
| Auth0 + Vercel + Neon E2E | Run `46845685043`, SHA PR #2 | PASS |
| Backup criptografado, readback e restore PostgreSQL 19 | Run `46830445452`, SHA main | PASS |
| Seis workflows da PR #12 | SHA PR #12 | PASS |
| Testes financeiros locais de concorrência e recuperação | PR #12 | PASS |
| Leitura SQL do runtime Neon | Branch P2 runtime | 10 tabelas, 31 políticas, exatamente 5 políticas runtime |
| Restauração | Branch P2 restore | 7 migrations, 10 tabelas, fingerprint correspondente |

A execução Auth0 comprovou 401 anônimo, 403 não proprietário, 200 proprietário, CRUD HTTP dos cinco módulos, logout e expiração natural da sessão. O E2E não comprova MFA nem o ciclo financeiro completo.

O backup B2 validou upload criptografado, readback independente, fingerprint, retenção Compliance e restauração PostgreSQL 19. O backup testado usa branch sintética P2, não dados Production.

## Achados prioritários

| ID | Severidade | Achado | Estado |
|---|---|---|---|
| AUD-001 | HIGH | `DATABASE_URL` secreta global em Preview Vercel, sem `gitBranch`, coexistindo com cópia específica da branch. A credencial pode ficar disponível a outros deployments Preview. | OPEN — requer readback de dependências e remoção/rotação controlada |
| AUD-002 | HIGH | Neon Production é branch padrão, mas `protected=false`; conexões públicas estão habilitadas, sem allowlist IP. | OPEN — alteração administrativa não executada |
| AUD-003 | HIGH | Runtime preflight na main falhou nos runs `46838987351` e `46839362116` antes do protected-probe. O candidato PG19 continha BusyBox `1.37.0-r31`, com três achados HIGH de `CVE-2026-140044`; versão corrigida indicada: `1.37.0-r32`. | FIX VERIFIED NA PR #27 — scan do candidato atualizado encontrou zero vulnerabilidades; main ainda permanece no SHA afetado até integração controlada e protected-probe |
| AUD-004 | HIGH | O workflow P2 emitia um check chamado `auth0-neon-e2e` que podia ser ignorado por condição de branch. O mesmo contexto é requerido pelo ruleset main. Jobs ignorados podem contar como sucesso em checks obrigatórios. | FIX VERIFIED NA PR #27 — renomeado para `p2-runtime-auth0-scope`; check de escopo separado do E2E obrigatório |
| AUD-005 | HIGH | Não existe backup Production recorrente. O workflow B2 atual é manual (`workflow_dispatch`) e valida branch sintética; não constitui DR operacional de Production. Neon history retention observada: 6 horas. | OPEN — requer desenho e credenciais dedicadas |
| AUD-006 | HIGH | Funções de recebimento e estorno de comissão existem no banco, mas não há endpoints HTTP nem interface para liquidação. Fretes com comissão positiva não têm ciclo financeiro completo na UI. | OPEN — desenvolvimento funcional |
| AUD-007 | HIGH | A comprovação de entrega guarda referência e SHA-256, mas não faz upload nem valida existência/integridade do objeto em B2. | OPEN — desenvolvimento funcional |
| AUD-008 | MEDIUM | Três branches de validação P0 e respectivos endpoints permanecem sem expiração. A branch de concorrência contém `agenciador_backup_login` com senha definida e SELECT em nove tabelas sintéticas. | OPEN — decidir retenção/lease; não excluir automaticamente |
| AUD-009 | MEDIUM | Protected-probe de concorrência Neon não foi comprovado; o workflow PR mais recente executou contrato estático e ignorou o probe protegido. | OPEN |
| AUD-010 | MEDIUM | Helper `agency-b2-environments.sh` mantinha hosts antigos, incluindo endpoint de restore ausente, e uma rotina de provisionamento incompatível com o readback atual. | MITIGATED ON PR #27 — o modo mutável `--apply` foi removido; `--plan` e `--self-test` são somente leitura. O readback atual dos Environments continua obrigatório antes de qualquer provisionamento futuro. |
| AUD-011 | MEDIUM | Guard runtime verificava nomes e atributos de funções, mas não rejeitava políticas adicionais atribuídas a runtime/PUBLIC. | FIX VERIFIED NA PR #27 — conjunto exato de cinco políticas; readback SQL no runtime retornou todas as condições verdadeiras |
| AUD-012 | MEDIUM | E2E tinha `primaryError` declarado no escopo errado; falhas no fluxo podiam mascarar a causa original durante cleanup. | FIX VERIFIED NA PR #27 — Foundation CI e 24 testes aprovados |
| AUD-013 | MEDIUM | Helper de domínio permitia cancelamento após confirmação e aceitava booleano como comprovação de entrega, divergindo das regras PostgreSQL. | FIX VERIFIED NA PR #27 — Foundation CI e testes de regressão aprovados |
| AUD-014 | MEDIUM | `owner-db.ts` mantém validação de conexão/schema menos estrita que o binding operacional e aceita perfis históricos 0005/0006. | OPEN — revisar sem quebrar endpoint de autorização |
| AUD-015 | MEDIUM | O transporte da aplicação usa Neon serverless sobre HTTPS; o probe libpq separado comprova TLS/channel binding no probe, não no transporte HTTP da aplicação. | OPEN — distinção documentada |
| AUD-016 | MEDIUM | MFA e políticas administrativas do tenant Auth0 não foram lidas diretamente; o E2E não testa MFA. | BLOCKED — readback administrativo indisponível |
| AUD-017 | MEDIUM | Não há evidência de scan de secrets no histórico Git, SAST de código e auditoria automatizada de licenças. | OPEN |
| AUD-018 | MEDIUM | O modelo operacional não contempla identificadores e validade documental completos (CNPJ, CPF, CNH, RENAVAM, vencimentos de CNH/CRLV); a conferência atual é apenas timestamp. | OPEN — desenvolvimento funcional |

| AUD-019 | HIGH | O guard verifica existência, owner, SECURITY DEFINER, search_path e privilégios das funções, mas não compara hashes dos corpos SQL das funções críticas com manifesto confiável. Uma alteração direta de `prosrc` pode não ser detectada pela attestation atual. | OPEN — criar manifesto de hashes de funções e validar no probe |
| AUD-020 | MEDIUM | APIs de criação não implementam chave de idempotência; listagens têm limite de 100 registros sem paginação/cursor, e não há rate limiting na camada HTTP. | OPEN — hardening de APIs |
| AUD-021 | MEDIUM | O baseline HTTP não incluía todos os headers de proteção e não tinha teste de resposta real. | PARTIAL FIX VERIFIED ON PR #27 SHA `055450020c4250a7e8ce74aa4b4034319f8286cb` — `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-Robots-Tag` e `Cache-Control: no-store` foram configurados e verificados no smoke test HTTP. CSP e HSTS permanecem deliberadamente pendentes de nonce/Auth0 compatibility e revisão de domínio Production. |
| AUD-022 | MEDIUM | Backup/restore P2 valida o schema `agency`, dados, ACL e RLS; não comprova restauração integral de globals/roles/extensions e configuração do cluster Neon a partir de zero. | OPEN — ampliar DR antes de Production |

| AUD-023 | HIGH | Os jobs protegidos P2 runtime e Neon concurrency executam somente por `workflow_dispatch` na main; em PR, `preflight`/`protected-probe` são ignorados. Assim, não há prova real das credenciais protegidas no SHA candidato antes da integração. | OPEN — criar Environment de validação isolado ou política de branch protegida para auditoria, sem expor secrets a forks |
| AUD-024 | HIGH | O alias `sistema-agenciador.vercel.app` está vinculado a um deployment READY `target=production` da branch `feat/p0-domain-foundation`, SHA `551e49a74d0d981e6522accd53f261cd27163161`, e não à `main` atual (`e35921a`). | OPEN — divergência de origem Production; preservar deployment atual e exigir decisão explícita de promoção/rollback |

## Readback Neon

Projeto `shiny-waterfall-35503890`, PostgreSQL 19, região `sa-east-1`.

- Production `br-muddy-sound-b6kuslay`: branch padrão, sem schema operacional `agency` e sem roles operacionais; proteção de branch desativada.
- P2 source `br-polished-tooth-b6ke4bjm`, restore `br-quiet-dust-b6udb4oq` e runtime `br-delicate-hat-b6ge4zrf`: ativos, endpoints idle/unpooled, expiração `2026-12-03T00:00:00Z`.
- Branches legadas P0: `validation/p0-pg19-20261128`, `validation/p0-reconcile-0c681c8`, `validation/p0-concurrency-ca7a68d`; sem TTL.
- A branch legada `br-solitary-thunder-b6so48xo` e endpoint `ep-weathered-bread-b63z2akl` não aparecem no readback atual.

O runtime P2 apresentou 10 tabelas, 31 políticas e exatamente cinco políticas atribuídas a `agenciador_runtime`; não foram observadas políticas runtime/PUBLIC adicionais no readback atual.

## Readback Vercel

Projeto `sistema-agenciador`:

- Preview da branch `feat/p0-domain-foundation` READY e vinculado ao SHA E2E.
- Deployment mais recente da branch de custódia PR #12 também READY em Preview.
- Nenhuma variável Production oculta foi reportada (`hiddenProductionEnvCount=0`); o inventário de variáveis retornou somente Preview.
- O alias Production `sistema-agenciador.vercel.app` está associado ao deployment `dpl_GrjvxC9ZY1YW7jrcdPXEQoZkKT4Q`, READY, target `production`, branch `feat/p0-domain-foundation`, SHA `551e49a74d0d981e6522accd53f261cd27163161`, criado em `2026-11-30T00:09:02Z`. O deployment inclui o alias principal e o alias Git dessa branch. A lista de 16 deployments Production retornou 1 READY, 13 CANCELED e 2 ERROR. Nenhum foi alterado nesta auditoria.
- Essa origem não coincide com a main atual (`e35921a`); tratar como divergência existente, não como autorização para redeploy/rollback.
- `DATABASE_URL`, `AGENCY_DB_HOST` e `APP_BASE_URL` têm cópias Preview globais sem branch, além de cópias específicas de `feat/p0-domain-foundation`.
- Valores secretos não foram descriptografados nem incluídos neste relatório.

## Readback complementar — 02/12/2026

### PR #27 e Vercel

- PR #27: aberta, não integrada, base `fix/p2-custody-binding-contract-20261201`; no snapshot de 02/12 às 11:54Z, head `7935446d2caf013e1211afc87d9eb5a71cc63828`, `mergeable=true`, `mergeable_state=clean`.
- Os seis workflows associados ao SHA `7935446d` terminaram `success`: custody vulnerability audit (`46875887873`), P2 direct runtime preflight (`46875887763`), backup contract (`46875887968`), Foundation CI (`46875888103`), P0 financial concurrency/recovery (`46875887908`) e Neon concurrency preflight (`46875887843`).
- Nos workflows P2 runtime e Neon concurrency, os jobs `preflight` e `protected-probe` foram `skipped`; portanto, não constituem PASS protegido. O workflow P2 também marcou `p2-runtime-auth0-scope` como `skipped`, e o E2E Auth0 do Foundation CI foi `skipped` para esta PR de auditoria.
- Preview PR #27: deployment `dpl_H8D4cvuEfLhRvUwAsyq2QhtDM694`, READY, SHA `7935446d`.
- Preview PR #12: deployment `dpl_8kyTeosvUnems5xwL7io5FfJpgdb`, READY, SHA `e61dabab` (branch `fix/p2-custody-binding-contract-20261201`).
- Preview PR #2: deployment `dpl_8xwJ2ZWmjibTgvtBx6gREjvLNdjd`, READY, SHA `4e71bbb`.
- Main permanece em `e35921a3e2ac7428782d26ecdae96d78b0e335f3`; PRs #2, #12 e #27 permanecem abertas e não integradas.

### P2 runtime — sessão real do role via Neon

O conector Neon abriu sessão como `agenciador_runtime_login` na branch `br-delicate-hat-b6ge4zrf` (PostgreSQL 19.0). Em transação read-only, após `SET LOCAL ROLE agenciador_runtime` e identidade issuer/subject deliberadamente inválida:
- RLS retornou zero registros para companies, drivers, vehicles, loads e freights.
- O role não tinha SELECT em audit_events, commission_receipts, commission_reversals ou commission_ledger.

Isso é evidência adicional de role/RLS, mas **não substitui** libpq em runner protegido com `sslmode=verify-full` e `channel_binding=require`, nem valida lease/endpoint/manifesto no executor real.

### Concorrência remota — tentativa não aprovada

A role `agenciador_concurrency_login` conecta à branch P0 de concorrência, sem membership em roles de aplicação e sem USAGE no schema `agency`; isso é intencional e exigido pelo guard do script `agency-neon-concurrency.py`, que é um probe read-only de conexão/lock. O script protegido cria dois clientes `psql` separados e exige PIDs distintos, TLS `verify-full`, `channel_binding=require`, exclusividade de advisory lock, bloqueio/handoff e ausência de resíduos. Duas chamadas simultâneas ao Neon SQL connector, usando advisory lock e `pg_sleep(2)`, retornaram o mesmo backend PID `4105` e tempos iguais de aproximadamente 2002 ms; o conector não prova sessões independentes. Como o job protegido permaneceu `skipped`, o probe real continua BLOCKED, não PASS. A concorrência financeira de negócio é coberta separadamente pelo workflow `financial-concurrency-recovery`, aprovado em PostgreSQL 19 sintético.

### Inventário P0 legado

A cadeia de branches e endpoints é:

| Branch | Parent | Endpoint | Estado | Expiração |
|---|---|---|---|---|
| `br-damp-bar-b60ylf1z` — validation/p0-pg19-20261128 | production `br-muddy-sound-b6kuslay` | `ep-spring-sun-b6kyphkb` | ready / idle RW unpooled | sem TTL |
| `br-morning-paper-b6xw7sgs` — validation/p0-reconcile-0c681c8 | `br-damp-bar-b60ylf1z` | `ep-falling-hall-b624xkdu` | ready / idle RW unpooled | sem TTL |
| `br-sparkling-mud-b6v9obbj` — validation/p0-concurrency-ca7a68d | `br-morning-paper-b6xw7sgs` | `ep-mute-lab-b6pm6iwg` | ready / idle RW unpooled | sem TTL |

Nenhuma dessas branches/endpoints foi alterada. Na branch P0 de concorrência:
- `agenciador_concurrency_login` e `agenciador_backup_login` têm senha configurada e `VALID UNTIL` nulo.
- `agenciador_backup_login` possui SELECT nas nove tabelas de `agency`.
- `agenciador_concurrency_login` não tem membership em roles de aplicação nem USAGE no schema `agency`.
- `agency.schema_migrations` não existe nas três branches P0 examinadas.
- A cadeia parent-child exige limpeza na ordem folha → pai, somente após confirmar que nenhum workflow/Environment ainda depende dela.

Os endpoints estão idle, mas habilitados. Não foram desabilitados, rotacionados ou excluídos.

### Vercel — inventário Preview completo

Readback sem descriptografar valores; `hiddenProductionEnvCount=0`.

| Chave | Target | gitBranch | Tipo |
|---|---|---|---|
| `AGENCY_OPERATIONAL_API_ENABLED` | Preview | feat/p0-domain-foundation | plain |
| `AGENCY_OPERATIONAL_BRANCH_ID` | Preview | feat/p0-domain-foundation | plain |
| `AGENCY_OPERATIONAL_ENDPOINT_ID` | Preview | feat/p0-domain-foundation | plain |
| `AGENCY_OPERATIONAL_DB_HOST` | Preview | feat/p0-domain-foundation | plain |
| `AGENCY_OPERATIONAL_APPROVED_SHA` | Preview | feat/p0-domain-foundation | plain |
| `AGENCY_OPERATIONAL_LEASE_EXPIRES_AT` | Preview | feat/p0-domain-foundation | plain |
| `AGENCY_OWNER_SUB` | Preview | feat/p0-domain-foundation | encrypted |
| `DATABASE_URL` | Preview | **global (null)** | sensitive |
| `DATABASE_URL` | Preview | feat/p0-domain-foundation | sensitive |
| `AGENCY_DB_HOST` | Preview | **global (null)** | encrypted |
| `AGENCY_DB_HOST` | Preview | feat/p0-domain-foundation | plain |
| `APP_BASE_URL` | Preview | **global (null)** | encrypted |
| `APP_BASE_URL` | Preview | feat/p0-domain-foundation | plain |
| `AUTH0_CLIENT_SECRET` | Preview | feat/p0-domain-foundation | sensitive |
| `AUTH0_SECRET` | Preview | feat/p0-domain-foundation | sensitive |
| `AUTH0_DOMAIN` | Preview | feat/p0-domain-foundation | encrypted |
| `AUTH0_ISSUER` | Preview | feat/p0-domain-foundation | encrypted |
| `AUTH0_CLIENT_ID` | Preview | feat/p0-domain-foundation | encrypted |

O código confirma que `lib/owner-db.ts` consome `DATABASE_URL` e `AGENCY_DB_HOST`; `lib/operational-binding.mjs` também valida essas variáveis em conjunto com os seis valores operacionais branch-scoped. A existência das cópias globais significa que outros Previews podem receber a credencial, mesmo que as flags operacionais e Auth0 estejam restritas à branch da fundação. Não remover/rotacionar sem análise de dependências e janela de mudança; recomendar remover o fallback global após provar que a branch da fundação funciona somente com suas cópias branch-scoped. Nenhuma variável foi alterada.

### GitHub Environment — impedimento de readback/configuração

O conector atual não expõe os endpoints de administração de Actions Environments; a leitura REST de `/actions/environments` e a página Settings/Environments não ficaram acessíveis. A conexão confirma permissão de repositório `admin=true`, mas não oferece operação de criação/edição de Environment. O Browser connector informou que não há contexto de navegador de origem conectado. Portanto, `AGENCY-P2-PreMerge-Probe` não foi criado nem atestado; os nomes `AGENCY-P2-Runtime-Preflight` e `AGENCY-Neon-Concurrency` são confirmados apenas no YAML, não no readback administrativo. É necessária sessão Work/browser autenticada ou ferramenta com administração de Environments.

A branch P2 expira em `2026-12-03T00:00:00Z`, equivalente a **02/12/2026 às 21:00** no fuso `America/Sao_Paulo`. A automação read-only de admissão está habilitada para executar às **21:07 locais de 02/12** (00:07Z de 03/12), sete minutos após a expiração. Seu escopo foi ampliado para incluir PR #27 e inventário P0, sem alterações remotas.

## Limitações administrativas

O conector GitHub não permitiu leitura direta de Actions Environments, Environment secrets/variables ou endpoint de branch protection. O ruleset da main foi lido diretamente: enforcement ativo, sem bypass, checks `foundation`, `infrastructure-tooling` e `auth0-neon-e2e`, zero aprovações obrigatórias. O estado atual de Auth0 MFA e do painel B2 não foi lido diretamente; para B2 existem evidências de workflow.

## Correções aplicadas nesta branch isolada

- Corrigido escopo de `primaryError` no E2E.
- Alinhadas transições de cancelamento com PostgreSQL.
- Entrega exige referência e SHA-256 estruturados; comissão não pode superar o frete no helper.
- Guard e catálogo P2 agora rejeitam políticas extras atribuídas a runtime/login/PUBLIC.
- Candidate audit PG19 passa a executar em todo PR no workflow P2.
- Check de escopo P2 renomeado para evitar colisão com o contexto obrigatório Auth0 E2E.
- Actionlint passou a executar no job obrigatório `foundation` do Foundation CI e no job `infrastructure-tooling` do workflow P2 para todos os PRs.

**Estado destas correções:** validação automatizada concluída no SHA `3e3ae2a95d238deb6b2f91fcb70cf413b62c607d`, PR #27 aberta, `mergeable_state=clean`, sem integração. Nenhuma alteração em Production, Neon remoto, Vercel environment, Auth0 tenant ou B2 foi realizada por esta branch.

### Resultados da PR #27

| Workflow | Run | Resultado |
|---|---:|---|
| Foundation CI | `46871745046` | PASS — 24 testes, typecheck e build |
| P0 financial concurrency and recovery | `46871744868` | PASS |
| Agency backup contract | `46871745035` | PASS — scan PG19 candidato, 0 vulnerabilidades, restore sintético e cleanup |
| Agency custody vulnerability audit | `46871745001` | PASS |
| Agency Neon concurrency preflight | `46871744995` | PASS — binding contract; protected-probe SKIPPED |
| Agency P2 direct runtime preflight | `46871744997` | PASS — actionlint, scan PG19 candidato e binding contract; protected-probe SKIPPED |

O scan confirmou BusyBox `1.37.0-r32`, imagem Alpine 3.24.4 e zero vulnerabilidades reportadas no candidato PG19. O teste foi isolado e não ativou o candidato nem conectou a B2/Neon reais.

O readback SQL no runtime P2 confirmou `exact_count=true`, `distinct_tables=true`, `exact_tables=true`, `exact_definition=true` e `policy_attestation=true`.

**Limite da evidência:** os jobs `protected-probe` e o E2E Auth0 foram ignorados nesta PR empilhada por desenho dos gatilhos/ambientes. O E2E real continua comprovado separadamente no SHA da PR #2; o protected-probe Neon do SHA atual ainda não foi executado.

## Critérios para sair de BLOCKED

1. Executar scan real do candidato PG19 atualizado no SHA da correção; não aceitar step skipped.
2. Reexecutar protected runtime probe em SHA atual elegível.
3. Revalidar concorrência Neon com sessões independentes.
4. Completar readback de Environments GitHub e eliminar credencial Preview global após análise de dependências.
5. Proteger a branch Production Neon e decidir restrição de conexões.
6. Confirmar expiração e limpeza P2 em 03/12/2026, incluindo endpoint e variáveis vinculadas.
7. Decidir retenção/remoção dos três recursos P0 legados e credenciais.
8. Projetar backup Production recorrente antes de qualquer entrada em operação.
9. Implementar liquidação de comissões e custódia real de comprovantes/documentos.
10. Reexecutar regressão integral e emitir nova decisão PEOS.

**Decisão:** manter PR #2 e PR #12 abertas, Production em HOLD e não realizar integração até que os bloqueios sejam comprovadamente resolvidos.

## Atualização complementar — hardening da branch de auditoria

**SHA verificado:** `055450020c4250a7e8ce74aa4b4034319f8286cb`  
**Branch:** `audit/p0-integral-20261202`

### Alterações

- Headers HTTP de segurança adicionados no Next.js e `Cache-Control: no-store` aplicado às rotas privadas e de autenticação.
- Foundation CI passou com o teste HTTP real `PASS_PRIVATE_HTTP_SECURITY_HEADERS_AND_NO_STORE`.
- Helper B2 legado convertido para modo somente leitura; o CI confirmou `PASS_LEGACY_B2_HELPER_APPLY_BLOCKED`.
- README, `.gitignore`, `.env.example` e documentação B2 atualizados.
- Nenhuma credencial, Environment, branch Neon, objeto B2 ou deployment Production foi alterado.

### Revalidação no SHA exato

| Workflow | Execução | Resultado |
|---|---:|---|
| Foundation CI | 46961704944 | PASS |
| Agency Backup Contract | 46961705047 | PASS |
| Agency Custody Vulnerability Audit | 46961704955 | PASS |
| Agency Neon Concurrency preflight | 46961704975 | PASS — binding contract; protected-probe SKIPPED |
| Agency P2 Direct Runtime preflight | 46961704979 | PASS — binding, actionlint e scan PG19; protected-probe SKIPPED |
| P0 Financial Concurrency and Recovery | 46961705011 | PASS |

O Preview Vercel do SHA exato chegou a `READY`. Os jobs protegidos ignorados em eventos de PR não foram contabilizados como probes reais.

**Decisão:** as melhorias de higiene e headers estão verificadas nesta branch. Os achados de idempotência, cursor pagination, hash de funções críticas, MFA, liquidação financeira, custódia real de comprovantes, Production DR e probes protegidos no SHA candidato continuam abertos. PR #27 permanece aberta; PR #12 e PR #2 não foram integradas; Production permanece em HOLD.
