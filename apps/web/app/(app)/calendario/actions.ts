"use server";
import { redirect } from "next/navigation";
import {
  APPOINTMENT_STATUSES, createAppointment, getAppointment, getClient, listPortfolios, listSessions, parseEnum, parseUuid, romeDate, romeToUtc,
  setAppointmentStatus, withTenant, type Consent,
} from "@finance-desk/db";
import { dossierDoc } from "@finance-desk/reports";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { generateReport, orgAndMe } from "@/lib/reports";

const WRITERS = ["owner", "admin", "advisor", "analyst"] as const;

export async function newAppointmentAction(form: FormData) {
  const id = await requireIdentity();
  const date = String(form.get("date") ?? "");
  const startsAt = romeToUtc(date, String(form.get("start") ?? ""));
  const endsAt = romeToUtc(date, String(form.get("end") ?? ""));
  const week = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
  if (!startsAt || !endsAt) redirect(`/calendario?d=${week}&r=invalid`);
  const ap = await withDb((db) => withTenant(db, id, (d) => createAppointment(d, {
    ownerUserId: parseUuid(form.get("owner")), clientId: parseUuid(form.get("client")), title: String(form.get("title") ?? ""),
    startsAt, endsAt, location: String(form.get("location") ?? "").trim() || null, notes: String(form.get("notes") ?? "").trim() || null,
  }), { allow: [...WRITERS] })).catch((e: unknown) => (e instanceof RangeError ? "invalid" : null));
  if (ap === "invalid" || !ap) redirect(`/calendario?d=${week}&r=${ap === "invalid" ? "invalid" : "forbidden"}`);
  redirect(`/calendario/${ap}?r=created`);
}

export async function appointmentStatusAction(form: FormData) {
  const id = await requireIdentity();
  const ap = parseUuid(form.get("id"));
  const status = parseEnum(form.get("status"), APPOINTMENT_STATUSES);
  if (!ap || !status) redirect("/calendario");
  const ok = await withDb((db) => withTenant(db, id, (d) => setAppointmentStatus(d, ap, status), { allow: [...WRITERS] })).catch(() => false);
  redirect(`/calendario/${ap}?r=${ok ? status : "forbidden"}`);
}

const CONSENT = (c: Consent) => (c.optOutAt ? "revocato" : c.service ? (c.marketing ? "sì (servizio e marketing)" : "sì (servizio)") : "no");
const fmt = (iso: string) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "full", timeStyle: "short" }).format(new Date(iso));

export async function dossierPdfAction(form: FormData) {
  const id = await requireIdentity();
  const ap = parseUuid(form.get("id"));
  if (!ap) redirect("/calendario");
  const rid = await withDb((db) => withTenant(db, id, async (d) => {
    const a = await getAppointment(d, ap);
    if (!a?.clientId) return null;
    const c = await getClient(d, a.clientId);
    if (!c) return null;
    const { orgName, me } = await orgAndMe(d);
    const b = c.preferences.birthday;
    const data = {
      orgName, preparedBy: me,
      appointment: { title: a.title, when: fmt(a.startsAt), location: a.location, owner: a.owner, notes: a.notes },
      client: { name: c.displayName, phone: c.phone, email: c.email, birthday: b ? `${b.day}/${b.month}${b.year ? "/" + b.year : ""}` : null, consent: CONSENT(c.preferences.consent) },
      sessions: (await listSessions(d, c.id)).slice(0, 10).map((s) => ({ title: s.title, status: s.status === "draft" ? "bozza" : "finalizzata", date: s.finalizedAt ? romeDate(s.finalizedAt) : null })),
      portfolios: (await listPortfolios(d, c.id)).slice(0, 10),
      tasks: c.tasks.filter((t) => t.status === "open" || t.status === "in_progress").map((t) => ({ title: t.title, due: t.dueAt ? romeDate(t.dueAt) : null, status: t.status === "open" ? "aperta" : "in corso" })),
      interactions: c.interactions.slice(0, 8).map((i) => ({ date: romeDate(i.occurredAt), channel: i.channel, summary: i.summary })),
    };
    return generateReport(d, id.organizationId, (ref, at) => dossierDoc(data, ref, at), { clientId: c.id, sessionId: null, kind: "appointment_dossier", audience: "internal", content: data });
  }, { allow: ["owner", "admin", "advisor"] })).catch(() => null);
  redirect(rid ? `/report/${rid}` : `/calendario/${ap}?r=forbidden`);
}
