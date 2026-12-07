# PEOS — diagnóstico protegido da credencial Publisher

**Pacote para revisão offline. Não instalar ou disparar automaticamente.**

Objetivo: comprovar, em uma futura execução na main revisada, que o secret `PEOS_ADMISSION_APP_PRIVATE_KEY` do Environment `AGENCY-Protected-Admission-Publisher` autentica a App 6083101 e a instalação 189638645. A prova é independente do número de PR e não reutiliza a admissão da PR38.

## Conteúdo e testes
- `.github/workflows/peos-publisher-proof.yml`: dois jobs, checkout imutável, permissões read-only, primeiro job sem secrets, segundo vinculado ao Environment. Dispatch exclusivo da main e do mantenedor, primeira tentativa, input `approved_executor_sha` exato.
- `scripts/validation/peos-publisher-proof.py`: valida ref, workflow, run, Environment, política main-only, histórico de aprovação e identidade App/instalação/escopo; emite token metadata read e tenta revogá-lo mesmo em falha. Não publica status, não faz merge, não altera configuração.
- `test-offline.py`: fixtures de orquestração sem API ou credenciais reais.

```sh
python scripts/validation/peos-publisher-proof.py selftest
python scripts/validation/test-peos-publisher-proof.py
```

Testes locais: 2 casos positivos + 40 negativos; 7 cenários de orquestração; compilação Python; parsing YAML e validação de escopo dos secrets; assinatura e verificação JWT RSA com chave descartável. Nenhuma execução GitHub Actions real, lint actionlint ou revisão independente efetuada. Formatos de aprovação e disponibilidade das APIs no `GITHUB_TOKEN` precisam de confirmação em execução real; respostas inesperadas mantêm HOLD. Não comprova a atomicidade do merge, a expiração de evidências de E2E, a integridade integral dos rulesets ou a admissão operacional. Não é um controlador de merge.

## Bloqueio de bootstrap
O workflow só pode ser executado em main depois de uma integração revisada/autorizada por mecanismo que preserve as proteções vigentes. Não há autorização para mudar a main, o head da PR54 ou rulesets. Não execute em branch candidata com secrets, não amplie o Environment e não use bypass. Uma mudança da main altera a base da PR54: exige nova reconciliação e autorização específica. Alternativa de executor externo confiável requer projeto e autorização próprios; não demonstra o secret atual do Environment sem uma execução nativa protegida.

Somente após instalação legítima e revisão, o mantenedor poderá fornecer o SHA real da main contendo o workflow, dispará-lo e aprovar exclusivamente o job diagnóstico. A prova deverá ser revalidada nos logs, com `PASS_PUBLISHER_CREDENTIAL_ONLY_NOT_ADMISSION`, `temporary_token_revocation: PASS`, `final_readback: PASS` e job/run concluídos com sucesso. Resultados de jobs SKIPPED não constituem prova. Production permanece HOLD em todos os resultados.
