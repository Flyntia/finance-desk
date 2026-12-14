import type { SqlClient } from "./index.ts";

export const TZ = "Europe/Rome";

/** Converts a local Rome date and time ("2026-03-29", "10:30") to a UTC ISO string, handling daylight saving. */
export function romeToUtc(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  if (h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(guess).getUTCDate() !== d) return null;
  // offset of Rome at that instant (two passes cover the DST switch)
  const offset = (t: number) => {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t));
    const g = (k: string) => Number(p.find((x) => x.type === k)!.value);
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - t;
  };
  let t = guess - offset(guess);
  t = guess - offset(t);
  return new Date(t).toISOString();
}

/** Rome local date (YYYY-MM-DD) of an instant. */
export function romeDate(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export interface AppointmentInput {
  ownerUserId?: string | null; clientId: string | null; title: string; startsAt: string; endsAt: string; location: string | null; notes: string | null;
}

export async function createAppointment(d: SqlClient, x: AppointmentInput): Promise<string> {
  if (x.title.trim().length < 2 || x.title.length > 200) throw new RangeError("Titolo tra 2 e 200 caratteri.");
  if (!(Date.parse(x.endsAt) > Date.parse(x.startsAt))) throw new RangeError("La fine deve essere dopo l'inizio.");
  const r = await d.query<{ id: string }>(
    `INSERT INTO appointments (organization_id, owner_user_id, client_id, title, starts_at, ends_at, location, notes, created_by)
     VALUES (app_current_org_id(), coalesce($1, app_current_user_id()), $2, $3, $4, $5, $6, $7, app_current_user_id()) RETURNING id`,
    [x.ownerUserId ?? null, x.clientId, x.title.trim(), x.startsAt, x.endsAt, x.location?.slice(0, 200) || null, x.notes?.slice(0, 2000) || null]);
  return r.rows[0]!.id;
}

export const APPOINTMENT_STATUSES = ["scheduled", "done", "cancelled"] as const;

export async function setAppointmentStatus(d: SqlClient, id: string, status: (typeof APPOINTMENT_STATUSES)[number]): Promise<boolean> {
  return (await d.query<{ id: string }>("UPDATE appointments SET status = $2 WHERE id = $1 RETURNING id", [id, status])).rows.length === 1;
}

export interface CalendarItem {
  kind: "appointment" | "task" | "birthday" | "maturity";
  id: string; date: string; time: string | null; title: string; clientId: string | null; clientName: string | null;
  owner: string | null; status: string | null; mine: boolean;
}

/** Everything the caller may see between two Rome dates (inclusive, max 42 days). */
export async function calendarRange(d: SqlClient, from: string, to: string, opt: { mineOnly: boolean }): Promise<CalendarItem[]> {
  const start = romeToUtc(from, "00:00"), endDay = romeToUtc(to, "00:00");
  if (!start || !endDay || endDay < start) throw new RangeError("Intervallo non valido.");
  const days = Math.round((Date.parse(endDay) - Date.parse(start)) / 86400000) + 1;
  if (days > 42) throw new RangeError("Massimo 42 giorni.");
  const end = new Date(Date.parse(endDay) + 86400000 + 3600000).toISOString(); // generous; filtered by Rome date below
  const out: CalendarItem[] = [];
  const ap = await d.query<{ id: string; title: string; starts_at: string; status: string; client_id: string | null; client: string | null; owner: string; mine: boolean }>(
    `SELECT a.id, a.title, a.starts_at::text, a.status, a.client_id, c.display_name AS client, u.display_name AS owner, a.owner_user_id = app_current_user_id() AS mine
       FROM appointments a LEFT JOIN clients c ON c.id = a.client_id JOIN users u ON u.id = a.owner_user_id
      WHERE a.organization_id = app_current_org_id() AND a.starts_at >= $1 AND a.starts_at < $2 AND (NOT $3 OR a.owner_user_id = app_current_user_id())
      ORDER BY a.starts_at`, [start, end, opt.mineOnly]);
  for (const a of ap.rows) {
    const t = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(a.starts_at));
    out.push({ kind: "appointment", id: a.id, date: romeDate(a.starts_at), time: t, title: a.title, clientId: a.client_id, clientName: a.client, owner: a.owner, status: a.status, mine: a.mine });
  }
  const tk = await d.query<{ id: string; title: string; due_at: string; client_id: string | null; client: string | null; owner: string | null; mine: boolean; status: string }>(
    `SELECT t.id, t.title, t.due_at::text, t.client_id, c.display_name AS client, u.display_name AS owner, coalesce(t.assigned_to = app_current_user_id(), true) AS mine, t.status
       FROM client_tasks t LEFT JOIN clients c ON c.id = t.client_id LEFT JOIN users u ON u.id = t.assigned_to
      WHERE t.organization_id = app_current_org_id() AND t.due_at >= $1 AND t.due_at < $2 AND t.status IN ('open','in_progress')
        AND (NOT $3 OR t.assigned_to = app_current_user_id() OR t.assigned_to IS NULL)
      ORDER BY t.due_at`, [start, end, opt.mineOnly]);
  for (const t of tk.rows) out.push({ kind: "task", id: t.id, date: romeDate(t.due_at), time: null, title: t.title, clientId: t.client_id, clientName: t.client, owner: t.owner, status: t.status, mine: t.mine });
  const mat = await d.query<{ id: string; name: string; maturity: string; client_id: string; client: string }>(
    `SELECT h.id, h.name, h.maturity::text, p.client_id, c.display_name AS client
       FROM portfolio_holdings h JOIN portfolios p ON p.id = h.portfolio_id JOIN clients c ON c.id = p.client_id
      WHERE h.maturity BETWEEN $1::date AND $2::date
        AND p.id = (SELECT p2.id FROM portfolios p2 WHERE p2.client_id = p.client_id ORDER BY p2.as_of DESC, p2.created_at DESC LIMIT 1)`, [from, to]);
  for (const m of mat.rows) out.push({ kind: "maturity", id: m.id, date: m.maturity, time: null, title: `Scadenza: ${m.name}`, clientId: m.client_id, clientName: m.client, owner: null, status: null, mine: true });
  for (let i = 0; i < days; i++) {
    const day = romeDate(new Date(Date.parse(start) + i * 86400000 + 12 * 3600000));
    if (day > to) break;
    const b = await d.query<{ client_id: string; display_name: string }>("SELECT client_id, display_name FROM app_birthdays_on($1::date)", [day]);
    for (const x of b.rows) out.push({ kind: "birthday", id: `${x.client_id}:${day}`, date: day, time: null, title: `Compleanno di ${x.display_name}`, clientId: x.client_id, clientName: x.display_name, owner: null, status: null, mine: true });
  }
  const order = { appointment: 0, task: 1, maturity: 2, birthday: 3 };
  return out.filter((x) => x.date >= from && x.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind] || (a.time ?? "").localeCompare(b.time ?? ""));
}

export interface WorkloadRow { userId: string; name: string; role: string; openTasks: number; overdue: number; appointments7d: number }

/** Team workload for owner/admin: counts only, no client data. */
export async function teamWorkload(d: SqlClient): Promise<WorkloadRow[]> {
  const r = await d.query<{ user_id: string; name: string; role: string; open: number; overdue: number; ap: number }>(
    `SELECT m.user_id, u.display_name AS name, m.role,
            (SELECT count(*)::int FROM client_tasks t WHERE t.organization_id = m.organization_id AND t.assigned_to = m.user_id AND t.status IN ('open','in_progress')) AS open,
            (SELECT count(*)::int FROM client_tasks t WHERE t.organization_id = m.organization_id AND t.assigned_to = m.user_id AND t.status IN ('open','in_progress') AND t.due_at < now()) AS overdue,
            (SELECT count(*)::int FROM appointments a WHERE a.organization_id = m.organization_id AND a.owner_user_id = m.user_id AND a.status = 'scheduled' AND a.starts_at BETWEEN now() AND now() + interval '7 days') AS ap
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = app_current_org_id() AND u.is_active AND app_has_role('owner','admin')
      ORDER BY u.display_name`);
  return r.rows.map((x) => ({ userId: x.user_id, name: x.name, role: x.role, openTasks: x.open, overdue: x.overdue, appointments7d: x.ap }));
}

export async function getAppointment(d: SqlClient, id: string) {
  const r = await d.query<{ id: string; title: string; starts_at: string; ends_at: string; location: string | null; notes: string | null; status: string; client_id: string | null; owner: string; can_write: boolean }>(
    `SELECT a.id, a.title, a.starts_at::text, a.ends_at::text, a.location, a.notes, a.status, a.client_id, u.display_name AS owner,
            (a.owner_user_id = app_current_user_id() OR app_has_role('owner','admin')) AND NOT app_has_role('viewer') AS can_write
       FROM appointments a JOIN users u ON u.id = a.owner_user_id WHERE a.id = $1`, [id]);
  const x = r.rows[0];
  return x ? { id: x.id, title: x.title, startsAt: x.starts_at, endsAt: x.ends_at, location: x.location, notes: x.notes, status: x.status, clientId: x.client_id, owner: x.owner, canWrite: x.can_write } : null;
}

export async function orgMembers(d: SqlClient) {
  const r = await d.query<{ id: string; name: string }>(
    "SELECT u.id, u.display_name AS name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = app_current_org_id() AND u.is_active AND m.role <> 'viewer' ORDER BY u.display_name");
  return r.rows;
}

/** Clients the caller can write to (for booking), alphabetical. */
export async function writableClients(d: SqlClient) {
  const r = await d.query<{ id: string; display_name: string }>(
    "SELECT id, display_name FROM clients WHERE organization_id = app_current_org_id() AND status = 'active' AND app_can_write_client(id) ORDER BY display_name LIMIT 2000");
  return r.rows.map((x) => ({ id: x.id, displayName: x.display_name }));
}

/* ------------------------------------------------------------------ firm logo */

export async function orgLogo(d: SqlClient): Promise<{ key: string; mime: "image/png" | "image/jpeg" } | null> {
  const r = await d.query<{ k: string | null; m: "image/png" | "image/jpeg" | null }>(
    "SELECT logo_storage_key AS k, logo_mime AS m FROM organizations WHERE id = app_current_org_id()");
  const x = r.rows[0];
  return x?.k && x.m ? { key: x.k, mime: x.m } : null;
}

/** Owner/admin only (enforced by app_set_org_logo); null removes the logo. Audited. */
export async function setOrgLogo(d: SqlClient, key: string | null, mime: "image/png" | "image/jpeg" | null): Promise<void> {
  await d.query("SELECT app_set_org_logo($1, $2)", [key, mime]);
}
