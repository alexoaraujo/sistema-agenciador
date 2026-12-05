# Sistema Agenciador

Aplicação privada de gestão de agenciamento rodoviário, inicialmente operada por um único agenciador. Empresas, motoristas, veículos, cargas e fretes são registros de negócio — não contas de usuário.

> **Estado do release:** fundação e módulos em validação PEOS. Production permanece em HOLD. Um Preview READY ou uma CI aprovada não autoriza merge nem promoção.

## Stack

- Node.js 26.x
- Next.js 16.4.6 / React 19.3.1
- PostgreSQL 19 no Neon
- Auth0 para autenticação e sessão
- Vercel para Preview e implantação controlada
- Backblaze B2 para custódia de backups

## Desenvolvimento local

Requisitos: Node.js 26.x e npm compatível.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

A aplicação falha de forma fechada quando Auth0 ou a conexão de banco não estão configurados. Não use credenciais Production em desenvolvimento. Para testes:

```bash
npm test
npm run typecheck
npm run build
```

## Estrutura

| Caminho | Responsabilidade |
|---|---|
| `app/` | páginas Next.js e fronteiras HTTP server-side |
| `lib/` | autenticação, autorização, binding e acesso ao banco |
| `src/domain.mjs` | regras puras de domínio e transições |
| `db/migrations/` | migrations versionadas e verificáveis |
| `db/validation/` | consultas de validação e sessões de runtime |
| `scripts/validation/` | auditorias, probes e validações PEOS |
| `.github/workflows/` | CI, auditoria e executores protegidos |
| `docs/peos/` | decisões, evidências e critérios de admissão |

## Fronteiras de segurança

- O runtime usa exclusivamente `agenciador_runtime_login` e o papel sem login `agenciador_runtime`; nunca usar owner ou migrator na aplicação.
- Conexões PostgreSQL devem ser Direct/Unpooled, com `sslmode=verify-full` e `channel_binding=require`.
- A ativação operacional é exclusiva de Preview, vinculada ao SHA aprovado, endpoint e lease.
- APIs privadas exigem sessão Auth0 validada, autorização do proprietário e RLS.
- Respostas privadas e rotas de autenticação não devem ser armazenadas em cache.
- Use somente dados sintéticos em desenvolvimento, testes e validações descartáveis.

## Política PEOS

Executar → Verificar → Corrigir → Testar → Revisar → Validar → Avançar.

Não integrar PRs, alterar Production, revogar credenciais ou excluir recursos Neon/B2 apenas porque um workflow ou deployment terminou com sucesso. Cada decisão exige evidência no SHA exato e autorização explícita quando aplicável.

## Dados e segredos

Nunca versionar credenciais, tokens, URLs de conexão reais, documentos pessoais ou dados comerciais. O arquivo `.env.example` contém apenas nomes e valores vazios. Armazene segredos em variáveis protegidas dos ambientes apropriados e não os envie em mensagens ou logs.
