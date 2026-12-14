import Link from "next/link";
import { analyzePortfolio, ASSET_CLASS_LABEL } from "@finance-desk/engine";
import { getClient, getPortfolio, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { deletePortfolioAction } from "./actions";
import { portfolioPdfAction } from "./pdf";

const eur = (v: number) => v.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const COLORS = ["#1f3a8a", "#3b82f6", "#93c5fd", "#0f766e", "#a16207", "#7c3aed", "#be123c", "#475569", "#94a3b8", "#cbd5e1"];

export default async function PortfolioPage({ params, searchParams }: { params: Promise<{ pid: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const pid = parseUuid((await params).pid);
  const r = (await searchParams).r;
  const data = pid ? await withDb((db) => withTenant(db, id, async (d) => {
    const p = await getPortfolio(d, pid);
    return p ? { p, canWrite: (await getClient(d, p.clientId))?.canWrite ?? false } : null;
  }, { readOnly: true })) : null;
  if (!data) return <main><p className="error">Portafoglio non trovato.</p></main>;
  const { p, canWrite } = data;
  const a = analyzePortfolio(p.holdings, p.asOf);
  const v = a.value;
  return (
    <main>
      <p><Link href={`/clienti/${p.clientId}`}>← {p.clientName}</Link></p>
      <section className="hero compact">
        <p className="eyebrow">PORTAFOGLIO · DATI AL {p.asOf}</p>
        <h1>{p.name}</h1>
        <p>Descrizione del portafoglio importato{p.filename ? ` dal file «${p.filename}»` : ""}{p.createdBy ? ` da ${p.createdBy}` : ""}. Non è una valutazione né una raccomandazione; l&apos;app non modifica il portafoglio.</p>
      </section>
      {r === "forbidden" ? <p className="error">Operazione non consentita.</p> : r === "pdf_error" ? <p className="error">PDF non generato.</p> : null}
      <section className="kpis">
        <div><span className="muted small">Controvalore</span><b>{eur(v.total)}</b></div>
        <div><span className="muted small">Posizioni</span><b>{v.positions}</b></div>
        <div><span className="muted small">Prime 5 posizioni</span><b>{v.top5Pct.toLocaleString("it-IT")}%</b></div>
        <div><span className="muted small">Posizioni equivalenti</span><b>{v.effectivePositions.toLocaleString("it-IT")}</b></div>
        <div><span className="muted small">Costo corrente medio</span><b>{v.cost.weightedPct === null ? "n.d." : `${v.cost.weightedPct.toLocaleString("it-IT")}%`}</b><span className="muted small">su {v.cost.coveredPct.toLocaleString("it-IT")}% del valore</span></div>
      </section>
      {v.alerts.length ? <section className="card"><h2>Da guardare</h2><ul className="list">{v.alerts.map((x) => <li key={x}>{x}</li>)}</ul></section> : null}
      {[["Classe di attività", v.byAssetClass], ["Valuta", v.byCurrency]].map(([title, slices]) => (
        <section key={title as string} className="card">
          <h2>{title as string}</h2>
          <div className="bar" role="img" aria-label={`Ripartizione per ${(title as string).toLowerCase()}`}>
            {(slices as typeof v.byAssetClass).map((s, i) => <span key={s.key} style={{ width: `${s.pct}%`, background: COLORS[i % COLORS.length] }} />)}
          </div>
          <table className="table"><tbody>{(slices as typeof v.byAssetClass).map((s, i) => (
            <tr key={s.key}><td><span aria-hidden style={{ color: COLORS[i % COLORS.length] }}>■</span> {s.label}</td><td>{eur(s.value)}</td><td>{s.pct.toLocaleString("it-IT")}%</td></tr>))}</tbody></table>
        </section>))}
      <section className="card">
        <h2>Posizioni</h2>
        <div className="tableWrap"><table className="table">
          <thead><tr><th>Strumento</th><th>ISIN</th><th>Classe</th><th>Valuta</th><th>Controvalore</th><th>Peso</th><th>Costo corrente (fonte)</th></tr></thead>
          <tbody>{p.holdings.map((h) => (
            <tr key={h.line}><td>{h.productId ? <Link href={`/prodotti/${h.productId}`}>{h.name}</Link> : h.name}</td><td>{h.isin ?? "—"}</td>
              <td>{h.assetClass ? ASSET_CLASS_LABEL[h.assetClass] : "—"}</td><td>{h.currency ?? "—"}</td><td>{eur(h.marketValue)}</td>
              <td>{(Math.round(h.marketValue / v.total * 10000) / 100).toLocaleString("it-IT")}%</td>
              <td>{h.ongoingCost ? <>{h.ongoingCost.pct.toLocaleString("it-IT")}% <span className="muted small">({h.ongoingCost.source})</span></> : <span className="muted">non verificato</span>}</td></tr>))}
          </tbody></table></div>
      </section>
      {v.maturities.length ? <section className="card"><h2>Scadenze nei prossimi 12 mesi</h2><ul className="list">{v.maturities.map((m) => <li key={m.name + m.date}>{m.date} · {m.name} · {eur(m.value)}</li>)}</ul></section> : null}
      {v.cost.annualEstimate !== null ? <section className="card"><h2>Costi correnti documentati</h2>
        <p>Stima annua sulla parte coperta: <b>{eur(v.cost.annualEstimate)}</b> ({v.cost.coveredPct.toLocaleString("it-IT")}% del controvalore).</p>
        <ul className="list small">{v.cost.sources.map((s) => <li key={s}>{s}</li>)}</ul></section> : null}
      <section className="card">
        <h2>Dati mancanti, ipotesi e limiti</h2>
        <ul className="list small">{[...v.missing, ...a.assumptions, ...a.limits].map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="muted small">Formula: {a.formula}</p>
      </section>
      <section className="card row">
        {canWrite ? (<>
          <form action={portfolioPdfAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="audience" value="client" /><button className="primary" type="submit">PDF per il cliente</button></form>
          <form action={portfolioPdfAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="audience" value="internal" /><button className="ghost" type="submit">PDF interno</button></form>
          <form action={deletePortfolioAction}><input type="hidden" name="id" value={p.id} /><button className="ghost" type="submit">Elimina questo portafoglio</button></form>
        </>) : <p className="muted">Solo consultazione.</p>}
      </section>
    </main>
  );
}
