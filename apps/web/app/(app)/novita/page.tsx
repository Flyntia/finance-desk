import Link from "next/link";
import { listRadar, listWatch, radarStats, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { STATUS, fmtDate } from "./radar-format";

export default async function RadarPage({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const id = await requireIdentity();
  const { vista } = await searchParams;
  const onlyOpen = vista !== "tutte";
  const [stats, changes, sources] = await withDb((db) => withTenant(db, id, async (d) =>
    [await radarStats(d), await listRadar(d, { days: 180 }), await listWatch(d)] as const, { readOnly: true }));
  const shown = onlyOpen ? changes.filter((c) => !c.reviewed) : changes;
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">RADAR PRODOTTI</p>
        <h1>Cosa è cambiato nelle fonti</h1>
        <p>Finance Desk rilegge da solo le pagine e i documenti pubblici dei prodotti e conserva ogni versione: qui vedi cosa è
          cambiato, quando e per quali prodotti. Ultimo controllo: {fmtDate(stats.lastCheck)}.</p>
      </section>
      <div className="kpis">
        <div><small>Fonti controllate</small><b>{stats.sources}</b></div>
        <div><small>Cambiamenti ultimi 30 giorni</small><b>{stats.changes30}</b></div>
        <div><small>Da guardare</small><b>{stats.toReview}</b></div>
        <div><small>Non raggiungibili</small><b>{stats.unreachable}</b></div>
      </div>
      <section className="card">
        <div className="sectionHead"><h2>{onlyOpen ? "Da guardare" : "Tutti i cambiamenti (6 mesi)"}</h2>
          <Link href={onlyOpen ? "/novita?vista=tutte" : "/novita"}>{onlyOpen ? "Mostra anche quelli già visti" : "Solo da guardare"}</Link></div>
        {shown.length === 0 ? (
          <p className="muted">{changes.length === 0
            ? "Nessun cambiamento finora. Il primo controllo registra lo stato attuale; i cambiamenti compaiono dai controlli successivi (ogni 6 ore)."
            : "Hai già guardato tutti i cambiamenti."}</p>
        ) : (
          <ul className="list">{shown.map((c) => (
            <li key={c.id}>
              <span>
                <Link href={`/novita/${c.id}`}><b>{c.title}</b></Link>{" "}
                {c.numbersChanged ? <span className="badge warn">cifre cambiate</span> : null}{" "}
                {c.isDocument ? <span className="badge">nuovo documento</span> : null}{" "}
                {c.reviewed ? <span className="badge muted">visto</span> : null}
                <br /><small className="muted">{fmtDate(c.fetchedAt)} · {c.official ? "fonte ufficiale" : "stampa"}
                  {c.products.length ? ` · ${c.products.map((p) => p.name).join(", ")}` : ""}
                  {!c.isDocument ? ` · ${c.removedWords} parole tolte, ${c.addedWords} aggiunte` : ""}</small>
              </span>
              <Link href={`/novita/${c.id}`}>Vedi cosa è cambiato →</Link>
            </li>))}</ul>
        )}
      </section>
      <details className="card"><summary><b>Tutte le fonti controllate ({sources.length})</b></summary>
        <div className="tableWrap"><table className="table"><thead><tr><th>Fonte</th><th>Tipo</th><th>Ultimo controllo</th><th>Stato</th></tr></thead>
          <tbody>{sources.map((r) => <tr key={r.id}><td><a href={r.url} target="_blank" rel="noreferrer noopener">{r.title}</a></td><td>{r.official ? "Ufficiale" : "Stampa"}</td><td>{fmtDate(r.lastCheckedAt)}</td><td>{STATUS(r.lastStatus)}</td></tr>)}</tbody></table></div>
      </details>
      <p className="fine">Il Radar segnala i cambiamenti, non li interpreta: prima di usare un dato con un cliente controlla il documento ufficiale.</p>
    </main>
  );
}
