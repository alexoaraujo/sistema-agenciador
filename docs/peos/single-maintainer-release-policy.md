# SINGLE_MAINTAINER — política de revisão e liberação

**Repositório:** `alexoaraujo/sistema-agenciador`  
**Mantenedor único:** `alexoaraujo`  
**Permissão verificada:** Admin  
**Registro:** 2026-12-02  
**Estado:** política aceita explicitamente pelo mantenedor em 2026-12-02; elegibilidade de integração permanece condicionada aos gates e à limpeza pós-expiração

## 1. Contexto e objetivo

O repositório é desenvolvido e mantido por uma única pessoa. Não existe outro colaborador com permissão de escrita/administração disponível para realizar revisão independente. A política evita bloquear indefinidamente o projeto por uma aprovação impossível, sem representar uma revisão independente que não ocorreu.

## 2. Regras obrigatórias

1. Não criar contas secundárias, revisores fictícios, aprovações artificiais ou autoaprovação.
2. Não remover nem enfraquecer proteções de branch, Environments, OIDC, TLS, RLS, ACL ou gates de segurança para contornar a ausência de revisor.
3. A auditoria automatizada deve cobrir o diff integral e as dependências críticas diretamente invocadas pelo diff.
4. Todos os workflows obrigatórios devem terminar com sucesso no SHA exato avaliado. Jobs intencionalmente ignorados devem ser identificados como `SKIPPED`, nunca convertidos em `PASS`.
5. A verificação de vulnerabilidades deve bloquear achados HIGH/CRITICAL conforme o contrato do workflow.
6. Custódia e restauração devem ter evidência de upload, readback independente, fingerprint, retenção e restore real ou uma declaração explícita de que o teste é apenas sintético.
7. Branches e endpoints descartáveis devem permanecer preservados até o vencimento da lease. A limpeza só será considerada concluída após readback que confirme a ausência de ambos e a ausência de dependências ativas.
8. Variáveis Preview específicas de P2 devem ser verificadas e retiradas apenas depois da confirmação de que o deployment não depende mais delas.
9. Cada PR deve receber uma decisão explícita do mantenedor, com SHA, evidências, pendências e riscos registrados.
10. Nenhum merge, bypass administrativo, migration em Production ou promoção de deployment é automático. Production permanece em HOLD até decisão explícita e gates completos.

## 3. Como a exceção funciona

A exceção `SINGLE_MAINTAINER` substitui somente a disponibilidade de uma segunda pessoa para a revisão. Ela não substitui CI, Actionlint, testes, auditoria de dependências, Trivy, validação de ACL/RLS, backup/restore, aprovação de Environments, verificação de leases, proteção de Production ou decisão manual de release.

Os estados permitidos são:

- `AUTOMATED_AUDIT_PENDING`: ainda existem verificações em execução.
- `TECHNICAL_HOLD`: existe falha, lease ativa, evidência ausente ou dependência não resolvida.
- `TECHNICALLY_ELIGIBLE_SINGLE_MAINTAINER`: todos os gates técnicos foram comprovados e a exceção foi aplicada documentalmente.
- `MERGE_AUTHORIZED`: somente após uma autorização explícita e separada do mantenedor.
- `PRODUCTION_HOLD`: permanece obrigatório até um release decision independente e específico.

A expressão `TECHNICALLY_ELIGIBLE_SINGLE_MAINTAINER` não significa “approved by an independent reviewer” e não deve ser usada como status de review no GitHub.

## 4. Declaração de responsabilidade técnica do assistente

> Eu, ChatGPT, declaro que atuei como assistente técnico na leitura do repositório, análise estática dos arquivos indicados, inspeção dos resultados de CI, readback das configurações disponibilizadas pelos conectores e registro das evidências descritas neste relatório. Assumo, no âmbito desta interação, o compromisso de distinguir verificações efetivamente executadas de hipóteses, resultados históricos, jobs ignorados e verificações ainda pendentes; de não afirmar que uma ação foi concluída sem confirmação da ferramenta; de corrigir registros inexatos quando identificados; e de preservar os limites de autorização e o estado de HOLD de Production.
>
> Esta declaração descreve a responsabilidade operacional do assistente pela qualidade e rastreabilidade do trabalho que executou. Não constitui responsabilidade legal, fiduciária ou certificação independente; não substitui auditoria humana, revisão jurídica ou a decisão do mantenedor; não concede permissões nem autoriza merge, bypass, alteração de Production ou exclusão antecipada de recursos.

**Declaração do mantenedor:** a política registra `alexoaraujo` como mantenedor único conforme os dados do repositório, mas não atribui a ele uma declaração em primeira pessoa nem presume assinatura ou aceite de um texto redigido pelo assistente. A confirmação pessoal do mantenedor permanece separada e só será registrada se ele a fornecer explicitamente.

## 5. Aplicação às PRs atuais

### PR #12 — custódia e executor P2

A exceção operacional só pode ser considerada após aceite explícito do mantenedor e:
- Auditoria dos oito arquivos alterados e das dependências técnicas selecionadas;
- seis workflows e Vercel Preview aprovados no SHA exato atualizado;
- auditoria de vulnerabilidades sem achados bloqueantes;
- expiração das leases e confirmação read-only de ausência das três branches e endpoints;
- readback de ausência de variáveis Preview P2 residuais ou prova de que permanecem inofensivas e não são utilizadas.

### PR #2 — fundação e módulos operacionais

Só será reavaliada depois da PR #12, com CI e Preview no SHA exato, E2E Auth0 real, cinco APIs, autorização/auditoria, concorrência, rollback, segurança e confirmação da limpeza P2.

## 6. Registro de decisão

A auditoria de PR #12 e as correções identificadas estão documentadas em `docs/peos/p2-pr12-audit-20261202.md`. A evidência de leases e a verificação pós-expiração são registradas separadamente. Nenhuma PR é integrada por este documento.


## 7. Aceite explícito do mantenedor

Em 2026-12-02, o mantenedor respondeu **“sim”** à solicitação de aceitação formal da política, incluindo expressamente:

- assumir a responsabilidade pela decisão técnica de release;
- não criar aprovações fictícias, autoaprovação ou revisores inexistentes;
- preservar integralmente as proteções de branch, Environments, OIDC, TLS, RLS, ACL e gates de segurança;
- manter a decisão de integração manual, explícita e separada da conclusão dos testes;
- manter Production em HOLD até autorização específica e gates completos.

Este registro documenta a confirmação afirmativa fornecida pelo mantenedor nesta conversa. Não é assinatura criptográfica nem aprovação independente do GitHub. O aceite refere-se à política de governança e não constitui autorização de merge, bypass, exclusão de recursos, migration ou deploy em Production.

**Consequência operacional:** a exceção documental `SINGLE_MAINTAINER` está aceita. A PR #12 continua em `TECHNICAL_HOLD` até o readback pós-expiração Neon/Vercel e a comprovação dos demais gates de admissão.
