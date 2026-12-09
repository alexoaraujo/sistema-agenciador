# Auditoria da busca operacional — 09/12/2026

## Evidências funcionais

PR #69, head `4790301a9c90588c90314abd3328939c47977aaf`, job [148382792081](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48326457467/job/148382792081).
PR #70, head `2dc73350163c86d4040ae21050bdcb61ec863a25`, job [148383200021](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48326568379/job/148383200021).

Os logs confirmam busca nos cinco módulos, RLS, consulta literal, ausência de escritas e paginação filtrada. São evidências de PG19 isolado com identidade sintética, não E2E Auth0 real. A #70 também comprova o ciclo financeiro no ambiente descartável.

## Revisão dos índices

As migrations 0001–0008 da baseline development `80c2518c3e0387743cdc9df3d2d25692b342aa70` contêm chaves primárias, unicidade parcial de fretes ativos e índice de recebimentos por frete. A revisão textual não identificou índice específico para busca por substring nos cinco módulos. A busca usa colunas fixas e parâmetros SQL; strpos(lower(...)) e OFFSET podem exigir varredura, especialmente em conjuntos grandes. A chave primária auxilia a ordenação, mas não garante eficiência do filtro.

## Próximo gate de desempenho — HOLD

1. Medir cardinalidade e distribuição de dados sintéticos representativos em PG19 isolado, nunca Production.
2. Executar EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) para termos seletivos, comuns e ausentes, com paginação inicial e profunda, sob a role restrita e RLS.
3. Comparar custo, linhas examinadas, tempo e buffers; não estabelecer limiar de latência arbitrário sem perfil de carga.
4. Avaliar paginação por cursor e índices apenas após medir. Uma eventual estratégia trigram exige avaliar extensão, operador compatível, escape literal e impacto na escrita, custódia e restauração.
5. Exigir migration nova, testes de regressão, rollback e aprovação específica para qualquer alteração física. Não modificar migrations históricas.

Nenhum EXPLAIN ou benchmark representativo foi executado neste ciclo. Não atestar desempenho em escala.
