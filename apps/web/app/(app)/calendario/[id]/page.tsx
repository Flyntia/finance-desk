import Link from "next/link";
import { getAppointment, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { appointmentStatusAction, dossierPdfAction } from "../actions";

const MSG: Record<string, string> = { created: "Appuntamento salvato.", done: "Segnato come svolto.", cancelled: "Appuntamento annullato.", scheduled: "Appuntamento riattivato." };
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", ...o }).format(new Date(iso));

export default async function AppointmentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const ap = parseUuid((await params).id);
  const r = (await searchParams).r;
  const a = ap ? await withDb((db) => withTenant(db, id, (d) => getAppointment(d, ap), { readOnly: true })) : null;
  if (!a) return <main><p><Link href="/calendario">← Calendario</Link></p><p className="error">Appuntamento non trovato.</p></main>;
  return (
    <main>
      <p><Link href="/calendario">← Calendario</Link></p>
      <section className="hero compact">
        <p className="eyebrow">APPUNTAMENTO · {a.status === "done" ? "SVOLTO" : a.status === "cancelled" ? "ANNULLATO" : "IN PROGRAMMA"}</p>
        <h1>{a.title}</h1>
        <p>{fmt(a.startsAt, { dateStyle: "full", timeStyle: "short" })} – {fmt(a.endsAt, { timeStyle: "short" })}{a.location ? ` · ${a.location}` : ""} · {a.owner}</p>
      </section>
      {r === "forbidden" ? <p className="error">Operazione non consentita.</p> : r && MSG[r] ? <p className="okMsg" role="status">{MSG[r]}</p> : null}
      {a.notes ? <section className="card"><h2>Note</h2><p>{a.notes}</p></section> : null}
      <section className="card row">
        {a.clientId ? <Link className="ghost" href={`/clienti/${a.clientId}`}>Scheda cliente</Link> : null}
        {a.clientId && a.canWrite ? <form action={dossierPdfAction}><input type="hidden" name="id" value={a.id} /><button className="primary" type="submit">Dossier per prepararti (PDF interno)</button></form> : null}
        {a.canWrite ? (
          <form action={appointmentStatusAction} className="row"><input type="hidden" name="id" value={a.id} />
            {a.status !== "done" ? <button className="ghost" name="status" value="done" type="submit">Segna come svolto</button> : null}
            {a.status !== "cancelled" ? <button className="ghost" name="status" value="cancelled" type="submit">Annulla</button> : <button className="ghost" name="status" value="scheduled" type="submit">Riattiva</button>}
          </form>) : null}
      </section>
    </main>
  );
}
