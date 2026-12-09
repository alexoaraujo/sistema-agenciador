# Medição sintética de busca PG19

Candidata dependente da PR #69. Cria um clone local descartável separado do banco financeiro e carrega 10 mil registros por módulo (50 mil no total, além das fixtures existentes). Mede 20 cenários: termo seletivo, comum, ausente e OFFSET 5000 em cinco módulos.

Usa a própria função operation e guardedQuery, login e role restritos, identidade sintética, transações somente leitura e EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON). Registra tempos, custo, buffers, nós, linhas e loops sem imprimir dados de negócio. Exige PG19, imagem auditada exata e container network=none. O clone é removido antes de continuar o teste financeiro; o trap existente remove o container em falhas.

Não define SLA, não cria índices, não altera migrations e não acessa Neon, Vercel, Auth0 ou Production. Os resultados representam apenas a distribuição sintética e o runner do CI, não carga real. O marcador PASS atesta execução dos 20 cenários, não desempenho aceitável.