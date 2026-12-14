import Link from "next/link";
import { calendarRange, orgMembers, writableClients, romeDate, teamWorkload, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { newAppointmentAction } from "./actions";

const KIND: Record<string, string> = { appointment: "Appuntamento", task: "Attività", birthday: "Compleanno", maturity: "Scadenza" };
const STATUS: Record<string, string> = { scheduled: "", done: " · svolto", cancelled: " · annullato" };

function monday(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const addDays = (date: string, n: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const label = (date: string) => new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ d?: string; tutti?: string; r?: string }> }) {
  const id = await requireIdentity();
  const sp = await searchParams;
  const today = romeDate(new Date());
  const start = monday(/^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : today);
  const end = addDays(start, 13);
  const admin = id.role === "owner" || id.role === "admin";
  const mineOnly = sp.tutti !== "1";
  const writer = id.role !== "viewer";
  const { items, members, clients, workload } = await withDb((db) => withTenant(db, id, async (d) => ({
    items: await calendarRange(d, start, end, { mineOnly }), members: admin ? await orgMembers(d) : [],
    clients: writer ? await writableClients(d) : [], workload: admin ? await teamWorkload(d) : [],
  }), { readOnly: true }));
  const days = Array.from({ length: 14 }, (_, i) => addDays(start, i));
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">CALENDARIO</p>
        <h1>Due settimane dal {label(start)}</h1>
        <p>Appuntamenti, attività in scadenza, compleanni e scadenze dei titoli in portafoglio. Orari di Roma. Nessun promemoria viene inviato ai clienti.</p>
      </section>
      {sp.r === "invalid" ? <p className="error">Dati non validi (titolo, data e orari; la fine dopo l&apos;inizio).</p> : sp.r === "forbidden" ? <p className="error">Operazione non consentita.</p> : null}
      <nav className="row" aria-label="Periodo">
        <Link href={`/calendario?d=${addDays(start, -14)}${mineOnly ? "" : "&tutti=1"}`}>← Precedenti</Link>
        <Link href={`/calendario${mineOnly ? "" : "?tutti=1"}`}>Oggi</Link>
        <Link href={`/calendario?d=${addDays(start, 14)}${mineOnly ? "" : "&tutti=1"}`}>Successive →</Link>
        <Link href={`/calendario?d=${start}${mineOnly ? "&tutti=1" : ""}`}>{mineOnly ? "Mostra tutto ciò che posso vedere" : "Solo i miei"}</Link>
      </nav>
      <section className="card">
        {days.map((day) => {
          const list = items.filter((x) => x.date === day);
          return (
            <div key={day} className={day === today ? "day today" : "day"}>
              <h3>{label(day)}{day === today ? " · oggi" : ""}</h3>
              {list.length === 0 ? <p className="muted small">—</p> : (
                <ul className="list">{list.map((x) => (
                  <li key={x.kind + x.id}>
                    <span className="badge">{KIND[x.kind]}</span>{" "}
                    {x.time ? <b>{x.time} </b> : null}
                    {x.kind === "appointment" ? <Link href={`/calendario/${x.id}`}>{x.title}</Link> : x.title}
                    {x.clientId && x.kind !== "birthday" ? <> · <Link href={`/clienti/${x.clientId}`}>{x.clientName}</Link></> : x.kind === "birthday" ? <> · <Link href={`/clienti/${x.clientId}`}>scheda</Link></> : null}
                    {!x.mine && x.owner ? <span className="muted small"> · {x.owner}</span> : null}
                    {x.status && STATUS[x.status] ? <span className="muted small">{STATUS[x.status]}</span> : null}
                  </li>))}</ul>)}
            </div>);
        })}
      </section>
      {writer ? (
        <section className="card"><h2>Nuovo appuntamento</h2>
          <form action={newAppointmentAction} className="form">
            <div className="grid3">
              <label>Titolo<input name="title" required minLength={2} maxLength={200} /></label>
              <label>Data<input name="date" type="date" required defaultValue={today} /></label>
              <label>Dalle<input name="start" type="time" required defaultValue="10:00" /></label>
              <label>Alle<input name="end" type="time" required defaultValue="11:00" /></label>
              <label>Cliente (facoltativo)<select name="client" defaultValue=""><option value="">— nessuno —</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.displayName}</option>)}</select></label>
              {admin ? <label>Per<select name="owner" defaultValue={id.userId}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label> : null}
              <label>Luogo<input name="location" maxLength={200} /></label>
            </div>
            <label>Note interne<textarea name="notes" rows={2} maxLength={2000} /></label>
            <button className="primary" type="submit">Salva appuntamento</button>
          </form>
        </section>) : null}
      {admin && workload.length ? (
        <section className="card"><h2>Carico del team</h2>
          <table className="table"><thead><tr><th>Persona</th><th>Ruolo</th><th>Attività aperte</th><th>In ritardo</th><th>Appuntamenti 7 giorni</th></tr></thead>
            <tbody>{workload.map((w) => <tr key={w.userId}><td>{w.name}</td><td>{w.role}</td><td>{w.openTasks}</td><td>{w.overdue ? <b className="error inline">{w.overdue}</b> : 0}</td><td>{w.appointments7d}</td></tr>)}</tbody></table>
        </section>) : null}
    </main>
  );
}
