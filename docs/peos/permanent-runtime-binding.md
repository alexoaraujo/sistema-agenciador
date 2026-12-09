# Runtime do Preview permanente — preparação

O perfil opt-in permanent-preview está presente em development e é exclusivo do Neon Preview isolado, com banco agenciador. O perfil descartável legado continua usando agenciador_db. O perfil permanente exige projeto Vercel, branch Git, branch/endpoint/host Neon, flag habilitada, SHA revisado, autorização com emissão e expiração válidas (máximo de uma hora) e formato restrito da conexão. Os caminhos de proprietário e operações compartilham a mesma validação. Development não possui perfil operacional habilitado. Schema, RLS e SQL de validação de roles permanecem inalterados.

As variáveis de autorização do runtime são snapshots vinculados ao deployment, não um serviço de revogação em tempo real. Para revogação antecipada, bloquear acesso externamente e revogar ou rotacionar credenciais conforme necessário. Não presumir que um deployment imutável antigo receba novas variáveis.

O controlador de identidade da main não substitui um gate operacional. Exigir revalidação protegida da autorização e execução antes de operações reais ou publicação. O SDK serverless utiliza HTTPS, não libpq; a comprovação de TLS direto e channel binding permanece um Probe independente. Não habilitar API nem provisionar secrets sem isolamento validado e autorização. Production HOLD.
