const CHIPS = ["costi conto BG Più", "PAC rata minima", "polizza lussemburghese", "previdenza deducibilità", "BG Solution linee", "credit lombard", "cedola", "successione"];

export function BigSearch({ q = "", autoFocus = false }: { q?: string; autoFocus?: boolean }) {
  return (
    <form action="/cerca" className="bigsearch" role="search">
      <label htmlFor="q" className="sr">Cosa cerchi?</label>
      <input id="q" name="q" defaultValue={q} placeholder="Scrivi cosa cerchi: un prodotto, un costo, una domanda…" autoFocus={autoFocus} autoComplete="off" />
      <button className="primary" type="submit">Cerca</button>
      <div className="chips">{CHIPS.map((c) => <a key={c} href={`/cerca?q=${encodeURIComponent(c)}`}>{c}</a>)}</div>
    </form>
  );
}
