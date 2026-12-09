# Comissão — contrato operacional (candidata, não publicada)

Base: PR #69. Perfil PostgreSQL 19 / migrations 0001–0008 permanece inalterado. Todas as rotas passam pelo mesmo guard de identidade, origem, lease, RLS, ACL e catálogo.

| Método | Caminho relativo a /api/private/operations | Contrato |
|---|---|---|
| GET | freights/:id/commission | Totais de comissão, recebido e pendente em strings de centavos, estado e ID. |
| POST | freights/:id/receipts | amount_cents (inteiro positivo seguro), reference (1–200 caracteres), received_at (timestamp com fuso). Retorna ID do recebimento. |
| POST | receipts/:id/reversal | reference e reversed_at. Retorna ID do estorno integral. |

A mesma referência e o mesmo payload, inclusive timestamp, devem ser preservados em retries. HTTP 201 identifica o evento retornado, não garante nova inserção. A transação existente decide concorrência, saldo, fechamento e idempotência; erros de conflito retornam 409 sem detalhes SQL. Não executa pagamento ou reembolso externo.

Não há endpoint de histórico nesta etapa: runtime continua sem SELECT em commission_receipts, commission_reversals ou commission_ledger. Uma futura função de leitura auditada precisa de migration nova e revisão do perfil do guard, nunca de grant direto. Interface financeira e E2E real permanecem pendentes. Testes sintéticos usam exclusivamente PG19 descartável em container local.
