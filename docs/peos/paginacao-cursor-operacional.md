# Cursor opcional para a busca operacional

Candidata dependente da PR #84 (e, transitivamente, da #69). Adiciona `after=<UUID>` às listagens dos cinco módulos, com ordenação crescente por id, limite existente de 1–100 e filtro q inalterado. O cliente usa o id do último registro retornado. O cursor é exclusivo (id > cursor), não exige que o registro ainda exista e não é uma autorização. Rejeita UUID inválido, parâmetro duplicado e combinação com offset, inclusive offset=0. Sem after, o contrato OFFSET anterior permanece intacto. A interface existente ainda usa OFFSET; não há mudança de formato, contagem total ou garantia de snapshot entre requisições concorrentes.

## Evidência motivadora

PR #84, head `00a195d81d07799636010152486d47898120e033`, [job 148398246515](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48330741012/job/148398246515): 20 cenários, 50.005 registros sintéticos; execução média do OFFSET 5000 de 74,63 ms, contra 8,87 ms na primeira página com termo comum. Cache aquecido, uma medição por cenário, sem SLA. A varredura seletiva ou ausente continua sendo um problema separado.

## Validação da candidata

Testes unitários e HTTP/PG19 isolado verificam equivalência, RLS, parâmetros, ausência de escrita e rejeições. O benchmark compara a mesma página lógica no mesmo clone, em três pares por módulo, alternando a ordem; a obtenção anterior do cursor não é incluída no tempo da página seguinte. Não impõe limiar arbitrário de desempenho. Sem migrations, índices, alteração de grants ou Production. Não declarar ganho antes da execução. A PR #70 também altera operational-http e o executor HTTP: reconciliar os diffs e revalidar a cadeia antes de integrar esta candidata.