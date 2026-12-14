import Link from "next/link";
import { getClient, listPortfolios, listReports, listSessions, listTemplates, parseUuid, pendingMessage, withTenant, INTERACTION_CHANNELS, TASK_TYPES } from "@finance-desk/db";
import { newSessionAction } from "../../consulenze/actions";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import {
  addTaskAction, consentAction, interactionAction, messageOutcomeAction, prepareWhatsAppAction, taskStatusAction, updateContactsAction,
} from "../actions";
import { CHANNEL_LABEL, MESSAGES, MSG_STATUS, PURPOSE_LABEL, STATUS_LABEL, TASK_LABEL, fmtDate, fmtDateTime } from "../messages";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string; wa?: string }> }) {
  const id = await requireIdentity();
  const clientId = parseUuid((await params).id);
  const q = await searchParams;
  if (!clientId) return <main><p className="error">Cliente non trovato.</p></main>;
  const data = await withDb((db) => withTenant(db, id, async (d) => {
    const c = await getClient(d, clientId);
    if (!c) return null;
    const me = (await d.query<{ n: string }>("SELECT display_name AS n FROM users WHERE id = app_current_user_id()")).rows[0]?.n ?? "";
    const wa = parseUuid(q.wa);
    return {
      c, templates: (await listTemplates(d)).filter((t) => t.status === "approved" && t.channel === "whatsapp"),
      pending: wa ? await pendingMessage(d, wa, me) : null,
      sessions: await listSessions(d, clientId), reports: await listReports(d, { clientId }), portfolios: await listPortfolios(d, clientId),
    };
  }, { readOnly: true }));
  if (!data) return <main><p><Link href="/clienti">← Clienti</Link></p><p className="error">Cliente non trovato o non affidato a te.</p></main>;
  const { c, templates, pending, sessions, reports, portfolios } = data;
  const msg = q.r ? MESSAGES[q.r] : undefined;
  const w = c.canWrite;
  const consent = c.preferences.consent;
  const b = c.preferences.birthday;
  const hidden = <input type="hidden" name="client" value={c.id} />;
  const today = new Date().toISOString().slice(0, 10);
  const open = c.messages.filter((m) => m.mine && m.status === "opened_in_app");

  return (
    <main>
      <p><Link href="/clienti">← Clienti</Link></p>
      <section className="hero compact">
        <p className="eyebrow">SCHEDA CLIENTE{c.reference ? ` · ${c.reference}` : ""}</p>
        <h1>{c.displayName}</h1>
        <p>{c.phone ?? "nessun telefono"} · {c.email ?? "nessuna email"}{b ? ` · compleanno ${b.day}/${b.month}` : ""}{w ? "" : " · sola lettura"}</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}

      <section className="card" id="whatsapp" aria-labelledby="wa-title">
        <h2 id="wa-title">WhatsApp</h2>
        <p className="muted small">
          {consent.optOutAt ? `Consenso revocato il ${fmtDate(consent.optOutAt)}.`
            : consent.service ? `Consenso ai messaggi di servizio${consent.marketing ? " e promozionali" : ""} dal ${fmtDate(consent.recordedAt)} · fonte: ${consent.source}.`
            : "Nessun consenso registrato."}
        </p>
        {pending ? (
          <div className="waBox">
            <p><b>Controlla il messaggio:</b></p>
            <blockquote>{pending.text}</blockquote>
            <p><a className="primary" href={pending.url} target="_blank" rel="noopener noreferrer">Apri in WhatsApp</a></p>
            <p className="muted small">Finance Desk non invia nulla: WhatsApp si apre con il testo già scritto, lo invii tu. Poi registra com&apos;è andata:</p>
            <form action={messageOutcomeAction} className="row">{hidden}<input type="hidden" name="event" value={pending.eventId} />
              <button className="ghost" name="status" value="sent" type="submit">L&apos;ho inviato</button>
              <button className="ghost" name="status" value="cancelled" type="submit">Non l&apos;ho inviato</button>
            </form>
          </div>
        ) : w && consent.service && c.phone ? (
          templates.length ? (
            <form action={prepareWhatsAppAction} className="row">{hidden}
              <label className="sr" htmlFor="template">Modello</label>
              <select id="template" name="template" required defaultValue="">
                <option value="" disabled>Scegli un modello approvato…</option>
                {templates.filter((t) => t.purpose !== "marketing" || consent.marketing).map((t) => <option key={t.id} value={t.id}>{t.name} ({PURPOSE_LABEL[t.purpose]})</option>)}
              </select>
              <button className="primary" type="submit">Prepara messaggio</button>
            </form>
          ) : <p className="muted">Nessun modello approvato. {id.role === "owner" || id.role === "admin" ? <Link href="/modelli">Approva un modello</Link> : "Chiedi al titolare di approvarne uno."}</p>
        ) : !c.phone ? <p className="muted">Aggiungi un numero di telefono per usare WhatsApp.</p> : null}
        {open.length && !pending ? <p className="muted small">Hai {open.length} messaggi aperti senza esito: <Link href={`/clienti/${c.id}?wa=${open[0]!.id}#whatsapp`}>registra l&apos;esito</Link>.</p> : null}
        {w ? (
          <details>
            <summary>Registra consenso o revoca</summary>
            <form action={consentAction} className="form narrow">{hidden}
              <label htmlFor="recordedAt">Data in cui il cliente ha dato il consenso</label><input id="recordedAt" name="recordedAt" type="date" max={today} required />
              <label htmlFor="source">Come è stato raccolto</label><input id="source" name="source" required minLength={3} maxLength={300} placeholder="es. modulo privacy firmato in studio" />
              <label className="check"><input type="checkbox" name="marketing" /> anche messaggi promozionali</label>
              <button className="ghost" name="action" value="optin" type="submit">Registra consenso</button>
            </form>
            {consent.service ? <form action={consentAction}>{hidden}<button className="danger" name="action" value="optout" type="submit">Il cliente ha revocato il consenso</button></form> : null}
          </details>
        ) : null}
      </section>

      <section className="card" aria-labelledby="pf-title">
        <h2 id="pf-title">Portafogli e previdenza</h2>
        {portfolios.length === 0 ? <p className="muted">Nessun portafoglio importato.</p> : (
          <ul className="list">{portfolios.map((p) => (
            <li key={p.id}><span><Link href={`/portafogli/${p.id}`}><b>{p.name}</b></Link> · al {fmtDate(p.asOf)} · {p.positions} posizioni · {p.total.toLocaleString("it-IT", { style: "currency", currency: "EUR" })}</span></li>))}
          </ul>)}
        <p className="row">
          {w ? <Link className="ghost button" href={`/clienti/${c.id}/portafogli/importa`}>Importa portafoglio (CSV)</Link> : null}
          <Link className="ghost button" href={`/clienti/${c.id}/previdenza`}>Calcolo previdenziale</Link>
        </p>
      </section>

      <section className="card" aria-labelledby="adv-title">
        <h2 id="adv-title">Consulenze e documenti</h2>
        {sessions.length === 0 ? <p className="muted">Nessuna consulenza.</p> : (
          <ul className="list">{sessions.map((x) => (
            <li key={x.id}><span><Link href={`/consulenze/${x.id}`}><b>{x.title}</b></Link> · {x.status === "draft" ? "bozza" : `finalizzata il ${fmtDate(x.finalizedAt)}`} <small className="muted">({x.advisorName})</small></span></li>))}
          </ul>)}
        {w ? (
          <form action={newSessionAction} className="row">{hidden}
            <input name="title" required minLength={2} maxLength={200} placeholder="es. Revisione obiettivi 2027" aria-label="Titolo della consulenza" />
            <button className="ghost" type="submit">Nuova consulenza</button>
          </form>) : null}
        {reports.length ? (<><h3>PDF archiviati</h3><ul className="list">{reports.map((r) => (
          <li key={r.id}><span><a href={`/report/${r.id}`}>{r.title}</a> · {r.audience === "client" ? "per il cliente" : "interno"} · {fmtDateTime(r.createdAt)} <small className="muted">({r.createdBy})</small></span></li>))}</ul></>) : null}
      </section>

      <section className="card" aria-labelledby="tasks-title">
        <h2 id="tasks-title">Attività</h2>
        {c.tasks.length === 0 ? <p className="muted">Nessuna attività.</p> : (
          <ul className="list">{c.tasks.map((t) => (
            <li key={t.id} className={t.status === "completed" || t.status === "dismissed" ? "done" : ""}>
              <span><b>{t.title}</b> · {TASK_LABEL[t.type] ?? t.type} · scadenza {fmtDate(t.dueAt)} · {t.assignedName ?? "non assegnata"} · {STATUS_LABEL[t.status]}</span>
              {w && (t.status === "open" || t.status === "in_progress") ? (
                <form action={taskStatusAction} className="row">{hidden}<input type="hidden" name="task" value={t.id} />
                  <button className="ghost" name="status" value="completed" type="submit">Fatta</button>
                  <button className="ghost" name="status" value="dismissed" type="submit">Annulla</button>
                </form>) : null}
            </li>))}
          </ul>)}
        {w ? (
          <form action={addTaskAction} className="row wrap">{hidden}
            <input name="title" required minLength={2} maxLength={200} placeholder="Nuova attività" aria-label="Titolo attività" />
            <select name="type" aria-label="Tipo" defaultValue="call">{TASK_TYPES.map((t) => <option key={t} value={t}>{TASK_LABEL[t]}</option>)}</select>
            <input name="due" type="date" aria-label="Scadenza" />
            <select name="priority" aria-label="Priorità" defaultValue="normal"><option value="low">Bassa</option><option value="normal">Normale</option><option value="high">Alta</option></select>
            <button className="ghost" type="submit">Aggiungi</button>
          </form>) : null}
      </section>

      <section className="card" aria-labelledby="int-title">
        <h2 id="int-title">Storico contatti</h2>
        {w ? (
          <form action={interactionAction} className="row wrap">{hidden}
            <select name="channel" aria-label="Canale" defaultValue="phone">{INTERACTION_CHANNELS.map((x) => <option key={x} value={x}>{CHANNEL_LABEL[x]}</option>)}</select>
            <input name="type" required minLength={2} maxLength={60} placeholder="es. revisione annuale" aria-label="Tipo di contatto" />
            <input name="summary" maxLength={2000} placeholder="Nota (facoltativa)" aria-label="Nota" />
            <button className="ghost" type="submit">Registra</button>
          </form>) : null}
        {c.interactions.length === 0 ? <p className="muted">Nessun contatto registrato.</p> : (
          <ul className="list">{c.interactions.map((i) => (
            <li key={i.id}><span><b>{fmtDateTime(i.occurredAt)}</b> · {CHANNEL_LABEL[i.channel]} · {i.type}{i.summary ? ` — ${i.summary}` : ""} <small className="muted">({i.actorName ?? "—"})</small></span></li>))}
          </ul>)}
        {c.messages.length ? (
          <><h3>Messaggi preparati</h3><ul className="list">{c.messages.map((m) => (
            <li key={m.id}><span>{fmtDateTime(m.createdAt)} · {PURPOSE_LABEL[m.purpose] ?? m.purpose} · {MSG_STATUS[m.status]} <small className="muted">({m.actorName ?? "—"})</small></span></li>))}</ul></>
        ) : null}
      </section>

      {w ? (
        <section className="card" aria-labelledby="edit-title">
          <h2 id="edit-title">Dati e preferenze</h2>
          <form action={updateContactsAction} className="form narrow">{hidden}
            <label htmlFor="displayName">Nome e cognome</label><input id="displayName" name="displayName" defaultValue={c.displayName} required minLength={2} maxLength={200} />
            <label htmlFor="firstName">Nome nei messaggi</label><input id="firstName" name="firstName" defaultValue={c.firstName ?? ""} maxLength={80} />
            <label htmlFor="phone">Telefono</label><input id="phone" name="phone" defaultValue={c.phone ?? ""} maxLength={30} />
            <label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={c.email ?? ""} maxLength={254} />
            <label htmlFor="channel">Canale preferito</label>
            <select id="channel" name="channel" defaultValue={c.preferences.channel ?? ""}><option value="">—</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="phone">Telefono</option><option value="none">Nessun contatto</option></select>
            <label htmlFor="birthday">Compleanno (gg/mm, l&apos;anno solo se serve)</label>
            <input id="birthday" name="birthday" defaultValue={b ? `${b.day}/${b.month}${b.year ? "/" + b.year : ""}` : ""} maxLength={10} placeholder="es. 14/03" />
            <label className="check"><input type="checkbox" name="reminders" defaultChecked={c.preferences.birthdayReminders} /> ricordami il compleanno</label>
            <label htmlFor="notes">Note interne</label><textarea id="notes" name="notes" defaultValue={c.notes ?? ""} maxLength={2000} rows={3} />
            <button className="primary" type="submit">Salva</button>
          </form>
        </section>) : null}
      <p className="fine">Ogni modifica a consensi e dati è registrata. Finance Desk non contatta mai i clienti da solo.</p>
    </main>
  );
}
