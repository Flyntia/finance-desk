import { listAssignments, listTeam, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { assignClient, removeMember, revokeSessions, setRole, unassignClient } from "./actions";

const ROLE_LABEL: Record<string, string> = { owner: "Titolare", admin: "Amministratore", advisor: "Consulente", analyst: "Analista", viewer: "Sola lettura" };
const LEVEL_LABEL: Record<string, string> = { primary: "Referente", collaborator: "Collaboratore", read_only: "Sola lettura" };
const RESULT: Record<string, { ok: boolean; text: string }> = {
  role_changed: { ok: true, text: "Ruolo aggiornato." },
  sessions_revoked: { ok: true, text: "Utente disconnesso da tutti i dispositivi." },
  member_removed: { ok: true, text: "Persona rimossa dallo studio: ruolo, assegnazioni e sessioni eliminati." },
  assigned: { ok: true, text: "Cliente assegnato." },
  unassigned: { ok: true, text: "Assegnazione rimossa." },
  last_owner: { ok: false, text: "Lo studio deve avere almeno un titolare." },
  owner_only: { ok: false, text: "Solo un titolare può modificare o nominare un titolare." },
  forbidden: { ok: false, text: "Operazione non consentita." },
  invalid: { ok: false, text: "Dati non validi. Per rimuovere una persona scrivi RIMUOVI nel campo di conferma." },
};

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  if (id.role !== "owner" && id.role !== "admin") {
    return (
      <main>
        <h1>Team</h1>
        <p className="muted">Questa pagina è riservata a titolari e amministratori dello studio.</p>
      </main>
    );
  }
  const { r } = await searchParams;
  const result = r ? RESULT[r] : undefined;
  const { team, clients } = await withDb((db) =>
    withTenant(db, id, async (d) => ({ team: await listTeam(d), clients: await listAssignments(d) }), { readOnly: true }),
  );
  const canTouch = (role: string) => id.role === "owner" || role !== "owner";
  const roleOptions = id.role === "owner" ? Object.keys(ROLE_LABEL) : Object.keys(ROLE_LABEL).filter((x) => x !== "owner");

  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">GESTIONE STUDIO</p>
        <h1>Team e accessi</h1>
        <p>Ruoli, clienti assegnati e dispositivi collegati. Ogni modifica viene registrata nel registro attività.</p>
      </section>
      {result ? <p className={result.ok ? "okMsg" : "error"} role="status">{result.text}</p> : null}

      <section aria-labelledby="members-title">
        <div className="sectionHead"><h2 id="members-title">Persone</h2><span>{team.length} MEMBRI</span></div>
        <div className="tableWrap">
          <table className="table">
            <thead><tr><th>Nome</th><th>Ruolo</th><th>Clienti</th><th>Dispositivi attivi</th><th>Azioni</th></tr></thead>
            <tbody>
              {team.map((m) => {
                const self = m.userId === id.userId;
                const editable = canTouch(m.role);
                return (
                  <tr key={m.userId}>
                    <td><b>{m.name}</b>{self ? " (tu)" : ""}<br /><small className="muted">{m.email}{m.active ? "" : " · account disattivato"}</small></td>
                    <td>
                      {editable ? (
                        <form action={setRole} className="inline">
                          <input type="hidden" name="user" value={m.userId} />
                          <label className="sr" htmlFor={`role-${m.userId}`}>Ruolo di {m.name}</label>
                          <select id={`role-${m.userId}`} name="role" defaultValue={m.role}>
                            {roleOptions.map((x) => <option key={x} value={x}>{ROLE_LABEL[x]}</option>)}
                          </select>
                          <button className="ghost" type="submit">Salva</button>
                        </form>
                      ) : ROLE_LABEL[m.role]}
                    </td>
                    <td>{m.assignedClients}</td>
                    <td>{m.activeSessions}</td>
                    <td>
                      {editable && !self ? (
                        <div className="actions">
                          <form action={revokeSessions}>
                            <input type="hidden" name="user" value={m.userId} />
                            <button className="ghost" type="submit" disabled={m.activeSessions === 0}>Disconnetti ovunque</button>
                          </form>
                          <details>
                            <summary>Rimuovi dallo studio</summary>
                            <form action={removeMember} className="inline">
                              <input type="hidden" name="user" value={m.userId} />
                              <label htmlFor={`confirm-${m.userId}`}>Scrivi RIMUOVI per confermare</label>
                              <input id={`confirm-${m.userId}`} name="confirm" autoComplete="off" required />
                              <button className="danger" type="submit">Rimuovi</button>
                            </form>
                          </details>
                        </div>
                      ) : <small className="muted">—</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="assign-title">
        <div className="sectionHead"><h2 id="assign-title">Clienti assegnati</h2><span>CHI VEDE COSA</span></div>
        <p className="muted">Titolari e amministratori vedono tutti i clienti. Gli altri ruoli vedono solo i clienti assegnati qui.</p>
        <ul className="grid">
          {clients.map((c) => (
            <li className="tile" key={c.clientId}>
              <h3>{c.clientName}</h3>
              {c.assignees.length === 0 ? <p className="muted">Nessuno assegnato.</p> : (
                <ul className="plain">
                  {c.assignees.map((a) => (
                    <li key={a.userId}>
                      {a.name} · {LEVEL_LABEL[a.level]}
                      <form action={unassignClient} className="inline">
                        <input type="hidden" name="client" value={c.clientId} />
                        <input type="hidden" name="user" value={a.userId} />
                        <button className="link" type="submit" aria-label={`Togli ${a.name} da ${c.clientName}`}>togli</button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <form action={assignClient} className="inline wrap">
                <input type="hidden" name="client" value={c.clientId} />
                <label className="sr" htmlFor={`u-${c.clientId}`}>Persona</label>
                <select id={`u-${c.clientId}`} name="user" required defaultValue="">
                  <option value="" disabled>Assegna a…</option>
                  {team.filter((m) => m.active && !c.assignees.some((a) => a.userId === m.userId)).map((m) => (
                    <option key={m.userId} value={m.userId}>{m.name}</option>
                  ))}
                </select>
                <label className="sr" htmlFor={`l-${c.clientId}`}>Livello</label>
                <select id={`l-${c.clientId}`} name="level" defaultValue="primary">
                  {Object.entries(LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <button className="ghost" type="submit">Assegna</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
