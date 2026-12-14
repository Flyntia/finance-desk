import { listTemplates, renderTemplate, withTenant, PURPOSES } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { PURPOSE_LABEL } from "../clienti/messages";
import { approveTemplateAction, saveTemplateAction } from "./actions";

const MSG: Record<string, { ok: boolean; text: string }> = {
  saved: { ok: true, text: "Modello salvato come bozza: va approvato da un titolare o amministratore prima dell'uso." },
  approved: { ok: true, text: "Modello approvato: ora si può usare con i clienti che hanno dato il consenso." },
  rejected: { ok: true, text: "Modello respinto." }, internal_draft: { ok: true, text: "Modello riportato in bozza." },
  invalid: { ok: false, text: "Dati non validi (nome 2-100 caratteri, testo 5-1000)." },
  forbidden: { ok: false, text: "Operazione non consentita al tuo ruolo." },
};
const STATUS: Record<string, string> = { internal_draft: "Bozza", compliance_review: "In revisione", approved: "Approvato", rejected: "Respinto" };

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const r = (await searchParams).r;
  const templates = await withDb((db) => withTenant(db, id, (d) => listTemplates(d), { readOnly: true }));
  const approver = id.role === "owner" || id.role === "admin";
  const writer = approver || id.role === "advisor";
  const msg = r ? MSG[r] : undefined;
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">MODELLI DI MESSAGGIO</p>
        <h1>Messaggi WhatsApp</h1>
        <p>Testi pronti da usare con i clienti che hanno dato il consenso. Segnaposto: <code>{"{nome}"}</code> e <code>{"{consulente}"}</code>. Un modello si usa solo dopo l&apos;approvazione del titolare; se lo modifichi torna in bozza.</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      {templates.length === 0 ? <p className="muted">Nessun modello.</p> : templates.map((t) => (
        <section key={t.id} className="card">
          <h2>{t.name} <span className="badge">{PURPOSE_LABEL[t.purpose]} · {STATUS[t.status]}</span></h2>
          <p className="muted small">Anteprima: {renderTemplate(t.body, { nome: "Mario", consulente: "Antonio" })}</p>
          {writer ? (
            <details><summary>Modifica</summary>
              <form action={saveTemplateAction} className="form narrow">
                <input type="hidden" name="id" value={t.id} />
                <label htmlFor={`n${t.id}`}>Nome</label><input id={`n${t.id}`} name="name" defaultValue={t.name} required maxLength={100} />
                <label htmlFor={`p${t.id}`}>Scopo</label>
                <select id={`p${t.id}`} name="purpose" defaultValue={t.purpose}>{PURPOSES.map((p) => <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>)}</select>
                <label htmlFor={`b${t.id}`}>Testo</label><textarea id={`b${t.id}`} name="body" defaultValue={t.body} rows={4} maxLength={1000} required />
                <button className="ghost" type="submit">Salva (torna in bozza se era approvato)</button>
              </form>
            </details>) : null}
          {approver ? (
            <form action={approveTemplateAction} className="row"><input type="hidden" name="id" value={t.id} />
              {t.status !== "approved" ? <button className="primary" name="status" value="approved" type="submit">Approva</button> : <button className="ghost" name="status" value="internal_draft" type="submit">Ritira approvazione</button>}
              {t.status !== "rejected" ? <button className="ghost" name="status" value="rejected" type="submit">Respingi</button> : null}
            </form>) : null}
        </section>))}
      {writer ? (
        <section className="card"><h2>Nuovo modello</h2>
          <form action={saveTemplateAction} className="form narrow">
            <label htmlFor="name">Nome</label><input id="name" name="name" required minLength={2} maxLength={100} />
            <label htmlFor="purpose">Scopo</label>
            <select id="purpose" name="purpose" defaultValue="service">{PURPOSES.map((p) => <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>)}</select>
            <label htmlFor="body">Testo</label><textarea id="body" name="body" rows={4} minLength={5} maxLength={1000} required placeholder="Buongiorno {nome}, …" />
            <button className="primary" type="submit">Salva bozza</button>
          </form>
          <p className="fine">I messaggi promozionali si possono preparare solo per chi ha dato il consenso promozionale.</p>
        </section>) : null}
    </main>
  );
}
