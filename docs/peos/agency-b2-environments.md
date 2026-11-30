# Regularização dos três GitHub Environments B2

O helper scripts/admin/agency-b2-environments.sh configura exclusivamente AGENCY-Backup-Custody, AGENCY-B2-Readback e AGENCY-Restore-Validation. Não altera Neon, PR, Vercel ou Production.

## Proteção

- Reviewer obrigatório: alexoaraujo (ID obtido da sessão GitHub autenticada).
- prevent_self_review=false, para permitir autorrevisão do mantenedor único.
- can_admins_bypass=false.
- Deployment branch policy: somente main; remove wildcard e outras policies.
- O helper valida a configuração por readback.

## Variáveis

Todos os três Environments recebem:
- AGENCY_B2_BUCKET = sistema-agenciador-backups
- AGENCY_B2_BUCKET_ID = 559262fbf4512aaeaa280611
- AGENCY_B2_PREFIX = sistema-agenciador/backups/
- AGENCY_B2_REGION = us-east-005
- AGENCY_B2_ENDPOINT = https://s3.us-east-005.backblazeb2.com

IDs não secretos das Application Keys, armazenados como Environment Variables:
- AGENCY-Backup-Custody: AGENCY_B2_WRITE_KEY_ID = 005522b41aea8610000000013
- AGENCY-B2-Readback: AGENCY_B2_READ_KEY_ID = 005522b41aea8610000000014
- AGENCY-Restore-Validation: AGENCY_B2_RESTORE_KEY_ID = 005522b41aea8610000000015

Somente Backup:
- AGENCY_B2_RETENTION_DAYS = prazo escolhido pelo mantenedor, de 1 a 90 dias.

O prazo é aplicado por objeto com Object Lock COMPLIANCE e não pode ser reduzido antes do vencimento. O helper solicita a escolha explicitamente e não define prazo silenciosamente.

## Secrets

AGENCY-Backup-Custody:
- AGENCY_B2_WRITE_KEY
- AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY
- AGENCY_BACKUP_DATABASE_URL

AGENCY-B2-Readback:
- AGENCY_B2_READ_KEY

AGENCY-Restore-Validation:
- AGENCY_B2_RESTORE_KEY
- AGENCY_RESTORE_DATABASE_URL
- AGENCY_BACKUP_DECRYPTION_KEY

O helper solicita apenas secrets ausentes, sem ecoá-los, e envia os valores por stdin ao GitHub CLI. Secrets existentes são preservados. A substituição exige AGENCY_OVERWRITE_SECRETS=1. Se houver secrets antigos AGENCY_B2_*_KEY_ID, eles deixam de ser usados pelo workflow após a migração para Environment Variables; só os remova depois de confirmar o readback das novas variáveis. Nunca cole credenciais no chat, no código ou em logs.

## Backblaze B2

Criar três Application Keys distintas, restritas ao bucket e prefixo informados.

Chave de escrita: listBuckets, readBucketRetentions, writeFiles, writeFileRetentions.
Chave de leitura independente: listBuckets, readBucketRetentions, readFiles, readFileRetentions.
Chave de leitura da restauração: listBuckets, readBucketRetentions, readFiles, readFileRetentions. Deve ser diferente das outras duas chaves.

Não conceder deleteFiles nem bypassGovernance. O bucket precisa ser privado e ter Object Lock habilitado. O executor verifica bucket ID, nome, prefixo, região, endpoint, capabilities e separação entre chaves.

## URLs PostgreSQL

AGENCY_BACKUP_DATABASE_URL:
- host ep-mute-lab-b6pm6iwg.c-2.sa-east-1.aws.neon.tech
- database agenciador_db
- role agenciador_backup_login

AGENCY_RESTORE_DATABASE_URL:
- host ep-weathered-bread-b63z2akl.c-2.sa-east-1.aws.neon.tech
- database agenciador_restore_db
- role agenciador_restore_login

Ambas: conexão direta, sslmode=verify-full, channel_binding=require. O helper rejeita pooler, host, database, role ou parâmetros divergentes.

A chave age pública deve ter formato age1... e a privada AGE-SECRET-KEY-1.... Gere o par localmente; mantenha a identidade privada fora do chat e do repositório.

## Como executar

Pré-requisitos: GitHub CLI autenticado como alexoaraujo com permissão administrativa no repositório, jq e Python 3.

1. bash scripts/admin/agency-b2-environments.sh --self-test
2. bash scripts/admin/agency-b2-environments.sh --plan
3. bash scripts/admin/agency-b2-environments.sh --apply

O modo apply pede o prazo Compliance e a confirmação literal APPLY B2 ENVIRONMENTS. Depois configura políticas, variáveis e secrets, e faz readback. É idempotente para políticas e variáveis.

## Limite da restauração atual

O workflow faz backup cifrado e versionado. A etapa Readback usa a chave de leitura independente; a etapa Restore usa uma terceira chave read-only para baixar diretamente do B2 a mesma versão, verificar novamente SHA-256 e retenção Compliance e só então descriptografar. O arquivo cifrado não é retransmitido como artifact do GitHub Actions. A restauração ocorre em um cluster PostgreSQL 19 local e isolado; o destino Neon reservado é apenas verificado como vazio e nunca recebe escrita. Isso preserva o destino até existir um gate separado, aprovado, para restauração remota.

A PR #2 permanece Draft. Não executar agency-external-backup.yml até o executor estar integrado em main, os três Environments terem readback aprovado e um SHA exato da main ser aprovado.
