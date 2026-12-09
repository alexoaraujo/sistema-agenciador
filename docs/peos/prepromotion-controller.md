# Controlador protegido de pré-promoção — leitura de identidade

O controlador realiza consultas autenticadas somente GET à PR de promoção, referências main e preview, candidata, merge prospectivo, Environment protegido, execução corrente, autorização, deployment Vercel isolado, origem imutável, alias e metadados Neon. Repete a leitura antes de retornar. Não publica status, faz deploy, merge, SQL nem gerencia secrets.

## Estado verificado em 09/12/2026

Na main `54ea9b180a1996c942cfa850690acca7e55efa91`, o controlador e o workflow `peos-prepromotion-identity.yml` já estão presentes. Isso comprova a instalação do código, não sua admissão operacional. O acesso administrativo atual ao Environment não foi comprovado neste ciclo.

O Environment AGENCY-P2-PrePromotion-Identity deve manter um único mantenedor revisor, autorrevisão permitida, bypass administrativo desabilitado, política exclusiva main, aprovação manual e timer nativo de 60 minutos. Se as APIs autenticadas não comprovarem essas condições, manter HOLD.

## Autorização

PEOS_PREPROMOTION_AUTHORIZATION deve conter JSON canônico compacto, com chaves em ordem lexical e vinculação à main revisada, candidata preview, merge prospectivo, PR, deployment, projeto, branch e endpoint Neon, alias esperado, ID e tentativa da execução, emissão e expiração (máximo de uma hora), e revoked=false. Emitir após o dispatch, ao final da espera nativa ou pouco antes, e antes da liberação manual. Exigir mais de cinco minutos restantes em cada leitura. Não emitir na abertura da espera de 60 minutos.

A autorização não é durável: expiração, revogação ou mudança de identidade invalidam a evidência. Revalidar antes de qualquer operação posterior ou publicação. Confirmar o alias por leitura real do deployment; não presumir que exista.

## Limites

A main consultada ainda usa o runtime legado agenciador_db; o perfil permanente opt-in está em development. Isolamento das credenciais, Probe autenticado, E2E real, limpeza, custódia e publicador protegido são gates independentes. PASS_PREPROMOTION_READBACK_ONLY não autoriza merge nem Production. Preservar o timer nativo e a validade máxima de 60 minutos; ausência, duplicidade ou mudança das regras deve falhar de modo fechado.
