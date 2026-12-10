# PEOS — ensaio de integração #91 + #92 — 2026-12-10

**Somente ensaio. NÃO MESCLAR. Production HOLD. Nenhuma admissão operacional.**

## Pais exatos
- Base comum main: `54ea9b180a1996c942cfa850690acca7e55efa91`.
- #92 (Development): `99aebde3db9a18a13d164c2401827965bb3f15e6`; 12/12 workflows concluídos, incluindo PG19 local.
- #91 (correção da #88): `7f14bc21983f413a2fbc861eb6dfc8aa34db90a4`; 11/11 workflows concluídos, sem execução dos jobs protegidos.
- #88 original permanece preservada.

## Reconciliação
A comparação das três árvores completas identificou 115 caminhos alterados na #91 e 56 na linha Development/#92 em relação à base comum. Apenas dois caminhos têm blobs divergentes em ambos os lados: permanent-neon-contract.mjs e seu teste.
A árvore de ensaio conserva integralmente a linha #92, acrescenta 113 blobs da #91 e resolve os dois caminhos em comum com os controles cumulativos: runtime login para concorrência, rejeição da role NOLOGIN, porta explícita, autoridade normalizada e fragmentos inclusive vazios. O manifesto de nove migrations e a política confiável do executor vêm de #92. Os controladores protegidos importam essa política; não aceitar manifesto escolhido pela candidata.

## Limites
Os contratos legados de runtime e custódia continuam vinculados ao projeto antigo. Não são autorização de execução no Projeto A. O código de atestação do runtime e a custódia remota exigem validação independente; a presença de fixtures não comprova que a rota esteja instalada em Preview.
A fixture PG19 isolada não prova migração no Neon. Nenhum Environment, secret, branch permanente, ruleset, deployment de Production ou dado remoto foi alterado. Não executar jobs com credenciais. CI em pull_request é evidência de contrato, não Probe/E2E real. Revisão independente pendente. O ensaio não substitui nem integra as PRs originais.
