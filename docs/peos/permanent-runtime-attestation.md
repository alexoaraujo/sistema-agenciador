# Proposta independente — atestação de configuração efetiva

Base: development consolidada no SHA 3c1f47ec6e1572733f89cda550f44db18b77d26b. Não modificar a #81, não promover ou instalar esta candidata automaticamente. Production HOLD.

O endpoint POST /api/peos/runtime-attestation é exclusivamente Preview permanente ativo, no projeto P2, repositório, branch, SHA aprovado e URL imutável exatos. Usa VERCEL_DEPLOYMENT_ID, VERCEL_URL e demais variáveis de sistema disponibilizadas pela Vercel (https://vercel.com/docs/environment-variables/system-environment-variables). Sem sessão de usuário ou acesso SQL: autenticação própria por HMAC-SHA256 com chave aleatória dedicada PEOS_RUNTIME_ATTESTATION_KEY (32 bytes em hex), separada de AUTH0_SECRET. Não provisionar nesta etapa. A rota não altera proxy ou autorização das APIs existentes. Ausência ou divergência retorna 404 uniforme; resposta não cacheável. Não publicar chave, senha, URL de banco, owner sub ou client ID; apenas fingerprint SHA-256 do identificador público do cliente e bindings não sensíveis. Prova de formato e política da configuração, não prova de login, conectividade, TLS, RLS, nem admissão.

O futuro executor protegido deve obter identidade do deployment READY, URL imutável e SHA da API Vercel independentemente; criar nonce aleatório novo de 256 bits, timestamp atual, assinatura do desafio vinculada ao método/caminho/identidade e enviar apenas à origem verificada, sem redirecionamentos. Validar HMAC da resposta, nonce, timestamp (+/-30s), todos bindings esperados e digest do cliente Auth0 autorizado. Não usar o alias como origem da solicitação; revalidar alias separadamente. A repetição de uma solicitação idêntica dentro da janela é possível porque a rota é stateless e somente leitura; o consumidor deve descartar desafios usados, não aceitar resposta de outro nonce e manter uma chave exclusiva por deployment E2E. Não é assinatura assimétrica ou atestação independente da plataforma: qualquer detentor da chave pode produzir MAC; exige custódia restrita, chave exclusiva por deployment, executor confiável, proteção da origem e revisão de linhagem. Não reusar segredo de autenticação, não enviar em argumentos ou logs. Credenciais e chave não são instaladas nesta PR.

O endpoint não funciona quando API está desativada ou autorização expirada, por desenho. A evidência de Probe e do deployment final desativado continua separada. Não substituir readback Auth0 administrativo e Neon real. A pré-validação #88 continua HOLD até integração revisada do consumidor, testes reais de isolamento e autorização de novo SHA. Testes locais sintéticos, sem acesso de rede ou secrets reais.

## Ensaio integrado #95 (2026-12-10)
Os quatro arquivos da proposta #89 entram exclusivamente na árvore descartável de validação #95. O servidor rejeita também a origem alias mutável mesmo com desafio assinado, inconsistência dos segredos efetivos Auth0, reutilização da chave como client secret e delimitadores vazios na URL. O consumidor tem testes tanto contra a fixture histórica intacta quanto contra a implementação instalada com os guards atuais. Sem chave instalada e sem autorização temporária, POST retorna 404; não habilita API, não altera proxy, não concede acesso SQL. O teste de transporte usa Request/Response sintéticos; não demonstra comportamento do gateway Vercel real. A rota é stateless e a janela de replay continua documentada. Revisão independente, custódia da chave e validação de origem real seguem HOLD. Não mesclar #95.

## Transporte HTTP local na candidata #95

O adaptador Node do Next.js 16.4.6 pode entregar um fluxo mesmo para um POST vazio. A revisão anterior rejeitava o desafio assinado com 404. A rota agora exige fim de fluxo na primeira leitura, limita a espera a um segundo e verifica a validade temporal depois da leitura. Rejeita bytes, leitura interrompida, transferência em blocos e tamanho declarado diferente de zero. O runtime permanente também rejeita fragmento vazio e autoridade de banco divergente da forma literal exigida pelo Probe.

Para reproduzir com Node 26 e dependências do lockfile, execute em checkout descartável:

```sh
npm ci
npm test
npm run typecheck
npm run build
node scripts/validation/peos-runtime-http-local.mjs
```

O último comando usa o consumidor, o adaptador Node e o POST compilado em loopback com dados sintéticos. Esperam-se 200, 404 com bytes, 404 com chave incorreta, 404 em Production simulada e 200 após recuperação. Todas as respostas exigem no-store. Este ensaio injeta a origem HTTPS nos metadados do adaptador. Não verifica roteamento externo, TLS, proteção Vercel ou como o gateway entrega URL, cabeçalhos e fluxo. Revalidar o adaptador interno ao atualizar Next.js. Sem admissão operacional.
