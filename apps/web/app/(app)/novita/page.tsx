import { listWatch, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" }) : "mai");
const STATUS = (s: string | null) => (!s ? "in attesa" : s === "ok" ? "ok" : s === "robots" ? "il sito non consente letture automatiche" : s.startsWith("http_") ? `non raggiungibile (${s.slice(5)})` : "errore di lettura");

export default async function NewsPage() {
  const id = await requireIdentity();
  const rows = await withDb((db) => withTenant(db, id, (d) => listWatch(d), { readOnly: true }));
  const changed = rows.filter((r) => r.lastChangedAt);
  const last = rows.map((r) => r.lastCheckedAt).filter(Boolean).sort().at(-1) ?? null;
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">NOVITÀ</p>
        <h1>Aggiornamenti dalle fonti</h1>
        <p>Finance Desk controlla da solo, ogni giorno, le {rows.length} fonti pubbliche dei prodotti (siti e documenti Banca Generali, stampa specializzata). Se un documento ufficiale cambia, lo scarica e lo aggiunge al prodotto. Ultimo controllo: {fmt(last)}.</p>
      </section>
      <section className="card"><h2>Cambiate di recente</h2>
        {changed.length === 0 ? <p className="muted">Nessun cambiamento rilevato finora. Il primo controllo registra lo stato attuale; i cambiamenti compaiono dai controlli successivi.</p> : (
          <ul className="list">{changed.map((r) => <li key={r.id}><span><b>{r.title}</b>{r.official ? " · ufficiale" : ""}<br /><small className="muted">cambiata il {fmt(r.lastChangedAt)}</small></span><a href={r.url} target="_blank" rel="noreferrer noopener">Apri ↗</a></li>)}</ul>)}
      </section>
      <details className="card"><summary><b>Tutte le fonti controllate</b></summary>
        <div className="tableWrap"><table className="table"><thead><tr><th>Fonte</th><th>Tipo</th><th>Ultimo controllo</th><th>Stato</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td><a href={r.url} target="_blank" rel="noreferrer noopener">{r.title}</a></td><td>{r.official ? "Ufficiale" : "Stampa"}</td><td>{fmt(r.lastCheckedAt)}</td><td>{STATUS(r.lastStatus)}</td></tr>)}</tbody></table></div>
      </details>
    </main>
  );
}
