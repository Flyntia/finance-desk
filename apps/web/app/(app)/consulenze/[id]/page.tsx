import Link from "next/link";
import { catalog, getSession, listReports, parseUuid, withTenant } from "@finance-desk/db";
import { GOALS } from "@finance-desk/engine";
import type { ProposalSnapshot } from "@finance-desk/reports";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { fmtDateTime } from "../../clienti/messages";
import { deleteDraftAction, finalizeAction, proposalPdfAction, saveDraftAction } from "../actions";
import { computeSession } from "../compute";
import { SCENARIO_NAMES } from "../parse";

const GOAL_LABEL: Record<string, string> = { pensione: "Integrazione pensionistica", casa: "Acquisto casa", studi: "Studi dei figli", riserva: "Riserva di liquidità", capitale: "Crescita del capitale", altro: "Altro" };
const MSG: Record<string, { ok: boolean; text: string }> = {
  saved: { ok: true, text: "Bozza salvata. Il calcolo qui sotto usa i dati salvati." },
  finalized: { ok: true, text: "Consulenza finalizzata: dati, fonti, ipotesi e risultati sono congelati. Ora puoi generare i PDF." },
  pdf: { ok: true, text: "PDF generato e archiviato sulla scheda del cliente." },
  forbidden: { ok: false, text: "Operazione non consentita (cliente non affidato a te, ruolo, o consulenza già finalizzata)." },
};
const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const pct = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`;

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string; e?: string; pdf?: string }> }) {
  const id = await requireIdentity();
  const sid = parseUuid((await params).id);
  const q = await searchParams;
  if (!sid) return <main><p className="error">Consulenza non trovata.</p></main>;
  const data = await withDb((db) => withTenant(db, id, async (d) => {
    const s = await getSession(d, sid);
    if (!s) return null;
    return { s, c: await computeSession(d, s), all: s.status === "draft" ? await catalog(d) : [], reports: await listReports(d, { sessionId: sid }) };
  }, { readOnly: true }));
  if (!data) return <main><p><Link href="/clienti">← Clienti</Link></p><p className="error">Consulenza non trovata o cliente non affidato a te.</p></main>;
  const { s, c, all, reports } = data;
  const msg = q.r ? MSG[q.r] : undefined;
  const err = q.e && q.e.length <= 160 ? q.e : null;
  const draft = s.status === "draft";
  const edit = draft && s.canWrite;
  const a = c.draft?.advisory;
  const snap = s.snapshot as unknown as ProposalSnapshot | null;
  const hidden = <input type="hidden" name="session" value={s.id} />;
  const result = draft ? c.result?.value ?? null : snap?.alternatives ?? null;
  const scenarios = draft ? a?.scenarios ?? [] : snap?.input.scenarios ?? [];

  return (
    <main>
      <p><Link href={`/clienti/${s.clientId}`}>← {s.clientName}</Link></p>
      <section className="hero compact">
        <p className="eyebrow">CONSULENZA · {draft ? "BOZZA" : `FINALIZZATA IL ${fmtDateTime(s.finalizedAt).toUpperCase()}`}</p>
        <h1>{s.title}</h1>
        <p>{s.clientName} · {s.advisorName}. Strumento di supporto: mostra l&apos;effetto dei costi documentati con scenari che scegli tu. Non classifica i prodotti e non valuta l&apos;adeguatezza.</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}{q.pdf && parseUuid(q.pdf) ? <> · <a href={`/report/${q.pdf}`}>Scarica il PDF</a></> : null}</p> : null}
      {err ? <p className="error" role="alert">{err}</p> : null}

      {edit ? (
        <form action={saveDraftAction} className="card form">
          {hidden}
          <h2>1. Obiettivo e dati del cliente</h2>
          <div className="grid3">
            <label>Obiettivo<select name="goal" defaultValue={a?.goal ?? ""} required><option value="" disabled>Scegli…</option>{GOALS.map((g) => <option key={g} value={g}>{GOAL_LABEL[g]}</option>)}</select></label>
            <label>Dettaglio (facoltativo)<input name="goalNote" defaultValue={a?.goalNote ?? ""} maxLength={200} /></label>
            <label>Orizzonte (anni)<input name="horizon" inputMode="numeric" defaultValue={a?.horizonYears ?? ""} required /></label>
            <label>Modalità<select name="mode" defaultValue={a?.mode ?? "monthly"}><option value="monthly">Versamento mensile</option><option value="lump">Unica soluzione</option></select></label>
            <label>Importo (€)<input name="amount" inputMode="decimal" defaultValue={a?.amount ?? ""} required /></label>
            <label>Contenitore<select name="wrapper" defaultValue={a?.wrapper ?? "taxable"}><option value="taxable">Investimento tassato</option><option value="pension">Previdenza complementare</option></select></label>
          </div>
          <h2>2. Ripartizione e scenari (ipotesi tue)</h2>
          <div className="grid3">
            <label>Azionario %<input name="equity" inputMode="decimal" defaultValue={a ? a.mix.equity * 100 : ""} required /></label>
            <label>Obbligazionario %<input name="bonds" inputMode="decimal" defaultValue={a ? a.mix.bonds * 100 : ""} required /></label>
            <label>Gestione separata %<input name="guaranteed" inputMode="decimal" defaultValue={a ? a.mix.guaranteed * 100 : "0"} required /></label>
          </div>
          <table className="table"><thead><tr><th>Scenario</th><th>Azionario % annuo</th><th>Obbligazionario % annuo</th><th>Gest. separata % annuo</th></tr></thead>
            <tbody>{SCENARIO_NAMES.map((n, i) => { const sc = a?.scenarios.find((x) => x.name === n); return (
              <tr key={n}><td>{n}</td>
                <td><input name={`s${i}e`} inputMode="decimal" defaultValue={sc?.equity ?? ""} aria-label={`${n} azionario`} /></td>
                <td><input name={`s${i}b`} inputMode="decimal" defaultValue={sc?.bonds ?? ""} aria-label={`${n} obbligazionario`} /></td>
                <td><input name={`s${i}g`} inputMode="decimal" defaultValue={sc?.guaranteed ?? ""} aria-label={`${n} gestione separata`} /></td></tr>); })}
            </tbody></table>
          <p className="muted small">Nessun valore predefinito: i rendimenti sono ipotesi che scrivi tu e compaiono così nel PDF. Righe vuote = scenario non usato.</p>
          <h2>3. Prodotti discussi (massimo 4)</h2>
          <p className="muted small">Nel calcolo entrano solo i prodotti con costi correnti e di ingresso verificati dal KID. L&apos;elenco è in ordine alfabetico, non è una selezione.</p>
          <div className="checks">{all.map((p) => (
            <label key={p.id} className="check"><input type="checkbox" name="product" value={p.id} defaultChecked={s.productIds.includes(p.id)} /> {p.name}
              <small className="muted">{p.facts.ongoing_costs_pct ? ` · costi ${pct(Number(p.facts.ongoing_costs_pct.value))}` : " · costi non verificati"}</small></label>))}
          </div>
          <div className="grid3">
            <label>Oppure costi a mano: correnti % annuo<input name="manualOngoing" inputMode="decimal" defaultValue={c.draft?.manual?.ongoing ?? ""} /></label>
            <label>ingresso %<input name="manualEntry" inputMode="decimal" defaultValue={c.draft?.manual?.entry ?? ""} /></label>
          </div>
          <h2>4. Note (solo nella versione interna)</h2>
          <textarea name="notes" defaultValue={s.notes ?? ""} rows={3} maxLength={5000} />
          <button className="primary" type="submit">Salva e calcola</button>
        </form>
      ) : null}

      {c.error && draft ? <p className="error">{c.error}</p> : null}
      {(draft ? c.excluded : snap?.excluded ?? []).length ? <p className="muted">Non inclusi nel calcolo: {(draft ? c.excluded : snap!.excluded).join("; ")}.</p> : null}
      {result ? (
        <section className="card">
          <h2>{draft ? "Anteprima del calcolo" : "Risultato congelato"}</h2>
          <div className="tableWrap"><table className="table">
            <thead><tr><th>Alternativa</th><th>Costi</th>{scenarios.map((x) => <th key={x.name}>{x.name}: valore netto</th>)}</tr></thead>
            <tbody>{result.map((r) => (
              <tr key={r.label}><td><b>{r.label}</b><br /><small className="muted">fonte: {r.source}</small></td>
                <td>correnti {pct(r.ongoingPercent)}/anno<br />ingresso {pct(r.entryPercent)}</td>
                {r.scenarios.map((x) => <td key={x.name}>{eur(x.netValue)}<br /><small className="muted">versato {eur(x.totalPaid)} · costi {eur(x.costs)} · imposte {eur(x.tax)}</small></td>)}</tr>))}
            </tbody></table></div>
          <details><summary>Formula, ipotesi e limiti</summary><ul className="list">
            {(draft ? [c.result!.formula, ...c.result!.assumptions, ...c.result!.limits] : [snap!.formula, ...snap!.assumptions, ...snap!.limits]).map((x) => <li key={x}>{x}</li>)}
          </ul></details>
        </section>
      ) : null}

      {edit ? (
        <section className="card">
          <h2>5. Finalizza</h2>
          <p className="muted">Finalizzando, dati, fonti, ipotesi e risultati vengono congelati e non si possono più modificare. Poi potrai generare il PDF per il cliente e quello interno.</p>
          <div className="row">
            <form action={finalizeAction}>{hidden}<button className="primary" type="submit" disabled={!c.result}>Finalizza la consulenza</button></form>
            <form action={deleteDraftAction}>{hidden}<button className="danger" type="submit">Elimina bozza</button></form>
          </div>
        </section>
      ) : null}

      {!draft ? (
        <section className="card">
          <h2>Documenti PDF</h2>
          {s.canWrite ? (
            <div className="row">
              <form action={proposalPdfAction}>{hidden}<input type="hidden" name="audience" value="client" /><button className="primary" type="submit">Genera PDF per il cliente</button></form>
              <form action={proposalPdfAction}>{hidden}<input type="hidden" name="audience" value="internal" /><button className="ghost" type="submit">Genera PDF interno (con note)</button></form>
            </div>) : null}
          {reports.length === 0 ? <p className="muted">Nessun PDF generato.</p> : (
            <ul className="list">{reports.map((r) => (
              <li key={r.id}><span><a href={`/report/${r.id}`}>{r.audience === "client" ? "Per il cliente" : "Interno"} · {fmtDateTime(r.createdAt)}</a> <small className="muted">· {r.createdBy} · {r.templateVersion} · SHA-256 {r.sha256.slice(0, 12)}…</small></span></li>))}
            </ul>)}
          <p className="fine">Ogni PDF resta archiviato con la sua impronta SHA-256: se il file venisse alterato, il download viene bloccato.</p>
        </section>
      ) : null}
    </main>
  );
}
