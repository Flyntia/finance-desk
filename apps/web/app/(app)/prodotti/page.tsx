import Link from "next/link";
import { catalog, catalogIssuers, productCards, withTenant, type CatalogFilters } from "@finance-desk/db";
import { getMode } from "@/lib/mode";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { createProductAction } from "./actions";
import { MESSAGES, fmtValue, isWriter } from "./messages";

const CATEGORIES = ["fondi", "polizze", "previdenza", "certificati", "gestioni", "altro"]; // only for the "new product" form
type Q = { r?: string; q?: string; emittente?: string; categoria?: string; sri?: string; costi?: string; vista?: string };

function parseFilters(q: Q): CatalogFilters {
  const f: CatalogFilters = {};
  if (q.q && q.q.length <= 100) f.text = q.q;
  if (q.emittente && q.emittente.length <= 200) f.issuer = q.emittente;
  if (q.categoria && q.categoria.length <= 100) f.category = q.categoria;
  const sri = Number(q.sri);
  if (Number.isInteger(sri) && sri >= 1 && sri <= 7) f.sriMax = sri;
  const c = Number((q.costi ?? "").replace(",", "."));
  if (q.costi && c >= 0 && c <= 10) f.ongoingMax = c;
  return f;
}

async function TableView({ q }: { q: Q }) {
  const id = await requireIdentity();
  const msg = q.r ? MESSAGES[q.r] : undefined;
  const filters = parseFilters(q);
  const { items, issuers, cards } = await withDb((db) =>
    withTenant(db, id, async (d) => ({ items: await catalog(d, filters), issuers: await catalogIssuers(d), cards: await productCards(d) }), { readOnly: true }));
  const cats = [...new Set(cards.map((c) => c.category))].sort();
  const tagOf = new Map(cards.map((c) => [c.id, c]));
  const filtered = Object.keys(filters).length > 0;
  return (
    <main>
      <section className="hero compact art art-prodotti">
        <p className="eyebrow">CATALOGO · VISTA TABELLA</p>
        <h1>Prodotti</h1>
        <p>Filtra, ordina e confronta fino a 4 prodotti. Rischio e costi compaiono quando sono stati letti dal documento ufficiale e confermati. <Link href="/prodotti">Torna alle schede</Link></p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}

      <form method="get" className="filters" aria-label="Filtri del catalogo">
        <label>Cerca<input name="q" defaultValue={q.q ?? ""} placeholder="nome o ISIN" maxLength={100} /></label>
        <label>Emittente<select name="emittente" defaultValue={q.emittente ?? ""}><option value="">Tutti</option>{issuers.map((i) => <option key={i}>{i}</option>)}</select></label>
        <label>Area<select name="categoria" defaultValue={q.categoria ?? ""}><option value="">Tutte</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></label><input type="hidden" name="vista" value="tabella" />
        <label>Rischio (SRI) fino a<select name="sri" defaultValue={q.sri ?? ""}><option value="">Qualsiasi</option>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>Costi annui fino a %<input name="costi" defaultValue={q.costi ?? ""} inputMode="decimal" placeholder="es. 1,5" maxLength={5} /></label>
        <button className="ghost" type="submit">Filtra</button>
        {filtered ? <Link href="/prodotti?vista=tabella">Azzera</Link> : null}
      </form>
      {filters.sriMax !== undefined || filters.ongoingMax !== undefined ? (
        <p className="muted small">I filtri su rischio e costi escludono i prodotti per cui quel dato non è ancora verificato.</p>
      ) : null}

      {items.length === 0 ? <p className="muted">Nessun prodotto{filtered ? " con questi filtri" : " ancora"}.</p> : (
        <form method="get" action="/prodotti/confronta">
          <div className="tableWrap"><table className="table">
            <thead><tr><th><span className="sr">Confronta</span></th><th>Prodotto</th><th>In breve</th><th>Doc.</th><th>Rischio (SRI)</th><th>Costi annui</th><th>Costi di ingresso</th><th>Periodo raccomandato</th></tr></thead>
            <tbody>{items.map((p) => (
              <tr key={p.id}>
                <td><input type="checkbox" name="id" value={p.id} aria-label={`Confronta ${p.name}`} /></td>
                <td><Link href={`/prodotti/${p.id}`}><b>{p.name}</b></Link><br /><small className="muted">{p.category}</small></td>
                <td><small>{tagOf.get(p.id)?.tag ?? "—"}</small></td><td>{tagOf.get(p.id)?.documents || "—"}</td>
                {(["sri", "ongoing_costs_pct", "entry_costs_pct", "recommended_holding_years"] as const).map((k) => {
                  const v = p.facts[k];
                  return <td key={k}>{v ? <b title={v.documentName}>{fmtValue(v.value, v.unit)}</b> : <span className="muted">—</span>}</td>;
                })}
              </tr>))}
            </tbody></table></div>
          <p><button className="ghost" type="submit">Confronta i selezionati (2-4)</button></p>
        </form>
      )}
      <p className="fine">Dati tratti dai documenti ufficiali dei prodotti. Non costituiscono una raccomandazione né una valutazione di adeguatezza.</p>

      {isWriter(id.role) ? (
        <section aria-labelledby="new-title" className="card">
          <h2 id="new-title">Nuovo prodotto</h2>
          <form action={createProductAction} className="form narrow">
            <label htmlFor="name">Nome</label>
            <input id="name" name="name" required minLength={2} maxLength={200} />
            <label htmlFor="issuer">Emittente o casa prodotto</label>
            <input id="issuer" name="issuer" maxLength={200} />
            <label htmlFor="category">Categoria</label>
            <select id="category" name="category" defaultValue="fondi">{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
            <button className="primary" type="submit">Crea prodotto</button>
          </form>
        </section>
      ) : null}
    </main>
  );
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Q> }) {
  const q = await searchParams;
  const mode = await getMode();
  if (mode === "pro" && q.vista === "tabella") return <TableView q={q} />;
  const id = await requireIdentity();
  const msg = q.r ? MESSAGES[q.r] : undefined;
  const all = await withDb((db) => withTenant(db, id, (d) => productCards(d), { readOnly: true }));
  const cats = [...new Set(all.map((c) => c.category))].sort((a, b) => Number(a.startsWith("Altri")) - Number(b.startsWith("Altri")) || a.localeCompare(b));
  const text = (q.q ?? "").trim().toLowerCase();
  const shown = all.filter((c) => (!q.categoria || c.category === q.categoria) &&
    (!text || `${c.name} ${c.tag ?? ""} ${c.serve ?? ""}`.toLowerCase().includes(text)));
  const groups = cats.filter((c) => shown.some((s) => s.category === c));
  const link = (cat?: string) => `/prodotti${cat ? `?categoria=${encodeURIComponent(cat)}` : ""}`;
  return (
    <main>
      <section className="hero compact art art-prodotti">
        <p className="eyebrow">CATALOGO</p>
        <h1>Prodotti</h1>
        <p>{all.length} prodotti della gamma. Tocca un prodotto per vedere a cosa serve, per chi è, costi, rischi, domande frequenti e documenti.</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      <form method="get" className="row" role="search">
        {q.categoria ? <input type="hidden" name="categoria" value={q.categoria} /> : null}
        <input name="q" defaultValue={q.q ?? ""} placeholder="Filtra per nome o parola" aria-label="Filtra prodotti" />
        <button className="ghost" type="submit">Filtra</button>
        {mode === "pro" ? <Link className="ghost" href="/prodotti?vista=tabella">Vista tabella e confronto</Link> : null}
      </form>
      <div className="chips">
        <Link className={!q.categoria ? "on" : ""} href={link()}>Tutti</Link>
        {cats.map((c) => <Link key={c} className={q.categoria === c ? "on" : ""} href={link(c)}>{c}</Link>)}
      </div>
      {shown.length === 0 ? <p className="muted">Nessun prodotto trovato. <Link href={`/cerca?q=${encodeURIComponent(q.q ?? "")}`}>Cerca in tutta l’app</Link></p> : null}
      {groups.map((g) => (
        <section key={g}>
          <h2 className="groupTitle">{g}</h2>
          <ul className="pcards">{shown.filter((c) => c.category === g).map((c) => (
            <li key={c.id}><Link href={`/prodotti/${c.id}`}>
              <b>{c.name}</b>
              {c.tag ? <span className="tag">{c.tag}</span> : null}
              {c.serve ? <p>{c.serve.length > 170 ? c.serve.slice(0, 170) + "…" : c.serve}</p> : null}
              <small className="muted">{c.documents ? `${c.documents} documenti` : "nessun documento caricato"}</small>
            </Link></li>))}
          </ul>
        </section>))}
      {isWriter(id.role) && mode === "pro" ? <p><Link href="/prodotti?vista=tabella#new-title">Aggiungi un prodotto</Link></p> : null}
      <p className="fine">Contenuti a uso interno del consulente. Non costituiscono una raccomandazione né una valutazione di adeguatezza.</p>
    </main>
  );
}
