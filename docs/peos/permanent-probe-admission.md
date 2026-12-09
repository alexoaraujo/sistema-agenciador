# Contrato do Probe permanente — etapa 1, exclusivamente offline

Esta PR independente deriva da main e não altera os executores históricos, as branches permanentes, Vercel, Neon, Auth0 ou Production. Não instala workflow live nem recebe secrets. Os testes usam objetos e URLs sintéticos. O retorno PASS_PERMANENT_PROBE_READBACK_CONTRACT_ONLY não constitui evidência operacional nem autorização de merge.

## Escopo e sequência
- Executor futuro exclusivo da main revisada, em Environment separado AGENCY-P2-Permanent-Preview-Probe com revisor único, bypass desabilitado e política main-only. Não modificar AGENCY-P2-PrePromotion-Identity nem seu timer nativo de 60 minutos.
- Autorização canônica independente e revogável para Probe somente leitura, no máximo 60 minutos, vinculada à main executora, candidata preview, deployment READY, projeto, alias, Neon, run e tentativa. A futura integração deverá obter a autorização e todos os readbacks por transporte autenticado, não aceitar fixtures, e reler antes e depois de cada operação. Ausência, divergência ou expiração implica HOLD.
- O perfil Neon permanente não possui expires_at. Não inventar lease de metadados. Exigir emissão/expiração da autorização separada.
- Contrato de URL estrito: host direto, banco agenciador, role específica, sem porta explícita, verify-full e channel_binding=require. Não retornar senha ou URL. Formato não prova autenticação ou ACL.
- Estado consultado em 09/12/2026: agenciador_concurrency_login NOLOGIN; validar ACL e ausência de memberships antes de habilitar e entregar credencial exclusiva. Não alterar a role nesta PR.
- Próxima PR/revisão: transporte autenticado com verificação de Environment, autorização, alias e run; integração de cliente PG19/libpq auditado, isolamento de secrets, READ ONLY, roles/RLS/ACL/ledger, concorrência com dois backends, rollback, limpeza e postchecks. Reusar os testes auditados sem alterar globals do executor legado nem apontar para agenciador_db.
- E2E Auth0 permanente, custódia e publicação de admissão são gates separados. Não executar contra o Preview antigo como se fosse a baseline #81.
- Nenhuma promoção, ativação de API, aprovação manual de Environment ou merge é autorizada por este contrato. Production HOLD.

## Etapa 2 — transporte de leitura (sem executor instalado)

O módulo permanent-probe-readback.mjs usa GET em origens fixas GitHub, Vercel e Neon, com tokens separados, sem redirecionamentos, timeout por requisição, tamanho máximo de resposta e mensagens sanitizadas. Valida o escopo antes da rede; consulta independentemente refs, Environment, política, run, autorização, deployment, alias, metadados e roles. Faz duas leituras completas e revalida o tempo. Não recebe dados SQL nem tem CLI ou workflow executável. Os testes interceptam todas as requisições, usando tokens e respostas sintéticos. Não considerar o marcador de transporte como prova de acesso live ou de autorização para executar o Probe.

A validação live e o formato efetivo das respostas de cada provedor ainda precisam de revisão após provisionamento do Environment protegido. Não reutilizar secrets de outro perfil nem permissões administrativas de escrita. Próxima etapa: cliente PG19 read-only e handoff de toolchain auditada, sem tocar o legado.
