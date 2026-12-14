import type { SqlClient } from "./index.ts";

/* ------------------------------------------------------------------ pure helpers */

/**
 * Normalizes a phone number to E.164. Italian numbers without prefix get +39.
 * Returns null for empty input and "invalid" for something that is not a phone number.
 */
export function normalizePhone(raw: string | null | undefined): string | null | "invalid" {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (!/^[+\d][\d\s.\-/()]*$/.test(s)) return "invalid";
  let n = s.replace(/[\s.\-/()]/g, "");
  if (n.startsWith("00")) n = "+" + n.slice(2);
  if (!n.startsWith("+")) n = /^[03]\d{5,10}$/.test(n) ? "+39" + n : "+" + n;
  return /^\+[1-9]\d{6,14}$/.test(n) ? n : "invalid";
}

export function normalizeEmail(raw: string | null | undefined): string | null | "invalid" {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;
  return s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : "invalid";
}

/** Day/month (and optional year) from "14/03", "14/03/1970", "1970-03-14". Impossible dates are rejected. */
export function parseBirthday(raw: string | null | undefined): { day: number; month: number; year: number | null } | null | "invalid" {
  const s = (raw ?? "").trim();
  if (!s) return null;
  let d: number, m: number, y: number | null;
  let r = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(s);
  if (r) {
    d = +r[1]!; m = +r[2]!; y = r[3] ? +r[3] : null;
  } else if ((r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) {
    y = +r[1]!; m = +r[2]!; d = +r[3]!;
  } else return "invalid";
  const thisYear = new Date().getUTCFullYear();
  if (y !== null && (y < 1900 || y > thisYear)) return "invalid";
  const probe = new Date(Date.UTC(y ?? 2000, m - 1, d)); // 2000 is a leap year: 29/02 allowed without year
  if (m < 1 || m > 12 || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return "invalid";
  return { day: d, month: m, year: y };
}

/** Fills {nome} and {consulente}. Unknown placeholders are left visible so the advisor notices them. */
export function renderTemplate(body: string, vars: { nome?: string | null; consulente?: string | null }): string {
  return body.replace(/\{(nome|consulente)\}/g, (_, k: "nome" | "consulente") => (vars[k] ?? "").trim() || `{${k}}`);
}

/** WhatsApp click-to-chat link: opens WhatsApp with the text pre-filled; the advisor reviews and sends it personally. */
export function whatsappLink(phoneE164: string, text: string): string {
  if (!/^\+[1-9]\d{6,14}$/.test(phoneE164)) throw new RangeError("invalid phone");
  if (text.length > 1500) throw new RangeError("message too long");
  return `https://wa.me/${phoneE164.slice(1)}?text=${encodeURIComponent(text)}`;
}

/* ------------------------------------------------------------------ CSV import (preview is pure) */

export interface ImportRow {
  line: number;
  displayName: string;
  firstName: string | null;
  phone: string | null;
  email: string | null;
  reference: string | null;
  birthday: { day: number; month: number; year: number | null } | null;
  errors: string[];
}

const HEADER_ALIASES: Record<string, keyof Omit<ImportRow, "line" | "errors">> = {
  nominativo: "displayName", "nome completo": "displayName", cliente: "displayName", ragione_sociale: "displayName",
  nome: "firstName", telefono: "phone", cellulare: "phone", email: "email", "e-mail": "email",
  codice: "reference", riferimento: "reference", compleanno: "birthday", "data di nascita": "birthday", nascita: "birthday",
};
export const IMPORT_MAX_ROWS = 2000;

export function splitCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Parses a CSV (";" or "," separated, first line = headers). Nothing is written: this is the preview. */
export function parseClientCsv(text: string): { rows: ImportRow[]; error?: string } {
  const clean = text.replace(/^\uFEFF/, "");
  const first = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const table = splitCsv(clean, sep);
  if (table.length < 2) return { rows: [], error: "Il file non contiene righe oltre all'intestazione." };
  const cols = table[0]!.map((h) => HEADER_ALIASES[h.trim().toLowerCase()]);
  if (!cols.includes("displayName")) return { rows: [], error: "Manca la colonna «nominativo» (nome e cognome del cliente)." };
  if (table.length - 1 > IMPORT_MAX_ROWS) return { rows: [], error: `Massimo ${IMPORT_MAX_ROWS} righe per importazione.` };
  const seenPhones = new Set<string>(), seenRefs = new Set<string>();
  const rows = table.slice(1).map((cells, i): ImportRow => {
    const get = (k: string) => { const j = cols.indexOf(k as never); return j >= 0 ? (cells[j] ?? "").trim() : ""; };
    const errors: string[] = [];
    const displayName = get("displayName");
    if (displayName.length < 2 || displayName.length > 200) errors.push("nominativo mancante o troppo lungo");
    const phone = normalizePhone(get("phone"));
    if (phone === "invalid") errors.push("telefono non valido");
    else if (phone && seenPhones.has(phone)) errors.push("telefono ripetuto nel file");
    else if (phone) seenPhones.add(phone);
    const email = normalizeEmail(get("email"));
    if (email === "invalid") errors.push("email non valida");
    const birthday = parseBirthday(get("birthday"));
    if (birthday === "invalid") errors.push("data di nascita non valida");
    const reference = get("reference") || null;
    if (reference && seenRefs.has(reference)) errors.push("codice ripetuto nel file");
    else if (reference) seenRefs.add(reference);
    const firstName = get("firstName") || null;
    if (firstName && firstName.length > 80) errors.push("nome troppo lungo");
    return {
      line: i + 2, displayName, firstName, errors, reference,
      phone: phone === "invalid" ? null : phone, email: email === "invalid" ? null : email,
      birthday: birthday === "invalid" ? null : birthday,
    };
  });
  return { rows };
}

/* ------------------------------------------------------------------ clients */

export interface ClientListItem {
  id: string; displayName: string; reference: string | null; phone: string | null; email: string | null;
  openTasks: number; lastInteraction: string | null;
}

export async function listClients(d: SqlClient, text?: string): Promise<ClientListItem[]> {
  const t = text?.trim() ? `%${text.trim().toLowerCase().replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const r = await d.query<{ id: string; display_name: string; client_reference: string | null; phone_e164: string | null; email: string | null; open_tasks: number; last_interaction: string | null }>(
    `SELECT c.id, c.display_name, c.client_reference, c.phone_e164, c.email,
            (SELECT count(*)::int FROM client_tasks t WHERE t.client_id = c.id AND t.status IN ('open','in_progress')) AS open_tasks,
            (SELECT max(i.occurred_at)::text FROM client_interactions i WHERE i.client_id = c.id) AS last_interaction
       FROM clients c
      WHERE c.organization_id = app_current_org_id() AND c.status = 'active'
        AND ($1::text IS NULL OR lower(c.display_name) LIKE $1 OR lower(coalesce(c.client_reference,'')) LIKE $1 OR coalesce(c.phone_e164,'') LIKE $1)
      ORDER BY c.display_name LIMIT 500`,
    [t],
  );
  return r.rows.map((x) => ({ id: x.id, displayName: x.display_name, reference: x.client_reference, phone: x.phone_e164, email: x.email, openTasks: x.open_tasks, lastInteraction: x.last_interaction }));
}

export interface ClientInput { displayName: string; firstName?: string | null; phone?: string | null; email?: string | null; reference?: string | null }

/** Validates and creates a client. Throws RangeError with an Italian message on invalid input. */
export async function createClient(d: SqlClient, input: ClientInput): Promise<string> {
  const phone = normalizePhone(input.phone);
  if (phone === "invalid") throw new RangeError("Numero di telefono non valido.");
  const email = normalizeEmail(input.email);
  if (email === "invalid") throw new RangeError("Indirizzo email non valido.");
  const r = await d.query<{ id: string }>("SELECT app_create_client($1, $2, $3, $4, $5) AS id",
    [input.displayName, input.firstName ?? null, phone, email, input.reference ?? null]);
  return r.rows[0]!.id;
}

export async function updateClientContacts(d: SqlClient, id: string, input: Omit<ClientInput, "reference"> & { notes?: string | null }): Promise<boolean> {
  const phone = normalizePhone(input.phone);
  if (phone === "invalid") throw new RangeError("Numero di telefono non valido.");
  const email = normalizeEmail(input.email);
  if (email === "invalid") throw new RangeError("Indirizzo email non valido.");
  const name = input.displayName.trim();
  if (name.length < 2 || name.length > 200) throw new RangeError("Nominativo non valido.");
  const r = await d.query(
    `UPDATE clients SET display_name = $2, first_name = nullif(btrim($3), ''), phone_e164 = $4, email = $5,
            notes = nullif(btrim($6), ''), updated_at = now()
      WHERE id = $1 AND organization_id = app_current_org_id() RETURNING id`,
    [id, name, input.firstName ?? null, phone, email, input.notes ?? null]);
  return (r.rows.length ?? 0) > 0;
}

export interface Consent {
  service: boolean; marketing: boolean; recordedAt: string | null; source: string | null; optOutAt: string | null;
}
export interface ClientDetail {
  id: string; displayName: string; firstName: string | null; reference: string | null; phone: string | null; email: string | null;
  notes: string | null; canWrite: boolean;
  preferences: { channel: string | null; birthday: { day: number; month: number; year: number | null } | null; birthdayReminders: boolean; consent: Consent };
  tasks: { id: string; title: string; type: string; dueAt: string | null; status: string; priority: string; assignedTo: string | null; assignedName: string | null }[];
  interactions: { id: string; channel: string; type: string; summary: string | null; occurredAt: string; actorName: string | null }[];
  messages: { id: string; channel: string; purpose: string; status: string; createdAt: string; actorName: string | null; mine: boolean }[];
}

export async function getClient(d: SqlClient, id: string): Promise<ClientDetail | null> {
  const c = await d.query<{ id: string; display_name: string; first_name: string | null; client_reference: string | null; phone_e164: string | null; email: string | null; notes: string | null; can_write: boolean }>(
    `SELECT id, display_name, first_name, client_reference, phone_e164, email, notes, app_can_write_client(id) AS can_write
       FROM clients WHERE id = $1 AND organization_id = app_current_org_id()`, [id]);
  const row = c.rows[0];
  if (!row) return null;
  const p = (await d.query<{ preferred_channel: string | null; birthday_month: number | null; birthday_day: number | null; birthday_year: number | null; birthday_reminders_enabled: boolean; whatsapp_service_opt_in: boolean; whatsapp_marketing_opt_in: boolean; whatsapp_opt_in_recorded_at: string | null; whatsapp_opt_in_source: string | null; whatsapp_opt_out_at: string | null }>(
    `SELECT preferred_channel, birthday_month, birthday_day, birthday_year, birthday_reminders_enabled, whatsapp_service_opt_in,
            whatsapp_marketing_opt_in, whatsapp_opt_in_recorded_at::text, whatsapp_opt_in_source, whatsapp_opt_out_at::text
       FROM client_preferences WHERE client_id = $1`, [id])).rows[0];
  const tasks = await d.query<{ id: string; title: string; task_type: string; due_at: string | null; status: string; priority: string; assigned_to: string | null; full_name: string | null }>(
    `SELECT t.id, t.title, t.task_type, t.due_at::text, t.status, t.priority, t.assigned_to, u.display_name AS full_name
       FROM client_tasks t LEFT JOIN users u ON u.id = t.assigned_to
      WHERE t.client_id = $1 ORDER BY (t.status IN ('open','in_progress')) DESC, t.due_at NULLS LAST, t.created_at DESC LIMIT 100`, [id]);
  const inter = await d.query<{ id: string; channel: string; interaction_type: string; summary: string | null; occurred_at: string; full_name: string | null }>(
    `SELECT i.id, i.channel, i.interaction_type, i.summary, i.occurred_at::text, u.display_name AS full_name
       FROM client_interactions i LEFT JOIN users u ON u.id = i.actor_user_id
      WHERE i.client_id = $1 ORDER BY i.occurred_at DESC LIMIT 100`, [id]);
  const msgs = await d.query<{ id: string; channel: string; purpose: string; status: string; created_at: string; full_name: string | null; mine: boolean }>(
    `SELECT e.id, e.channel, e.purpose, e.status, e.created_at::text, u.display_name AS full_name, e.actor_user_id = app_current_user_id() AS mine
       FROM communication_events e LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.client_id = $1 ORDER BY e.created_at DESC LIMIT 50`, [id]);
  return {
    id: row.id, displayName: row.display_name, firstName: row.first_name, reference: row.client_reference, phone: row.phone_e164,
    email: row.email, notes: row.notes, canWrite: row.can_write,
    preferences: {
      channel: p?.preferred_channel ?? null,
      birthday: p?.birthday_month && p.birthday_day ? { day: p.birthday_day, month: p.birthday_month, year: p.birthday_year } : null,
      birthdayReminders: p?.birthday_reminders_enabled ?? false,
      consent: { service: p?.whatsapp_service_opt_in ?? false, marketing: p?.whatsapp_marketing_opt_in ?? false, recordedAt: p?.whatsapp_opt_in_recorded_at ?? null, source: p?.whatsapp_opt_in_source ?? null, optOutAt: p?.whatsapp_opt_out_at ?? null },
    },
    tasks: tasks.rows.map((t) => ({ id: t.id, title: t.title, type: t.task_type, dueAt: t.due_at, status: t.status, priority: t.priority, assignedTo: t.assigned_to, assignedName: t.full_name })),
    interactions: inter.rows.map((i) => ({ id: i.id, channel: i.channel, type: i.interaction_type, summary: i.summary, occurredAt: i.occurred_at, actorName: i.full_name })),
    messages: msgs.rows.map((m) => ({ id: m.id, channel: m.channel, purpose: m.purpose, status: m.status, createdAt: m.created_at, actorName: m.full_name, mine: m.mine })),
  };
}

/* ------------------------------------------------------------------ preferences and consent */

const CHANNELS = ["whatsapp", "email", "phone", "none"] as const;

export async function savePreferences(d: SqlClient, clientId: string, input: {
  channel: string | null; birthday: string | null; birthdayReminders: boolean;
}): Promise<void> {
  const ch = input.channel && (CHANNELS as readonly string[]).includes(input.channel) ? input.channel : null;
  const b = parseBirthday(input.birthday);
  if (b === "invalid") throw new RangeError("Data di nascita non valida.");
  await d.query(
    `INSERT INTO client_preferences (client_id, organization_id, preferred_channel, birthday_month, birthday_day, birthday_year, birthday_reminders_enabled)
     VALUES ($1, app_current_org_id(), $2, $3, $4, $5, $6)
     ON CONFLICT (client_id) DO UPDATE SET preferred_channel = EXCLUDED.preferred_channel, birthday_month = EXCLUDED.birthday_month,
       birthday_day = EXCLUDED.birthday_day, birthday_year = EXCLUDED.birthday_year, birthday_reminders_enabled = EXCLUDED.birthday_reminders_enabled`,
    [clientId, ch, b?.month ?? null, b?.day ?? null, b?.year ?? null, b ? input.birthdayReminders : false]);
}

/**
 * Records consent as the client gave it. "optout" clears every consent and is kept until a new opt-in.
 * An opt-in needs the date and the source (e.g. "modulo privacy firmato"): the database refuses it otherwise.
 */
export async function recordConsent(d: SqlClient, clientId: string, input:
  { action: "optin"; marketing: boolean; recordedAt: string; source: string } | { action: "optout" }): Promise<void> {
  if (input.action === "optout") {
    await d.query(
      `INSERT INTO client_preferences (client_id, organization_id, whatsapp_opt_out_at) VALUES ($1, app_current_org_id(), now())
       ON CONFLICT (client_id) DO UPDATE SET whatsapp_opt_out_at = now()`, [clientId]);
    return;
  }
  const when = new Date(input.recordedAt);
  if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 86_400_000) throw new RangeError("Data del consenso non valida.");
  const src = input.source.trim();
  if (src.length < 3 || src.length > 300) throw new RangeError("Indica come è stato raccolto il consenso.");
  await d.query(
    `INSERT INTO client_preferences (client_id, organization_id, whatsapp_service_opt_in, whatsapp_marketing_opt_in, whatsapp_opt_in_recorded_at, whatsapp_opt_in_source, whatsapp_opt_out_at)
     VALUES ($1, app_current_org_id(), TRUE, $2, $3, $4, NULL)
     ON CONFLICT (client_id) DO UPDATE SET whatsapp_service_opt_in = TRUE, whatsapp_marketing_opt_in = EXCLUDED.whatsapp_marketing_opt_in,
       whatsapp_opt_in_recorded_at = EXCLUDED.whatsapp_opt_in_recorded_at, whatsapp_opt_in_source = EXCLUDED.whatsapp_opt_in_source, whatsapp_opt_out_at = NULL`,
    [clientId, input.marketing, when.toISOString(), src]);
}

/* ------------------------------------------------------------------ tasks and interactions */

export const TASK_TYPES = ["call", "meeting", "review", "document", "other"] as const;
export const INTERACTION_CHANNELS = ["in_person", "phone", "whatsapp", "email", "video", "other"] as const;

export async function addTask(d: SqlClient, input: { clientId: string | null; title: string; type: string; dueAt: string | null; priority?: string; assignedTo?: string | null; origin?: string }): Promise<string> {
  const title = input.title.trim();
  if (title.length < 2 || title.length > 200) throw new RangeError("Titolo dell'attività non valido.");
  if (!(TASK_TYPES as readonly string[]).includes(input.type)) throw new RangeError("Tipo di attività non valido.");
  const due = input.dueAt ? new Date(input.dueAt) : null;
  if (due && Number.isNaN(due.getTime())) throw new RangeError("Scadenza non valida.");
  const r = await d.query<{ id: string }>(
    `INSERT INTO client_tasks (organization_id, client_id, assigned_to, task_type, title, due_at, priority, origin)
     VALUES (app_current_org_id(), $1, coalesce($2, app_current_user_id()), $3, $4, $5, $6, $7) RETURNING id`,
    [input.clientId, input.assignedTo ?? null, input.type, title, due?.toISOString() ?? null, input.priority ?? "normal", input.origin ?? "manual"]);
  return r.rows[0]!.id;
}

export async function setTaskStatus(d: SqlClient, taskId: string, status: "open" | "completed" | "dismissed"): Promise<boolean> {
  const r = await d.query("UPDATE client_tasks SET status = $2 WHERE id = $1 AND organization_id = app_current_org_id() RETURNING id", [taskId, status]);
  return r.rows.length > 0;
}

export async function addInteraction(d: SqlClient, input: { clientId: string; channel: string; type: string; summary: string | null; occurredAt?: string | null }): Promise<string> {
  if (!(INTERACTION_CHANNELS as readonly string[]).includes(input.channel)) throw new RangeError("Canale non valido.");
  const type = input.type.trim();
  if (type.length < 2 || type.length > 60) throw new RangeError("Tipo di contatto non valido.");
  const summary = input.summary?.trim() || null;
  if (summary && summary.length > 2000) throw new RangeError("Nota troppo lunga (massimo 2000 caratteri).");
  const when = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 60_000) throw new RangeError("Data del contatto non valida.");
  const r = await d.query<{ id: string }>(
    `INSERT INTO client_interactions (organization_id, client_id, channel, interaction_type, summary, occurred_at)
     VALUES (app_current_org_id(), $1, $2, $3, $4, $5) RETURNING id`,
    [input.clientId, input.channel, type, summary, when.toISOString()]);
  return r.rows[0]!.id;
}

/** "Oggi": open tasks assigned to me (or unassigned) due by the end of the given day, oldest first. */
export async function myAgenda(d: SqlClient, endOfDay: Date) {
  const r = await d.query<{ id: string; title: string; task_type: string; due_at: string | null; priority: string; client_id: string | null; display_name: string | null; origin: string }>(
    `SELECT t.id, t.title, t.task_type, t.due_at::text, t.priority, t.client_id, c.display_name, t.origin
       FROM client_tasks t LEFT JOIN clients c ON c.id = t.client_id
      WHERE t.organization_id = app_current_org_id() AND t.status IN ('open','in_progress')
        AND (t.assigned_to = app_current_user_id() OR t.assigned_to IS NULL)
        AND (t.due_at IS NULL OR t.due_at <= $1)
      ORDER BY t.due_at NULLS LAST, t.created_at LIMIT 200`, [endOfDay.toISOString()]);
  return r.rows.map((t) => ({ id: t.id, title: t.title, type: t.task_type, dueAt: t.due_at, priority: t.priority, clientId: t.client_id, clientName: t.display_name, origin: t.origin }));
}

/** Clients (among those I can see) with a birthday on the given date; 29/02 falls on 28/02 in non-leap years. */
export async function birthdaysOn(d: SqlClient, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError("invalid date");
  const r = await d.query<{ client_id: string; display_name: string; first_name: string | null; birthday_year: number | null }>(
    "SELECT * FROM app_birthdays_on($1::date)", [date]);
  return r.rows.map((x) => ({ clientId: x.client_id, displayName: x.display_name, firstName: x.first_name, age: x.birthday_year ? Number(date.slice(0, 4)) - x.birthday_year : null }));
}

/* ------------------------------------------------------------------ templates and WhatsApp */

export const PURPOSES = ["birthday", "service", "appointment", "follow_up", "marketing", "other"] as const;

export async function listTemplates(d: SqlClient) {
  const r = await d.query<{ id: string; name: string; channel: string; purpose: string; body: string; approval_status: string }>(
    "SELECT id, name, channel, purpose, body, approval_status FROM communication_templates WHERE organization_id = app_current_org_id() ORDER BY name");
  return r.rows.map((t) => ({ id: t.id, name: t.name, channel: t.channel, purpose: t.purpose, body: t.body, status: t.approval_status }));
}

export async function saveTemplate(d: SqlClient, input: { id?: string | null; name: string; purpose: string; body: string }): Promise<string> {
  const name = input.name.trim(), body = input.body.trim();
  if (name.length < 2 || name.length > 100) throw new RangeError("Nome del modello non valido.");
  if (body.length < 5 || body.length > 1000) throw new RangeError("Il testo deve avere tra 5 e 1000 caratteri.");
  if (!(PURPOSES as readonly string[]).includes(input.purpose)) throw new RangeError("Scopo non valido.");
  if (input.id) {
    const r = await d.query<{ id: string }>(
      "UPDATE communication_templates SET name = $2, purpose = $3, body = $4 WHERE id = $1 AND organization_id = app_current_org_id() RETURNING id",
      [input.id, name, input.purpose, body]);
    if (!r.rows[0]) throw new RangeError("Modello non trovato.");
    return r.rows[0].id;
  }
  const r = await d.query<{ id: string }>(
    "INSERT INTO communication_templates (organization_id, name, channel, purpose, body) VALUES (app_current_org_id(), $1, 'whatsapp', $2, $3) RETURNING id",
    [name, input.purpose, body]);
  return r.rows[0]!.id;
}

export async function setTemplateApproval(d: SqlClient, id: string, status: "approved" | "rejected" | "internal_draft"): Promise<void> {
  await d.query("UPDATE communication_templates SET approval_status = $2 WHERE id = $1 AND organization_id = app_current_org_id()", [id, status]);
  await d.query(
    "INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details) VALUES (app_current_org_id(), app_current_user_id(), 'template.status_changed', 'communication_template', $1, jsonb_build_object('status', $2::text))",
    [id, status]);
}

/**
 * Prepares a WhatsApp message from an approved template: the database checks consent and template approval.
 * Records the event as "opened_in_app" and returns the click-to-chat link. Nothing is sent automatically:
 * the advisor reviews the text in WhatsApp, sends it, then records the outcome.
 * The message text is not stored (it is rebuilt from the template if needed).
 */
export async function prepareWhatsApp(d: SqlClient, clientId: string, templateId: string, advisorName: string): Promise<{ eventId: string; url: string; text: string }> {
  const t = (await d.query<{ body: string; purpose: string }>(
    "SELECT body, purpose FROM communication_templates WHERE id = $1 AND organization_id = app_current_org_id() AND approval_status = 'approved' AND channel = 'whatsapp'",
    [templateId])).rows[0];
  if (!t) throw new RangeError("Modello non approvato o non trovato.");
  const c = (await d.query<{ first_name: string | null; display_name: string; phone_e164: string | null }>(
    "SELECT first_name, display_name, phone_e164 FROM clients WHERE id = $1 AND organization_id = app_current_org_id()", [clientId])).rows[0];
  if (!c) throw new RangeError("Cliente non trovato.");
  const ev = await d.query<{ id: string }>(
    `INSERT INTO communication_events (organization_id, client_id, channel, purpose, template_id, status)
     VALUES (app_current_org_id(), $1, 'whatsapp', $2, $3, 'opened_in_app') RETURNING id`,
    [clientId, t.purpose, templateId]);
  const text = renderTemplate(t.body, { nome: c.first_name ?? c.display_name, consulente: advisorName });
  return { eventId: ev.rows[0]!.id, url: whatsappLink(c.phone_e164!, text), text };
}

/** The advisor records what happened after opening WhatsApp. "sent" also logs an interaction on the client. */
export async function recordMessageOutcome(d: SqlClient, eventId: string, status: "sent" | "cancelled" | "failed"): Promise<boolean> {
  const r = await d.query<{ client_id: string; purpose: string }>(
    "UPDATE communication_events SET status = $2 WHERE id = $1 AND organization_id = app_current_org_id() RETURNING client_id, purpose",
    [eventId, status]);
  const ev = r.rows[0];
  if (!ev) return false;
  if (status === "sent") {
    await d.query(
      `INSERT INTO client_interactions (organization_id, client_id, channel, interaction_type, summary)
       VALUES (app_current_org_id(), $1, 'whatsapp', 'messaggio', $2)`, [ev.client_id, `Messaggio WhatsApp inviato (${ev.purpose})`]);
  }
  return true;
}

/* ------------------------------------------------------------------ import */

/** Imports the valid rows of a parsed CSV in one transaction. Rows whose phone or code already exists are skipped. */
export async function importClients(d: SqlClient, rows: readonly ImportRow[]): Promise<{ created: number; skipped: { line: number; reason: string }[] }> {
  const skipped: { line: number; reason: string }[] = [];
  let created = 0;
  for (const row of rows) {
    if (row.errors.length) { skipped.push({ line: row.line, reason: row.errors.join(", ") }); continue; }
    const dup = await d.query<{ id: string }>(
      `SELECT id FROM clients WHERE organization_id = app_current_org_id()
         AND (($1::text IS NOT NULL AND phone_e164 = $1) OR ($2::text IS NOT NULL AND client_reference = $2)) LIMIT 1`,
      [row.phone, row.reference]);
    if (dup.rows[0]) { skipped.push({ line: row.line, reason: "cliente già presente (stesso telefono o codice)" }); continue; }
    const id = await createClient(d, row);
    if (row.birthday) await savePreferences(d, id, { channel: null, birthday: `${row.birthday.day}/${row.birthday.month}${row.birthday.year ? "/" + row.birthday.year : ""}`, birthdayReminders: true });
    created++;
  }
  await d.query(
    "INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, details) VALUES (app_current_org_id(), app_current_user_id(), 'clients.imported', 'organization', jsonb_build_object('created', $1::int, 'skipped', $2::int))",
    [created, skipped.length]);
  return { created, skipped };
}

/**
 * A message I prepared and have not closed yet: the text is rebuilt from the approved template
 * (the text itself is never stored). Returns null if it is not mine, already closed or the template changed.
 */
export async function pendingMessage(d: SqlClient, eventId: string, advisorName: string): Promise<{ eventId: string; clientId: string; text: string; url: string } | null> {
  const r = await d.query<{ client_id: string; body: string; first_name: string | null; display_name: string; phone_e164: string | null }>(
    `SELECT e.client_id, t.body, c.first_name, c.display_name, c.phone_e164
       FROM communication_events e
       JOIN communication_templates t ON t.id = e.template_id AND t.approval_status = 'approved'
       JOIN clients c ON c.id = e.client_id
      WHERE e.id = $1 AND e.organization_id = app_current_org_id() AND e.actor_user_id = app_current_user_id()
        AND e.status IN ('drafted','opened_in_app') AND e.channel = 'whatsapp'`, [eventId]);
  const x = r.rows[0];
  if (!x || !x.phone_e164) return null;
  const text = renderTemplate(x.body, { nome: x.first_name ?? x.display_name, consulente: advisorName });
  return { eventId, clientId: x.client_id, text, url: whatsappLink(x.phone_e164, text) };
}
