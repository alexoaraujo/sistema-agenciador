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

## Etapa 3 — componentes internos PG19, ainda sem executor live

O módulo peos-permanent-preview-pg19.py separa a configuração de conexão permanente, SQL fixo de catálogo e o teste de locks transacionais. Reusa o manifesto, política RLS e cliente de I/O legados sem alterar seus globals. Rejeita banco/host/role/porta/TLS incorretos, exige default_transaction_read_only e BEGIN READ ONLY, valida PG19, memberships, ACL, RLS forçada e ledger. O teste de concorrência usa duas conexões distintas, advisory locks transacionais, rollback confirmado e verificação de ausência de lock residual. Docker usa imagem por ID exato, sem pull, socket local, ambiente limitado e arquivo temporário 0600; saída libpq não é propagada. A limpeza é obrigatória, inclusive falha parcial.

A suíte Python (11 casos, com subcasos negativos) é chamada pelo node --test. Todos os subprocessos Docker são simulados; nenhum teste realiza conexão Neon. O módulo rejeita execução CLI. O cliente não comprova por si a origem auditada da imagem: futura orquestração deve exigir handoff selado e verificado do mesmo run/attempt, readback autenticado antes/depois, prazo suficiente e Environment protegido, antes de disponibilizar secrets. Não confundir esses testes com prova real de TLS, SQL, ACL, locks ou certificação. Production HOLD.

## Etapa 4 — orquestração e vínculo de toolchain (offline)

O módulo permanent-probe-orchestration.mjs valida o manifesto selado produzido pelo fluxo de auditoria existente: digest esperado do job anterior, identidade de repositório/SHA/run/attempt, inventário exato, hashes dos três artefatos e ID imutável da imagem. Rejeita arquivos extras, ausentes, links simbólicos, contexto divergente ou conteúdo alterado. Não carrega a imagem, não executa shell nem publica status.

A orquestração exige os adaptadores de readback, inspeção da imagem, runtime e concorrência; valida autorização, conexão e manifesto antes de qualquer adaptador. Faz readback e inspeção antes e depois de cada operação, bloqueia retorno incompleto e rejeita expiração/revogação entre fases. O resultado é exclusivamente contrato, não admissão operacional. Testes usam artefatos pequenos e adaptadores sintéticos; não são evidência de Docker/Neon reais. A implementação live deverá fixar os adaptadores no código revisado, usar o handoff auditado real do mesmo run/attempt, garantir isolamento do diretório de artefatos e proteção do runner e tratar limpeza/postchecks inclusive falhas. Não aceitar adaptadores externos ou resultados declarados pelo operador. Não instalar Environment ou disparar execução até revisão e autorização apropriadas.

## Etapa 5 — adaptadores fixos, ainda sem instalação de workflow

O módulo permanent-probe-executor.mjs conecta o readback existente ao cliente PG19 por adaptadores internos fixos. Confere checkout e inputs, usa somente binários e caminhos definidos pelo repositório, exige a imagem já carregada pelo handoff auditado, inspeciona ID e arquitetura, e chama o bridge Python com stdin limitado, sem shell. Não repassa tokens, URL de banco, proxy, PG* ou DOCKER_HOST ao subprocesso; não retorna stderr. O bridge rejeita contexto, JSON duplicado, campos extras e finalidade incorreta. A orquestração passou a exigir postcheck em finally inclusive quando runtime ou concorrência falham. O executor continua sem entrypoint de workflow; não executar o bridge diretamente. Nenhum teste usa credencial real ou Docker live.

Pendências: validar CI, revisar isolamento do runner, timeouts e limpeza em cancelamento, proteção e readback do Environment antes de qualquer credencial, estabelecer handoff real antes da etapa protegida, instalar somente mediante PR autorizada. Não alegar prova de TLS/ACL/RLS/concorrência ou publicar status operacional com os resultados sintéticos. Production HOLD.

## Etapa 6 — workflow protegido proposto (Draft)

A candidata adiciona o workflow independente peos-permanent-preview-probe.yml. Em pull_request, apenas contrato sem secrets. Dispatch exige main e SHA do executor exato; auditoria sem credenciais sela artefatos por run/attempt. O job AGENCY-P2-Permanent-Preview-Probe exige confirmação administrativa do Environment antes de instalar ou despachar. Readback protegido com tokens de leitura precede disponibilização das URLs SQL. Handoff validado antes da carga; cada operação requer orçamento superior a seis minutos da autorização. Containers usam label run/attempt e arquivos temporários ficam em diretório privado do runner. Limpeza independente em always verifica ausência de containers e diretórios da execução; cancelamento abrupto ou perda do runner não garantem execução do finally/always: manter HOLD se não houver evidência de limpeza. Inventário Vercel, ausência de credenciais genéricas e verificação administrativa do guard ainda exigem reconciliação antes de qualquer dispatch. Não habilitar role ou API, criar autorização real, aprovar Environment, instalar workflow na main ou disparar Probe sem revisão e autorização específicas. Os marcadores são apenas Probe, não E2E, custódia ou admissão operacional.

## Etapa 7 — inventário Vercel fail-closed

Cada snapshot autenticado consulta o inventário completo do projeto P2 com decrypt=false. Exige os bindings exclusivos da branch preview, API false, perfil permanente, SHA de build exato, alias, identidade Neon, tipo sensitive das quatro credenciais e domínio/issuer Auth0 coerentes. Rejeita duplicatas, paginação, escopo genérico Preview para chaves do perfil, ausência ou divergência. Preserva bindings específicos de outras branches e Production. Os testes são sintéticos; o readback de metadados não comprova valores de secrets, associação histórica a deployment imutável, nem guard administrativo. Ainda exigir essas evidências antes de qualquer dispatch. Em 09/12/2026, o inventário real tem 14 bindings específicos e três credenciais Auth0 genéricas; PEOS_PREVIEW_BUILD_APPROVED_SHA ausente. Não remover credenciais históricas nem criar autorização artificial. Production HOLD.

## Etapa 8 — contrato E2E independente

Adicionado permanent-e2e-contract.mjs e documentação própria. Separação de autorizações, deployments e Environments; recibo Probe anterior vinculado ao SHA e Neon, prazo curto e prova de limpeza; contrato das cinco APIs e retorno final a deployment desativado. Testes exclusivamente offline. O Probe ainda precisa emitir recibo verificável; transporte E2E, browser, custódia e comprovação de revogação operacional permanecem pendentes.
