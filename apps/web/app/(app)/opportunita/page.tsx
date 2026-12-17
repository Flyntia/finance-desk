import { advisorInsights, catalog, listOpportunities, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { Insights } from "@/components/Insights";
import { lastSyncAt, marketSnapshot } from "@/lib/markets";
import { matchStatusAction, refreshAction } from "./actions";

const STATUS: Record<string, string> = { suggested: "Da valutare", advisor_review: "In valutazione", contact_planned: "Contatto pianificato", dismissed: "Scartata", converted_to_task: "Attività creata" };
const MSG: Record<string, { ok: boolean; text: string }> = {
  invalid: { ok: false, text: "Richiesta non valida." }, forbidden: { ok: false, text: "Operazione non consentita al tuo ruolo." },
  advisor_review: { ok: true, text: "Segnata come in valutazione." }, contact_planned: { ok: true, text: "Segnata come contatto pianificato (il contatto lo fai tu)." },
  dismissed: { ok: true, text: "Scartata." }, converted_to_task: { ok: true, text: "Attività creata nella scheda del cliente." },
};

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<{ r?: string; n?: string; stato?: string }> }) {
  const id = await requireIdentity();
  const sp = await searchParams;
  const filter = sp.stato && STATUS[sp.stato] ? sp.stato : undefined;
  const ecbRate = (await marketSnapshot()).values.dfr?.last.value ?? null;
  const syncAt = await lastSyncAt();
  const { rows, products, insights } = await withDb((db) => withTenant(db, id, async (d) => ({
    rows: await listOpportunities(d, { status: filter }), products: await catalog(d), insights: await advisorInsights(d, { ecbRate, lastSyncAt: syncAt }),
  }), { readOnly: true }));
  const writer = id.role === "owner" || id.role === "admin" || id.role === "advisor";
  const msg = sp.r === "refreshed" ? { ok: true, text: `Calcolo aggiornato: ${Number(sp.n) || 0} clienti da approfondire per il prodotto scelto.` } : sp.r ? MSG[sp.r] : undefined;
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">OPPORTUNITÀ</p>
        <h1>Clienti da approfondire</h1>
        <p>Regole fisse, non AI: un cliente compare solo se quanto ha dichiarato in una consulenza finalizzata è compatibile con i dati <strong>verificati</strong> del prodotto (per esempio orizzonte e periodo di detenzione). Non è una raccomandazione, né una verifica del mercato di riferimento, né una valutazione di adeguatezza. Ordine alfabetico, nessuna classifica. Nessun cliente viene contattato automaticamente.</p>
      </section>
      <Insights items={insights} />
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      {writer ? (
        <section className="card"><h2>Calcola per un prodotto</h2>
          <form action={refreshAction} className="row">
            <select name="product" aria-label="Prodotto" required>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="primary" type="submit" disabled={!products.length}>Calcola</button>
          </form>
          <p className="muted small">Considera solo i tuoi clienti. Le decisioni già prese restano.</p>
        </section>) : null}
      <nav className="row small" aria-label="Filtro">
        <a href="/opportunita">Tutte</a>{Object.entries(STATUS).map(([k, v]) => <a key={k} href={`/opportunita?stato=${k}`}>{v}</a>)}
      </nav>
      {rows.length === 0 ? <p className="muted">Nessuna opportunità{filter ? " con questo stato" : ""}.</p> : rows.map((m) => (
        <section key={m.id} className="card">
          <h2><a href={`/clienti/${m.clientId}`}>{m.clientName}</a> · <a href={`/prodotti/${m.productId}`}>{m.productName}</a> <span className="badge">{STATUS[m.status] ?? m.status}</span></h2>
          <h3>Perché</h3><ul className="list">{m.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
          <h3>Dati usati e fonti</h3><ul className="list small">{m.dataUsed.map((x) => <li key={x}>{x}</li>)}</ul>
          <h3>Informazioni mancanti</h3><ul className="list small">{m.missing.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="muted small">{m.limits.join(" ")}</p>
          {m.reviewedAt ? <p className="muted small">Ultima decisione: {m.reviewer} il {m.reviewedAt.slice(0, 10)}</p> : null}
          {writer ? (
            <form action={matchStatusAction} className="row"><input type="hidden" name="id" value={m.id} />
              <button className="ghost" name="status" value="advisor_review" type="submit">In valutazione</button>
              <button className="ghost" name="status" value="contact_planned" type="submit">Contatto pianificato</button>
              <button className="ghost" name="status" value="converted_to_task" type="submit">Crea attività</button>
              <button className="ghost" name="status" value="dismissed" type="submit">Scarta</button>
            </form>) : null}
        </section>))}
    </main>
  );
}
