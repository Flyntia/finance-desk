import Link from "next/link";
import { listClients, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { createClientAction } from "./actions";
import { MESSAGES, fmtDate } from "./messages";

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; r?: string }> }) {
  const id = await requireIdentity();
  const q = await searchParams;
  const text = q.q && q.q.length <= 100 ? q.q : undefined;
  const clients = await withDb((db) => withTenant(db, id, (d) => listClients(d, text), { readOnly: true }));
  const msg = q.r ? MESSAGES[q.r] : undefined;
  const canCreate = ["owner", "admin", "advisor"].includes(id.role);
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">CLIENTI</p>
        <h1>{id.role === "advisor" ? "I tuoi clienti" : "Clienti dello studio"}</h1>
        <p>{id.role === "advisor" ? "Vedi solo i clienti affidati a te." : "Scheda, attività, contatti e consensi di ogni cliente."}</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      <form method="get" className="filters" aria-label="Cerca cliente">
        <label>Cerca<input name="q" defaultValue={text ?? ""} placeholder="nome, codice o telefono" maxLength={100} /></label>
        <button className="ghost" type="submit">Cerca</button>
        {text ? <Link href="/clienti">Azzera</Link> : null}
        {canCreate ? <Link href="/clienti/importa">Importa da CSV</Link> : null}
      </form>
      {clients.length === 0 ? <p className="muted">Nessun cliente{text ? " trovato" : ""}.</p> : (
        <div className="tableWrap"><table className="table">
          <thead><tr><th>Cliente</th><th>Telefono</th><th>Email</th><th>Attività aperte</th><th>Ultimo contatto</th></tr></thead>
          <tbody>{clients.map((c) => (
            <tr key={c.id}>
              <td><Link href={`/clienti/${c.id}`}><b>{c.displayName}</b></Link>{c.reference ? <><br /><small className="muted">{c.reference}</small></> : null}</td>
              <td>{c.phone ?? "—"}</td><td>{c.email ?? "—"}</td><td>{c.openTasks}</td><td>{fmtDate(c.lastInteraction)}</td>
            </tr>))}
          </tbody></table></div>
      )}
      {canCreate ? (
        <section className="card" aria-labelledby="new-client">
          <h2 id="new-client">Nuovo cliente</h2>
          <form action={createClientAction} className="form narrow">
            <label htmlFor="displayName">Nome e cognome</label><input id="displayName" name="displayName" required minLength={2} maxLength={200} />
            <label htmlFor="firstName">Nome con cui salutarlo nei messaggi</label><input id="firstName" name="firstName" maxLength={80} />
            <label htmlFor="phone">Telefono</label><input id="phone" name="phone" inputMode="tel" maxLength={30} placeholder="es. 333 1234567" />
            <label htmlFor="email">Email</label><input id="email" name="email" type="email" maxLength={254} />
            <label htmlFor="reference">Codice cliente (facoltativo)</label><input id="reference" name="reference" maxLength={50} />
            <button className="primary" type="submit">Crea cliente</button>
          </form>
          <p className="fine">Inserisci solo i dati necessari al rapporto. {id.role === "advisor" ? "Il cliente sarà affidato a te." : ""}</p>
        </section>
      ) : null}
    </main>
  );
}
