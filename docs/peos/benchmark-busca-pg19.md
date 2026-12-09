# Medição sintética de busca PG19

Candidata dependente da PR #69. Cria um clone local descartável separado do banco financeiro e carrega 10 mil registros por módulo (50 mil no total, além das fixtures existentes). Mede 20 cenários: termo seletivo, comum, ausente e OFFSET 5000 em cinco módulos.

Usa a própria função operation e guardedQuery, login e role restritos, identidade sintética, transações somente leitura e EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON). Registra tempos, custo, buffers, nós, linhas e loops sem imprimir dados de negócio. Exige PG19, imagem auditada exata e container network=none. O clone é removido antes de continuar o teste financeiro; o trap existente remove o container em falhas.

Não define SLA, não cria índices, não altera migrations e não acessa Neon, Vercel, Auth0 ou Production. Os resultados representam apenas a distribuição sintética e o runner do CI, não carga real. O marcador PASS atesta execução dos 20 cenários, não desempenho aceitável.

## Evidência histórica e reconciliação

O head `00a195d81d07799636010152486d47898120e033` comprovou os 20 cenários e a limpeza no [job 148398246515](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48330741012/job/148398246515). Após reempilhar sobre a PR #70, o [preflight 48332542865](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48332542865) rejeitou corretamente um evento cujo PR_BASE_SHA ainda era o antigo head da #69, enquanto o primeiro pai do merge prospectivo já era #70. Novo commit documental emite evento com a base atual, sem alteração de workflow ou proteção. Não reutilizar a execução anterior como atestação do novo head.
