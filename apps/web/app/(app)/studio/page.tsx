import { orgLogo, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { logoAction } from "./actions";

const MSG: Record<string, { ok: boolean; text: string }> = {
  saved: { ok: true, text: "Logo salvato: comparirà nei nuovi PDF (quelli già archiviati non cambiano)." },
  removed: { ok: true, text: "Logo rimosso dai nuovi PDF." },
  invalid: { ok: false, text: "File non valido: PNG o JPEG veri, al massimo 300 KB, tra 16 e 4000 pixel per lato." },
  forbidden: { ok: false, text: "Solo il titolare o un amministratore può cambiare il logo." },
};

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const r = (await searchParams).r;
  const admin = id.role === "owner" || id.role === "admin";
  const logo = await withDb((db) => withTenant(db, id, (d) => orgLogo(d), { readOnly: true }));
  const msg = r ? MSG[r] : undefined;
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">STUDIO</p>
        <h1>Impostazioni dello studio</h1>
        <p>Il logo compare in alto nella prima pagina dei PDF generati da qui in avanti. Ogni modifica viene registrata.</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      <section className="card">
        <h2>Logo per i PDF</h2>
        {logo ? <p><img src="/studio/logo" alt="Logo attuale dello studio" style={{ maxWidth: 220, maxHeight: 66, border: "1px solid #e3e8f1", padding: 6, borderRadius: 8 }} /></p> : <p className="muted">Nessun logo: i PDF riportano solo il nome dello studio.</p>}
        {admin ? (<>
          <form action={logoAction} className="form narrow">
            <label htmlFor="logo">PNG o JPEG, massimo 300 KB (consigliato: sfondo bianco o trasparente, almeno 400 pixel di larghezza)</label>
            <input id="logo" name="logo" type="file" accept="image/png,image/jpeg" required />
            <button className="primary" type="submit">Carica logo</button>
          </form>
          {logo ? <form action={logoAction}><input type="hidden" name="remove" value="1" /><button className="ghost" type="submit">Rimuovi logo</button></form> : null}
        </>) : <p className="muted small">Solo il titolare o un amministratore può cambiarlo.</p>}
      </section>
    </main>
  );
}
