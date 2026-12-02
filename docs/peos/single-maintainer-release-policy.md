# SINGLE_MAINTAINER — política de revisão e liberação

**Repositório:** `alexoaraujo/sistema-agenciador`  
**Mantenedor único:** `alexoaraujo`  
**Permissão verificada:** Admin  
**Registro:** 2026-12-02  
**Estado:** adotada para governança operacional do projeto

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

## 4. Declaração de responsabilidade técnica do mantenedor

> Eu, `alexoaraujo`, na qualidade de mantenedor único do repositório `alexoaraujo/sistema-agenciador`, declaro que não existe outro colaborador disponível para revisão independente. Assumo a responsabilidade técnica pela revisão final e pela decisão de liberação das alterações, condicionadas à auditoria automatizada do diff e de suas dependências, à aprovação de todos os gates obrigatórios no SHA avaliado, à confirmação das evidências de segurança e custódia e à resolução das pendências de leases.
>
> Reconheço que esta declaração não constitui aprovação independente, não autoriza autoaprovação no GitHub, não autoriza bypass de proteções administrativas, não substitui aprovações de Environments e não autoriza merge, migration ou promoção para Production automaticamente. A decisão de integração continuará manual, explícita e separada da conclusão dos testes. Production permanece em HOLD até autorização específica.

## 5. Aplicação às PRs atuais

### PR #12 — custódia e executor P2

A exceção documental pode ser considerada após:
- Auditoria dos oito arquivos alterados e das dependências técnicas selecionadas;
- seis workflows e Vercel Preview aprovados no SHA exato atualizado;
- auditoria de vulnerabilidades sem achados bloqueantes;
- expiração das leases e confirmação read-only de ausência das três branches e endpoints;
- readback de ausência de variáveis Preview P2 residuais ou prova de que permanecem inofensivas e não são utilizadas.

### PR #2 — fundação e módulos operacionais

Só será reavaliada depois da PR #12, com CI e Preview no SHA exato, E2E Auth0 real, cinco APIs, autorização/auditoria, concorrência, rollback, segurança e confirmação da limpeza P2.

## 6. Registro de decisão

A auditoria de PR #12 e as correções identificadas estão documentadas em `docs/peos/p2-pr12-audit-20261202.md`. A evidência de leases e a verificação pós-expiração são registradas separadamente. Nenhuma PR é integrada por este documento.
