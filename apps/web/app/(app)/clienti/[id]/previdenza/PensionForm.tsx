"use client";
import { useActionState } from "react";
import { computePensionAction, pensionPdfAction, type PensionState } from "./actions";

const eur = (v: number) => v.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const NAMES = ["Prudente", "Base", "Favorevole"];

export function PensionForm({ clientId, canWrite }: { clientId: string; canWrite: boolean }) {
  const [s, action, pending] = useActionState<PensionState, FormData>(computePensionAction, { values: {}, errors: [], result: null, assumptions: [], limits: [], formula: "" });
  const v = (k: string, d = "") => s.values[k] ?? d;
  const field = (k: string, label: string, hint?: string, d = "") => (
    <label>{label}{hint ? <span className="muted small"> {hint}</span> : null}<input name={k} defaultValue={v(k, d)} inputMode="decimal" required /></label>);
  return (
    <form action={action} className="card">
      <input type="hidden" name="client" value={clientId} />
      <h2>Dati dichiarati</h2>
      <div className="grid3">
        {field("currentAge", "Età attuale")}{field("retirementAge", "Età di pensionamento")}{field("income", "Reddito netto mensile (€)")}
        {field("targetPct", "Reddito desiderato (% del reddito)")}{field("publicPension", "Pensione pubblica attesa (€/mese, euro di oggi)")}
        <label>Fonte della pensione pubblica<input name="publicSource" defaultValue={v("publicSource")} required minLength={3} maxLength={200} placeholder="es. simulazione INPS del 01/12/2026" /></label>
        <label>Capitale integrativo attuale (€)<input name="existing" defaultValue={v("existing", "0")} inputMode="decimal" /></label>
        <label>Versamento mensile attuale (€)<input name="contribution" defaultValue={v("contribution", "0")} inputMode="decimal" /></label>
        {field("payoutYears", "Anni di erogazione", "(ipotesi)")}
        {field("inflation", "Inflazione annua (%)", "(ipotesi)")}{field("payoutReturn", "Rendimento in erogazione (%)", "(ipotesi)")}
      </div>
      <h3>Scenari di accumulo (rendimento annuo netto dai costi, scritto da te)</h3>
      <div className="grid3">{NAMES.map((d, i) => (
        <label key={i}><input name={`sn${i}`} defaultValue={v(`sn${i}`, d)} aria-label={`Nome scenario ${i + 1}`} maxLength={40} />
          <input name={`sr${i}`} defaultValue={v(`sr${i}`)} inputMode="decimal" placeholder="% annuo (vuoto = non usato)" aria-label={`Rendimento scenario ${i + 1}`} /></label>))}
      </div>
      <label>Note interne (solo nel PDF interno)<textarea name="notes" defaultValue={v("notes")} rows={2} maxLength={2000} /></label>
      {s.errors.length ? <ul className="error" role="alert">{s.errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
      <p className="row"><button className="primary" type="submit" disabled={pending}>{pending ? "Calcolo…" : "Calcola"}</button></p>
      {s.result ? (
        <section aria-live="polite">
          <div className="kpis">
            <div><span className="muted small">Reddito obiettivo</span><b>{eur(s.result.targetMonthly)}</b><span className="muted small">al mese</span></div>
            <div><span className="muted small">Divario</span><b>{eur(s.result.gapMonthly)}</b><span className="muted small">al mese</span></div>
            <div><span className="muted small">Capitale necessario</span><b>{eur(s.result.capitalNeeded)}</b><span className="muted small">in {s.result.years} anni</span></div>
          </div>
          <table className="table"><thead><tr><th>Scenario</th><th>Rendimento</th><th>Reale</th><th>Capitale stimato</th><th>Scopertura</th><th>Versamento in più</th></tr></thead>
            <tbody>{s.result.scenarios.map((x) => <tr key={x.name}><td>{x.name}</td><td>{x.returnPct}%</td><td>{x.realReturnPct.toLocaleString("it-IT")}%</td><td>{eur(x.projectedCapital)}</td><td>{eur(x.shortfall)}</td><td>{eur(x.extraMonthlySaving)}/mese</td></tr>)}</tbody></table>
          <ul className="list small">{[...s.assumptions, ...s.limits].map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="muted small">Formula: {s.formula}</p>
          {canWrite ? (
            <p className="row">
              <button className="primary" formAction={pensionPdfAction} name="audience" value="client" type="submit">PDF per il cliente</button>
              <button className="ghost" formAction={pensionPdfAction} name="audience" value="internal" type="submit">PDF interno</button>
            </p>) : null}
          <p className="muted small">Il PDF usa i valori attualmente nel modulo: ricalcola prima se li hai cambiati.</p>
        </section>) : null}
    </form>
  );
}
