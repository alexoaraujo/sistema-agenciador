# Navegação por cursor na interface operacional

Candidata dependente da #85, sem mudança de API, schema, ACL, RLS ou Production. A interface mantém 25 registros visíveis e solicita 26; o registro adicional comprova próxima página, mas não é exibido nem usado como cursor. O último registro visível define after. A pilha de cursores permite retornar às páginas visitadas, sem consulta OFFSET. Uma nova busca, mudança de módulo ou mutação bem-sucedida reinicia a navegação. Consultas anteriores são canceladas; controles permanecem desabilitados enquanto carregam ou há mutação. Resposta inválida ou fora de ordem é rejeitada.

Os testes unitários validam filtro literal, limite, cursor, ordem e registro adicional. O CI existente valida HTTP/PG19 e build Next.js. Teste de navegação real no navegador com Auth0 continua pendente; não afirmar equivalência de UX operacional só a partir do build. A interface financeira e a listagem de vínculos acima de 100 registros permanecem fora deste escopo.

Evidência motivadora: PR #85, head 491a21165d5cdb4a2b272076d6be1ba862a5984c, job [148406925015](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48333174770/job/148406925015): média das medianas OFFSET 42,8822 ms e cursor 4,975 ms, redução 88,4% na página profunda sintética. Não é SLA de Production.


## Reforço de integridade e teste de navegação

A resposta também deve conter exclusivamente IDs maiores que o cursor solicitado; uma página repetida ou regressiva falha de modo fechado. O teste Chromium sintético usa uma cópia temporária do código, com uma página de montagem do componente criada somente durante o CI. O navegador intercepta as APIs com fixtures locais, sem Auth0, Neon ou Vercel. Nenhuma rota de teste é versionada dentro de app. A execução comprova comportamento do componente, não autenticação real ou admissão operacional.
