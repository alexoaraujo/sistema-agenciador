# Contrato independente Auth0 E2E permanente — somente offline

A etapa E2E usa Environment próprio AGENCY-P2-Permanent-Preview-E2E e workflow main-only futuro, sem reutilizar a autorização do Probe. Nenhum workflow E2E live foi criado nesta etapa.

## Sequência obrigatória
1. Deployment permanente READY com API false, Probe real e limpeza verificada. Persistir recibo autenticado/imutável vinculado a SHA, Neon, deployment, run/attempt e digest; a implementação atual do Probe não produz ainda esse recibo. Marcadores de log isolados não bastam.
2. Revisar configuração Auth0 do cliente exclusivo, callbacks/logout/origens, conexão, escopo M2M mínimo para usuário de teste, expiração real de sessão e identidade do proprietário. Não reutilizar cliente genérico. Associar digest do client ID sem publicar credentials.
3. Autorização distinta, canônica, revogável e limitada a 60 minutos, com reserva inicial superior a 10 minutos. Vincular o E2E a um novo deployment de mesmo SHA e identidade Neon, à execução exata e ao recibo Probe recente. Vercel embute variáveis no deployment: alteração de flag do painel não altera deployment existente. Validar bindings imutáveis do build, não apenas inventário corrente. O contrato exige os timestamps operacionais e API true. A autorização deve ser emitida por controlador confiável, não fabricada por teste.
4. Em contexts isolados, validar 401, 403, 200, CRUD das cinco APIs, auditoria, logout, expiração natural da sessão. Cleanup de fixtures por archive/cancel (não apagar histórico) e usuário temporário. Revalidar identidade e autorização antes de cada mutação, reservar tempo de limpeza.
5. Provar 503 após expiração operacional com sessão proprietária válida; desativar flag e publicar novo deployment inerte, confirmar alias e revogação. Deployment antigo ainda pode existir: expiração server-side é obrigatória, e revogação de autorização no GitHub por si só não invalida variáveis imutáveis do Vercel. Não assumir revogação imediata de runtime.
6. Custódia, verificação independente e admissão protegida permanecem gates separados.

As funções da presente PR recebem fixtures sintéticos. Não implementam transporte, emissão/recuperação autenticada de recibo, browser ou ativação. O futuro executor deve comprovar origem de cada evidência e adaptar status HTTP específicos ao contrato real das APIs, sem relaxar segurança. O digest de recibo é vínculo esperado obtido de fonte independente, não autoatestado pelo documento. A disponibilidade de uma prova autenticada dos bindings efetivos de deployment é uma pendência técnica. Se indisponível, HOLD. Production HOLD.

## Evolução do recibo
A candidata agora propõe emissão canônica após Probe e cleanup e verificação de metadados por run/attempt e digest de conteúdo. O download autenticado, verificação do ZIP e integração no executor E2E continuam pendentes. A emissão não foi executada em ambiente real.

A recuperação do artefato foi implementada como componente independente: metadados autenticados antes/depois, ZIP vinculado ao digest publicado pelo GitHub, JSON canônico vinculado ao digest autorizado, token restrito à API GitHub. Integração ao executor E2E e validação do deployment imutável ainda pendentes.
