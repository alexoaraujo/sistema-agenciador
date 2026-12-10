# Identidade permanente Neon — contrato offline

O contrato identifica o projeto isolado auditado e as branches irmãs preview e development com seus endpoints exatos. Ambas usam o banco agenciador, não o legado agenciador_db. O perfil descartável legado conserva projeto, ancestralidade, banco, expiração de metadados e verificações reais existentes.

As branches permanentes não têm expiração Neon. Exigir autorização independente de curta duração, ligada à candidata, deployment, Environment e branch, com verificação de expiração e revogação na execução e na publicação. Não inventar expires_at nem substituir o controle de lease real.

O registro histórico informa que as roles de concorrência foram criadas NOLOGIN, sem associação ou uso do schema agency; revalidar o estado atual antes de habilitar. Rotacionar credenciais com segurança, entregar secrets exclusivos da branch e comprovar TLS direto libpq, channel binding, transação READ ONLY, roles da sessão, ACL de runtime, RLS forçada, conexões independentes e limpeza. Não imprimir credenciais.

O controlador de identidade main-only está instalado na main consultada em 09/12/2026, mas identidade e formato de URL não comprovam conectividade, custódia, autorização ou admissão operacional. Production e perfil legado não são alterados por este documento.

## Decisão de arquitetura — 2026-12-10

O alvo oficial P2 é o projeto `steep-fog-20143280`, banco `agenciador`. Readback Neon: baseline `br-jolly-queen-b6lebjzw`, Preview `br-quiet-feather-b6j6fdvc`, Development `br-royal-moon-b6mpjt1v`. O login histórico `agenciador_concurrency_login` está NOLOGIN no Preview; as duas sessões de teste devem usar o login restrito `agenciador_runtime_login`, sem conceder novas permissões. A validação de formato não atesta duas sessões reais nem autoriza conexão.

O perfil legado não deve aceitar nenhum dos três endpoints do projeto P2 permanente, nem seus IDs de branch e endpoint em operações. O executor 0009 exige o banco `agenciador`; a fixture de upgrade usa esse mesmo nome em um cluster local isolado. A emissão SQL não atesta a identidade do servidor: uma futura execução remota depende de um controlador protegido que valide projeto, branch descartável, endpoint, host, lease, SHA e autorização antes de abrir a conexão. Não executar na baseline, Preview, Development ou Production durante a preparação.

Os executores descartáveis históricos continuam com seu contrato original; não são autorizados para o projeto P2 Clean por substituição de constantes. A adaptação de custódia e o Probe permanente exigem revisão separada, incluindo compatibilidade entre as PRs #88 e #92. Nenhuma admissão operacional é concedida por esta decisão.
