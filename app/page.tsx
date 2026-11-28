export default function Home() {
  return (
    <main className="shell">
      <section className="panel" aria-labelledby="app-title">
        <span className="eyebrow">Ambiente de desenvolvimento · P0</span>
        <h1 id="app-title">Sistema Agenciador</h1>
        <p className="lede">
          Gestão individual de agenciamento de fretes rodoviários.
        </p>
        <div className="notice" role="status">
          <strong>Operações indisponíveis</strong>
          <p>
            Esta interface é exclusivamente uma validação técnica do Next.js.
            O acesso autenticado, os cadastros, as propostas, os fretes e os recebimentos
            ainda não estão habilitados.
          </p>
        </div>
        <dl className="details">
          <div><dt>Fase</dt><dd>Fundação e testes</dd></div>
          <div><dt>Operadores</dt><dd>Um único agenciador</dd></div>
          <div><dt>Dados reais</dt><dd>Não permitidos</dd></div>
          <div><dt>Produção</dt><dd>Bloqueada</dd></div>
        </dl>
      </section>
      <footer>Sem login, APIs de negócio, persistência ou operações comerciais neste estágio.</footer>
    </main>
  );
}
