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

## Correções no ensaio isolado

A rota da #89 entrou na candidata. O teste HTTP local da implementação compilada está descrito em [atestação de runtime](permanent-runtime-attestation.md). A origem é simulada. O gateway real continua pendente.

No commit `8f62c71`, a [auditoria de custódia](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48587806463) encontrou quatro pacotes HIGH na imagem AWS CLI. A base oficial 2.43.6 para linux/amd64 ainda continha essas versões. A candidata aplica [ALAS2023-2026-3597](https://alas.aws.amazon.com/AL2023/ALAS2023-2026-3597.html) e [ALAS2023-2026-3601](https://alas.aws.amazon.com/AL2023/ALAS2023-2026-3601.html) na construção local do runner. O executor confere as versões de glibc, glibc-common, glibc-minimal-langpack e libyaml. O Trivy exige inventário e bloqueia HIGH e CRITICAL na imagem resultante.

O manifesto da imagem AWS é separado do manifesto PG19. Vincula repositório, SHA, execução, tentativa, ID da imagem e SHA-256 do arquivo. Cada consumidor P2 baixa o artefato da mesma tentativa, compara o manifesto com o digest emitido pelo job de auditoria, carrega a imagem e confere ID, plataforma e versão sem rede. O comando de custódia usa o ID com pull desabilitado. O adaptador do journal também exige que a configuração independente coincida com o ID verificado. Uma reconstrução pode mudar esse ID. Não reutilizar a aprovação de outra imagem.

A CI de PR exercita a construção, varredura, exportação e recarga no mesmo runner. Um segundo runner de teste deve rejeitar o manifesto adulterado e recuperar o original sem credenciais de provedor. A transferência entre jobs protegidos, a configuração independente do journal e o acesso B2 real continuam pendentes. O executor legado de backup externo permanece fora desta correção. O bloqueio explícito do E2E operacional continua ativo.
