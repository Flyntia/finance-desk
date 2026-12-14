"use client";
import { useActionState } from "react";
import Link from "next/link";
import { importAction, type ImportState } from "./actions";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importAction, { step: "start" });
  if (state.step === "done") {
    return (
      <div className="card">
        <p className="okMsg" role="status">Importati {state.created} clienti.{state.skipped.length ? ` ${state.skipped.length} righe saltate.` : ""}</p>
        {state.skipped.length ? <ul className="list">{state.skipped.map((s) => <li key={s.line}>Riga {s.line}: {s.reason}</li>)}</ul> : null}
        <p><Link href="/clienti">Vai ai clienti</Link></p>
      </div>
    );
  }
  if (state.step === "preview") {
    return (
      <div className="card">
        <p><b>{state.rows.length}</b> righe lette: <b>{state.valid}</b> valide, {state.rows.length - state.valid} con errori (saranno saltate). I clienti già presenti con lo stesso telefono o codice verranno saltati.</p>
        <div className="tableWrap"><table className="table">
          <thead><tr><th>Riga</th><th>Nominativo</th><th>Telefono</th><th>Email</th><th>Codice</th><th>Compleanno</th><th>Esito</th></tr></thead>
          <tbody>{state.rows.slice(0, 200).map((r) => (
            <tr key={r.line}><td>{r.line}</td><td>{r.displayName}</td><td>{r.phone ?? "—"}</td><td>{r.email ?? "—"}</td><td>{r.reference ?? "—"}</td>
              <td>{r.birthday ? `${r.birthday.day}/${r.birthday.month}${r.birthday.year ? "/" + r.birthday.year : ""}` : "—"}</td>
              <td>{r.errors.length ? <span className="error inline">{r.errors.join(", ")}</span> : "ok"}</td></tr>))}
          </tbody></table></div>
        {state.rows.length > 200 ? <p className="muted small">Mostrate le prime 200 righe.</p> : null}
        <form action={action} className="row">
          <input type="hidden" name="confirm" value="1" />
          <input type="hidden" name="csv" value={state.csv} />
          <button className="primary" type="submit" disabled={pending || state.valid === 0}>{pending ? "Importazione…" : `Importa ${state.valid} clienti`}</button>
          <Link href="/clienti/importa">Annulla</Link>
        </form>
      </div>
    );
  }
  return (
    <form action={action} className="card form narrow">
      {state.error ? <p className="error" role="alert">{state.error}</p> : null}
      <label htmlFor="file">File CSV (massimo 1 MB, 2000 righe)</label>
      <input id="file" name="file" type="file" accept=".csv,text/csv" required />
      <button className="primary" type="submit" disabled={pending}>{pending ? "Lettura…" : "Mostra anteprima"}</button>
    </form>
  );
}
