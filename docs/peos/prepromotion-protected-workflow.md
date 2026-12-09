# Workflow protegido de pré-promoção — leitura de identidade

O workflow de PR não usa credenciais. O job protegido é exclusivo da main, verifica o SHA exato do executor, usa Environment com revisão manual e disponibiliza credenciais de leitura somente à etapa final. Não possui permissões de escrita de status, merge, deploy ou SQL. Sucesso do job protegido atesta somente identidade.

## Pré-requisitos administrativos

Confirmar AGENCY-P2-PrePromotion-Identity: revisor único (ID 325264809), autorrevisão permitida, bypass administrativo desabilitado, uma política de branch personalizada main e exatamente um timer nativo de 60 minutos. Confirmar por leitura os secrets PEOS_GITHUB_READ_TOKEN (somente leitura, escopo restrito ao repositório, Contents, Actions, Pull requests, Environments e permissões de leitura de variáveis exigidas pela API), VERCEL_READ_TOKEN e AGENCY_P2_NEON_METADATA_TOKEN. Não revelar seus valores nem usar credenciais compartilhadas de escrita.

Após dispatch, ao final da espera nativa de 60 minutos ou pouco antes, registrar PEOS_PREPROMOTION_AUTHORIZATION canônica, vinculada à execução e tentativa exatas; somente então liberar a aprovação manual. A autorização dura no máximo 60 minutos e deve ter mais de cinco minutos restantes em cada leitura. Se não for possível garantir sua validade, manter HOLD ou cancelar a execução; nunca reduzir o timer ou relaxar os critérios.

## Reconciliação da instalação

Em 09/12/2026, a main `54ea9b180a1996c942cfa850690acca7e55efa91` contém o workflow e controlador. A exigência de bootstrap main-only está satisfeita quanto à presença do código; não comprova execução protegida, configurações administrativas ou admissão. Antes de um dispatch confiável, revalidar o SHA da main, identidade da PR preview → main, merge prospectivo, árvore, deployment READY e alias, Environment e autorização aplicável.

Não alterar protect-main nem promover uma candidata funcional para solucionar bloqueios administrativos. O perfil permanente de runtime, Probe e Auth0 E2E reais, custódia e publicação protegida permanecem gates independentes. Production HOLD.
