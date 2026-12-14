"use server";
import { redirect } from "next/navigation";
import {
  addInteraction, addTask, createClient, parseEnum, parseUuid, prepareWhatsApp, recordConsent, recordMessageOutcome,
  savePreferences, setTaskStatus, updateClientContacts, withTenant, INTERACTION_CHANNELS, TASK_TYPES, type SqlClient,
} from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { codeFor } from "./messages";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Runs a write on a client and redirects with a fixed message code. */
async function onClient(form: FormData, fn: (d: SqlClient, clientId: string, me: string) => Promise<unknown>, ok: string) {
  const id = await requireIdentity();
  const clientId = parseUuid(form.get("client"));
  if (!clientId) redirect("/clienti?r=invalid");
  let code = ok;
  try {
    await withDb((db) => withTenant(db, id, async (d) => {
      const me = (await d.query<{ n: string }>("SELECT display_name AS n FROM users WHERE id = app_current_user_id()")).rows[0]?.n ?? "";
      return fn(d, clientId, me);
    }));
  } catch (e) {
    code = codeFor(e);
  }
  redirect(`/clienti/${clientId}?r=${code}`);
}

export async function createClientAction(form: FormData) {
  const id = await requireIdentity();
  let newId: string;
  try {
    newId = await withDb((db) => withTenant(db, id, (d) => createClient(d, {
      displayName: s(form, "displayName"), firstName: s(form, "firstName"), phone: s(form, "phone"), email: s(form, "email"), reference: s(form, "reference"),
    })));
  } catch (e) {
    redirect(`/clienti?r=${codeFor(e)}`);
  }
  redirect(`/clienti/${newId}?r=created`);
}

export async function updateContactsAction(form: FormData) {
  await onClient(form, async (d, c) => {
    if (!(await updateClientContacts(d, c, { displayName: s(form, "displayName"), firstName: s(form, "firstName"), phone: s(form, "phone"), email: s(form, "email"), notes: s(form, "notes") })))
      throw new Error("forbidden");
    await savePreferences(d, c, { channel: s(form, "channel") || null, birthday: s(form, "birthday") || null, birthdayReminders: form.get("reminders") === "on" });
  }, "saved");
}

export async function consentAction(form: FormData) {
  const action = s(form, "action");
  if (action === "optout") return onClient(form, (d, c) => recordConsent(d, c, { action: "optout" }), "optout");
  await onClient(form, (d, c) => recordConsent(d, c, { action: "optin", marketing: form.get("marketing") === "on", recordedAt: s(form, "recordedAt"), source: s(form, "source") }), "consent");
}

export async function addTaskAction(form: FormData) {
  const type = parseEnum(form.get("type"), TASK_TYPES) ?? "other";
  const due = s(form, "due");
  await onClient(form, (d, c) => addTask(d, { clientId: c, title: s(form, "title"), type, dueAt: due ? `${due}T12:00:00Z` : null,
    priority: parseEnum(form.get("priority"), ["low", "normal", "high"] as const) ?? "normal" }), "task");
}

export async function taskStatusAction(form: FormData) {
  const task = parseUuid(form.get("task"));
  const status = parseEnum(form.get("status"), ["open", "completed", "dismissed"] as const);
  const back = s(form, "back") === "home" ? "home" : "client";
  if (!task || !status) redirect("/?r=invalid");
  if (back === "home") {
    const id = await requireIdentity();
    await withDb((db) => withTenant(db, id, (d) => setTaskStatus(d, task, status))).catch(() => false);
    redirect("/");
  }
  await onClient(form, async (d) => { if (!(await setTaskStatus(d, task, status))) throw new Error("forbidden"); }, "task_done");
}

export async function interactionAction(form: FormData) {
  const channel = parseEnum(form.get("channel"), INTERACTION_CHANNELS);
  if (!channel) redirect("/clienti?r=invalid");
  await onClient(form, (d, c) => addInteraction(d, { clientId: c, channel, type: s(form, "type"), summary: s(form, "summary") }), "interaction");
}

/** Prepares the message (consent and template checked by the database) and shows it for review: nothing is sent. */
export async function prepareWhatsAppAction(form: FormData) {
  const id = await requireIdentity();
  const clientId = parseUuid(form.get("client"));
  const tpl = parseUuid(form.get("template"));
  if (!clientId) redirect("/clienti?r=invalid");
  if (!tpl) redirect(`/clienti/${clientId}?r=no_template`);
  let ev: string;
  try {
    ev = await withDb((db) => withTenant(db, id, async (d) => {
      const me = (await d.query<{ n: string }>("SELECT display_name AS n FROM users WHERE id = app_current_user_id()")).rows[0]?.n ?? "";
      return (await prepareWhatsApp(d, clientId, tpl, me)).eventId;
    }));
  } catch (e) {
    redirect(`/clienti/${clientId}?r=${e instanceof RangeError && /approvato/.test(e.message) ? "no_template" : codeFor(e)}`);
  }
  redirect(`/clienti/${clientId}?wa=${ev}#whatsapp`);
}

export async function messageOutcomeAction(form: FormData) {
  const ev = parseUuid(form.get("event"));
  const status = parseEnum(form.get("status"), ["sent", "cancelled"] as const);
  if (!ev || !status) redirect("/clienti?r=invalid");
  await onClient(form, async (d) => { if (!(await recordMessageOutcome(d, ev, status))) throw new Error("forbidden"); }, status);
}
