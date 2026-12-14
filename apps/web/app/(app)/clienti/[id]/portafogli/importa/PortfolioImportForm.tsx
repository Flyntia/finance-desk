"use client";
import { useActionState } from "react";
import Link from "next/link";
import { ASSET_CLASS_LABEL, PORTFOLIO_FIELDS, PORTFOLIO_FIELD_LABEL } from "@finance-desk/engine";
import { portfolioImportAction, type PfState } from "./actions";

export function PortfolioImportForm({ clientId }: { clientId: string }) {
  const [state, action, pending] = useActionState<PfState, FormData>(portfolioImportAction, { step: "start" });
  const client = <input type="hidden" name="client" value={clientId} />;
  if (state.step === "done") {
    return (
      <div className="card">
        <p className="okMsg" role="status">Importate {state.imported} posizioni{state.skipped ? `, ${state.skipped} righe saltate` : ""}.</p>
        <p><Link href={`/portafogli/${state.id}`}>Apri l&apos;analisi</Link></p>
      </div>
    );
  }
  if (state.step === "preview") {
    const valid = state.rows.filter((r) => !r.errors.length).length;
    return (
      <form action={action} className="card">
        {client}
        <input type="hidden" name="csv" value={state.csv} /><input type="hidden" name="filename" value={state.filename} />
        <input type="hidden" name="name" value={state.name} /><input type="hidden" name="asOf" value={state.asOf} />
        {state.error ? <p className="error" role="alert">{state.error}</p> : null}
        <h2>Colonne del file</h2>
        <p className="muted small">Ho riconosciuto le colonne dalle intestazioni: controlla e correggi, poi aggiorna l&apos;anteprima.</p>
        <div className="grid3">{PORTFOLIO_FIELDS.map((f) => (
          <label key={f}>{PORTFOLIO_FIELD_LABEL[f]}{f === "name" || f === "marketValue" ? " *" : ""}
            <select name={`map_${f}`} defaultValue={state.mapping[f] ?? ""}>
              <option value="">— non presente —</option>
              {state.header.map((h, i) => <option key={i} value={i}>{h || `Colonna ${i + 1}`}</option>)}
            </select></label>))}
        </div>
        <p className="row"><button className="ghost" type="submit" disabled={pending}>Aggiorna anteprima</button></p>
        <p><b>{state.rows.length}</b> righe: <b>{valid}</b> valide, {state.rows.length - valid} con errori (saranno saltate).</p>
        <div className="tableWrap"><table className="table">
          <thead><tr><th>Riga</th><th>Strumento</th><th>ISIN</th><th>Controvalore</th><th>Classe</th><th>Valuta</th><th>Scadenza</th><th>Esito</th></tr></thead>
          <tbody>{state.rows.slice(0, 200).map((r) => (
            <tr key={r.line}><td>{r.line}</td><td>{r.name}</td><td>{r.isin ?? "—"}</td><td>{r.marketValue?.toLocaleString("it-IT") ?? "—"}</td>
              <td>{r.assetClass ? ASSET_CLASS_LABEL[r.assetClass] : "—"}</td><td>{r.currency ?? "—"}</td><td>{r.maturity ?? "—"}</td>
              <td>{r.errors.length ? <span className="error inline">{r.errors.join(", ")}</span> : r.warnings.length ? <span className="muted">{r.warnings.join(", ")}</span> : "ok"}</td></tr>))}
          </tbody></table></div>
        <p className="row">
          <button className="primary" type="submit" name="confirm" value="1" disabled={pending || valid === 0}>{pending ? "Importazione…" : `Importa ${valid} posizioni`}</button>
          <Link href={`/clienti/${clientId}`}>Annulla</Link>
        </p>
      </form>
    );
  }
  return (
    <form action={action} className="card form narrow">
      {client}
      {state.error ? <p className="error" role="alert">{state.error}</p> : null}
      <label htmlFor="name">Nome del portafoglio</label>
      <input id="name" name="name" required minLength={2} maxLength={200} placeholder="es. Dossier titoli banca X" />
      <label htmlFor="asOf">Data dei controvalori</label>
      <input id="asOf" name="asOf" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
      <label htmlFor="file">File CSV (massimo 512 KB, 500 righe). Excel: salva come «CSV UTF-8».</label>
      <input id="file" name="file" type="file" accept=".csv,text/csv" required />
      <button className="primary" type="submit" disabled={pending}>{pending ? "Lettura…" : "Mostra anteprima"}</button>
    </form>
  );
}
