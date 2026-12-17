import { chatColleagues, chatMessages, chatThreads, markChatRead, shareableReports, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { EnableNotifications } from "@/components/ChatNotifier";
import { openDirectAction, openStudioAction, sendAction } from "./actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = { size: "Il file supera i 10 MB.", type: "Si possono inviare solo PDF, PNG e JPEG." };
const time = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("it-IT", today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const kb = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ t?: string; e?: string }> }) {
  const id = await requireIdentity();
  const { t, e } = await searchParams;
  const sel = t && /^[0-9a-f-]{36}$/.test(t) ? t : null;
  const data = await withDb((db) => withTenant(db, id, async (d) => {
    const conv = sel ? await chatMessages(d, sel) : null;
    if (conv) await markChatRead(d, sel!);
    return { threads: await chatThreads(d), colleagues: await chatColleagues(d), conv, reports: conv ? await shareableReports(d) : [] };
  }));
  const canWrite = id.role !== "viewer";
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">CHAT DELLO STUDIO</p>
        <h1>Messaggi tra consulenti</h1>
        <p>Scrivi a un collega o a tutto lo studio, invia documenti e report. I messaggi li vedono solo i partecipanti della conversazione.</p>
      </section>
      <div className="chatLayout">
        <aside className="chatList" aria-label="Conversazioni">
          <form action={openStudioAction}><button className="ghost wide" type="submit">Tutto lo studio</button></form>
          {data.colleagues.length ? (
            <form action={openDirectAction} className="row">
              <label htmlFor="with" className="sr-only">Collega</label>
              <select id="with" name="with" required defaultValue="">
                <option value="" disabled>Scrivi a un collega…</option>
                {data.colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button className="primary" type="submit">Apri</button>
            </form>
          ) : <p className="fine">Quando inviterai dei colleghi li troverai qui.</p>}
          <ul>
            {data.threads.map((x) => (
              <li key={x.id} className={x.id === sel ? "on" : ""}>
                <a href={`/chat?t=${x.id}`}>
                  <b>{x.title}</b>{x.unread ? <span className="badgeCount">{x.unread}</span> : null}
                  <small>{x.lastText ?? "Nessun messaggio"}{x.lastAt ? ` · ${time(x.lastAt)}` : ""}</small>
                </a>
              </li>
            ))}
          </ul>
          <EnableNotifications />
        </aside>
        <section className="chatPane" aria-label="Conversazione">
          {!data.conv ? <p className="muted">Scegli una conversazione o aprine una nuova.</p> : (
            <>
              <h2>{data.conv.title}</h2>
              <ol className="chatMsgs">
                {data.conv.messages.length === 0 ? <li className="muted">Nessun messaggio: scrivi il primo.</li> : null}
                {data.conv.messages.map((m) => (
                  <li key={m.id} className={m.mine ? "mine" : ""}>
                    <small>{m.mine ? "Tu" : m.sender} · {time(m.createdAt)}</small>
                    {m.body ? <p>{m.body}</p> : null}
                    {m.file ? <a className="official" href={`/chat/file/${m.id}`} target="_blank" rel="noreferrer">📎 {m.file.name} ({kb(m.file.size)})</a> : null}
                  </li>
                ))}
              </ol>
              {e && ERR[e] ? <p className="error" role="alert">{ERR[e]}</p> : null}
              {canWrite ? (
                <form action={sendAction} className="form chatForm">
                  <input type="hidden" name="thread" value={sel!} />
                  <label htmlFor="body" className="sr-only">Messaggio</label>
                  <textarea id="body" name="body" rows={3} maxLength={4000} placeholder="Scrivi un messaggio…" />
                  <div className="row">
                    <label htmlFor="file">Allega un file (PDF, PNG, JPEG, max 10 MB)</label>
                    <input id="file" name="file" type="file" accept="application/pdf,image/png,image/jpeg" />
                  </div>
                  {data.reports.length ? (
                    <div className="row">
                      <label htmlFor="report">oppure condividi un tuo report</label>
                      <select id="report" name="report" defaultValue="">
                        <option value="">—</option>
                        {data.reports.map((r) => <option key={r.id} value={r.id}>{r.title} · {new Date(r.createdAt).toLocaleDateString("it-IT")}</option>)}
                      </select>
                    </div>
                  ) : null}
                  <button className="primary" type="submit">Invia</button>
                  <p className="fine">Non inserire dati dei clienti oltre a quanto serve: la chat è interna allo studio.</p>
                </form>
              ) : <p className="fine">Il tuo profilo è in sola lettura: puoi leggere ma non scrivere.</p>}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
