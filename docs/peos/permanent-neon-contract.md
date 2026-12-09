# Identidade permanente Neon — contrato offline

O contrato identifica o projeto isolado auditado e as branches irmãs preview e development com seus endpoints exatos. Ambas usam o banco agenciador, não o legado agenciador_db. O perfil descartável legado conserva projeto, ancestralidade, banco, expiração de metadados e verificações reais existentes.

As branches permanentes não têm expiração Neon. Exigir autorização independente de curta duração, ligada à candidata, deployment, Environment e branch, com verificação de expiração e revogação na execução e na publicação. Não inventar expires_at nem substituir o controle de lease real.

O registro histórico informa que as roles de concorrência foram criadas NOLOGIN, sem associação ou uso do schema agency; revalidar o estado atual antes de habilitar. Rotacionar credenciais com segurança, entregar secrets exclusivos da branch e comprovar TLS direto libpq, channel binding, transação READ ONLY, roles da sessão, ACL de runtime, RLS forçada, conexões independentes e limpeza. Não imprimir credenciais.

O controlador de identidade main-only está instalado na main consultada em 09/12/2026, mas identidade e formato de URL não comprovam conectividade, custódia, autorização ou admissão operacional. Production e perfil legado não são alterados por este documento.
