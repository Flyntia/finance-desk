import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addInteraction, addTask, birthdaysOn, createClient, getClient, importClients, listClients, listTemplates, myAgenda,
  normalizeEmail, normalizePhone, parseBirthday, parseClientCsv, prepareWhatsApp, recordConsent, recordMessageOutcome,
  pendingMessage, renderTemplate, savePreferences, saveTemplate, setTaskStatus, setTemplateApproval, whatsappLink, withTenant,
  type SqlClient, type TenantIdentity,
} from "../src/index.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const adv1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const adv2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const viewer: TenantIdentity = { userId: U.viewerA, organizationId: ORG_A, role: "viewer" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
const BIRTHDAY_TPL = "0e000000-0000-4000-8000-000000000001";
const DRAFT_TPL = "0e000000-0000-4000-8000-000000000002";

let db: SqlClient & { close(): Promise<void> };
const as = <T,>(who: TenantIdentity, fn: (d: SqlClient) => Promise<T>) => withTenant(db, who, fn);
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("input normalization", () => {
  it("phones", () => {
    expect(normalizePhone("333 123 4567")).toBe("+393331234567");
    expect(normalizePhone("0039 02 1234567")).toBe("+39021234567");
    expect(normalizePhone("+41 79 123 45 67")).toBe("+41791234567");
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("chiamami")).toBe("invalid");
    expect(normalizePhone("123")).toBe("invalid");
  });
  it("emails and birthdays", () => {
    expect(normalizeEmail(" Mario@Example.org ")).toBe("mario@example.org");
    expect(normalizeEmail("mario@")).toBe("invalid");
    expect(parseBirthday("14/03/1970")).toEqual({ day: 14, month: 3, year: 1970 });
    expect(parseBirthday("29/02")).toEqual({ day: 29, month: 2, year: null });
    expect(parseBirthday("29/02/2001")).toBe("invalid");
    expect(parseBirthday("31/04")).toBe("invalid");
    expect(parseBirthday("1970-03-14")).toEqual({ day: 14, month: 3, year: 1970 });
  });
  it("templates and WhatsApp links", () => {
    expect(renderTemplate("Ciao {nome}, da {consulente}", { nome: "Mario", consulente: "Antonio" })).toBe("Ciao Mario, da Antonio");
    expect(renderTemplate("Ciao {nome}", { nome: "" })).toBe("Ciao {nome}");
    expect(whatsappLink("+390000000001", "Ciao & auguri")).toBe("https://wa.me/390000000001?text=Ciao%20%26%20auguri");
    expect(() => whatsappLink("0000", "x")).toThrow();
  });
});

describe("clients", () => {
  it("an advisor creates a client and becomes its primary advisor; others in the firm do not see it", async () => {
    const id = await as(adv1, (d) => createClient(d, { displayName: "Cliente Demo Gialli", firstName: "Anna", phone: "+39 000 0000003" }));
    expect((await as(adv1, (d) => getClient(d, id)))!.canWrite).toBe(true);
    expect(await as(adv2, (d) => getClient(d, id))).toBeNull();
    expect((await as(owner, (d) => listClients(d, "gialli"))).map((c) => c.id)).toEqual([id]);
    expect(await as(ownerB, (d) => getClient(d, id))).toBeNull();
  });
  it("viewers and analysts cannot create clients; duplicates and bad data are refused", async () => {
    await expect(as(viewer, (d) => createClient(d, { displayName: "X Demo" }))).rejects.toThrow(/forbidden/);
    await expect(as(owner, (d) => createClient(d, { displayName: "Doppio", phone: "+390000000001" }))).rejects.toThrow(/duplicate|unique/);
    await expect(as(owner, (d) => createClient(d, { displayName: "X", phone: "abc" }))).rejects.toThrow(/telefono/);
  });
});

describe("consent", () => {
  it("an opt-in without date and source is refused by the database", async () => {
    await expect(as(owner, (d) => d.query(
      "INSERT INTO client_preferences (client_id, organization_id, whatsapp_service_opt_in) VALUES ($1, $2, TRUE)", [C.a3, ORG_A]))).rejects.toThrow(/date and the source/);
    await expect(as(owner, (d) => recordConsent(d, C.a3, { action: "optin", marketing: false, recordedAt: "2026-12-01", source: "" }))).rejects.toThrow(/raccolto/);
  });
  it("marketing needs service consent; opt-out clears everything and is audited", async () => {
    await as(owner, (d) => recordConsent(d, C.a3, { action: "optin", marketing: true, recordedAt: "2026-12-01", source: "Modulo firmato (demo)" }));
    let c = (await as(owner, (d) => getClient(d, C.a3)))!.preferences.consent;
    expect(c).toMatchObject({ service: true, marketing: true, source: "Modulo firmato (demo)", optOutAt: null });
    await as(owner, (d) => recordConsent(d, C.a3, { action: "optout" }));
    c = (await as(owner, (d) => getClient(d, C.a3)))!.preferences.consent;
    expect(c.service || c.marketing).toBe(false);
    expect(c.optOutAt).not.toBeNull();
    const n = await as(owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action = 'client.consent_changed' AND object_id = $1", [C.a3])).rows.length);
    expect(n).toBe(2);
  });
  it("an advisor cannot record consent for a client of a colleague", async () => {
    await expect(as(adv1, (d) => recordConsent(d, C.a2, { action: "optout" }))).rejects.toThrow(/row-level security/);
  });
});

describe("tasks, interactions, agenda", () => {
  it("tasks go to members of the firm; completing sets the date; agenda shows mine", async () => {
    const t = await as(adv1, (d) => addTask(d, { clientId: C.a1, title: "Inviare rendiconto", type: "document", dueAt: "2026-12-14T08:00:00Z" }));
    await expect(as(adv1, (d) => addTask(d, { clientId: C.a1, title: "X demo", type: "call", dueAt: null, assignedTo: U.ownerB }))).rejects.toThrow(/member/);
    const agenda = await as(adv1, (d) => myAgenda(d, new Date("2026-12-14T23:59:59Z")));
    expect(agenda.map((a) => a.id)).toContain(t);
    expect(await as(adv1, (d) => setTaskStatus(d, t, "completed"))).toBe(true);
    const task = (await as(adv1, (d) => getClient(d, C.a1)))!.tasks.find((x) => x.id === t)!;
    expect(task.status).toBe("completed");
    expect(await as(adv2, (d) => setTaskStatus(d, t, "open"))).toBe(false); // not their client
  });
  it("interactions are signed by the author, whatever the browser sends", async () => {
    const id = await as(adv1, (d) => addInteraction(d, { clientId: C.a1, channel: "phone", type: "telefonata", summary: "Revisione fissata" }));
    const actor = await as(owner, async (d) => (await d.query<{ a: string }>("SELECT actor_user_id AS a FROM client_interactions WHERE id = $1", [id])).rows[0]!.a);
    expect(actor).toBe(U.advisor1A);
    await expect(as(adv1, (d) => d.query("UPDATE client_interactions SET actor_user_id = $2 WHERE id = $1", [id, U.advisor2A]))).rejects.toThrow(/author/);
    await expect(as(viewer, (d) => addInteraction(d, { clientId: C.a1, channel: "phone", type: "telefonata", summary: null }))).rejects.toThrow();
  });
});

describe("birthdays", () => {
  it("lists only visible clients with reminders on, including 29 February in non-leap years", async () => {
    expect((await as(owner, (d) => birthdaysOn(d, "2027-03-14"))).map((b) => b.clientId)).toEqual([C.a1]);
    expect(await as(adv2, (d) => birthdaysOn(d, "2027-03-14"))).toEqual([]);
    expect(await as(owner, (d) => birthdaysOn(d, "2027-11-02"))).toEqual([]); // reminders off
    const leap = await as(owner, (d) => createClient(d, { displayName: "Cliente Demo Bisestile" }));
    await as(owner, (d) => savePreferences(d, leap, { channel: null, birthday: "29/02/1980", birthdayReminders: true }));
    expect((await as(owner, (d) => birthdaysOn(d, "2027-02-28"))).map((b) => [b.clientId, b.age])).toEqual([[leap, 47]]);
    expect(await as(owner, (d) => birthdaysOn(d, "2028-02-28"))).toEqual([]);
    expect((await as(owner, (d) => birthdaysOn(d, "2028-02-29"))).map((b) => b.clientId)).toEqual([leap]);
  });
});

describe("WhatsApp", () => {
  it("prepares a message only with consent and an approved template; nothing is sent automatically", async () => {
    const r = await as(adv1, (d) => prepareWhatsApp(d, C.a1, BIRTHDAY_TPL, "Paolo"));
    expect(r.text).toBe("Ciao Mario, tanti auguri di buon compleanno da Paolo!");
    expect(r.url.startsWith("https://wa.me/390000000001?text=")).toBe(true);
    await expect(as(adv1, (d) => prepareWhatsApp(d, C.a1, DRAFT_TPL, "Paolo"))).rejects.toThrow(/non approvato/);
    await expect(as(owner, (d) => prepareWhatsApp(d, C.a2, BIRTHDAY_TPL, "Paolo"))).rejects.toThrow(/consent/); // no opt-in
    await expect(as(owner, (d) => d.query(
      "INSERT INTO communication_events (organization_id, client_id, channel, purpose, status) VALUES ($1, $2, 'whatsapp', 'service', 'sent')", [ORG_A, C.a1]))).rejects.toThrow(/starts as/);
  });
  it("only the sender records the outcome, once; 'sent' also logs an interaction", async () => {
    const r = await as(adv1, (d) => prepareWhatsApp(d, C.a1, BIRTHDAY_TPL, "Paolo"));
    expect((await as(adv1, (d) => pendingMessage(d, r.eventId, "Paolo")))!.url).toBe(r.url);
    expect(await as(owner, (d) => pendingMessage(d, r.eventId, "Paolo"))).toBeNull(); // not theirs
    await expect(as(owner, (d) => recordMessageOutcome(d, r.eventId, "sent"))).rejects.toThrow(/only the person/);
    expect(await as(adv1, (d) => recordMessageOutcome(d, r.eventId, "sent"))).toBe(true);
    await expect(as(adv1, (d) => recordMessageOutcome(d, r.eventId, "cancelled"))).rejects.toThrow(/already recorded/);
    expect(await as(adv1, (d) => pendingMessage(d, r.eventId, "Paolo"))).toBeNull(); // closed
    const c = (await as(adv1, (d) => getClient(d, C.a1)))!;
    expect(c.messages.find((m) => m.id === r.eventId)!.status).toBe("sent");
    expect(c.interactions.some((i) => i.channel === "whatsapp")).toBe(true);
  });
  it("an opt-out blocks new messages immediately", async () => {
    const id = await as(owner, (d) => createClient(d, { displayName: "Cliente Demo Revoca", phone: "+390000000009" }));
    await as(owner, (d) => recordConsent(d, id, { action: "optin", marketing: false, recordedAt: "2026-12-01", source: "Modulo (demo)" }));
    await as(owner, (d) => prepareWhatsApp(d, id, BIRTHDAY_TPL, "Antonio"));
    await as(owner, (d) => recordConsent(d, id, { action: "optout" }));
    await expect(as(owner, (d) => prepareWhatsApp(d, id, BIRTHDAY_TPL, "Antonio"))).rejects.toThrow(/consent/);
  });
  it("templates: advisors write drafts, only owner/admin approve, editing un-approves", async () => {
    const t = await as(adv1, (d) => saveTemplate(d, { name: "Follow-up demo", purpose: "follow_up", body: "Ciao {nome}, come promesso..." }));
    await expect(as(adv1, (d) => setTemplateApproval(d, t, "approved"))).rejects.toThrow(/only an owner or admin/);
    await as(owner, (d) => setTemplateApproval(d, t, "approved"));
    await as(adv1, (d) => saveTemplate(d, { id: t, name: "Follow-up demo", purpose: "follow_up", body: "Testo cambiato {nome}" }));
    expect((await as(owner, (d) => listTemplates(d))).find((x) => x.id === t)!.status).toBe("internal_draft");
    expect(await as(ownerB, (d) => listTemplates(d))).toEqual([]);
  });
});

describe("CSV import", () => {
  const csv = "﻿Nominativo;Nome;Telefono;Email;Codice;Data di nascita\n" +
    "Cliente Demo Uno;Uno;333 000 0001;uno@example.invalid;IMP-1;01/02/1980\n" +
    "\"Cliente Demo, Due\";Due;;;IMP-2;\n" +
    "Cliente Demo Tre;Tre;abc;;IMP-3;\n" +
    "Cliente Demo Quattro;;333 000 0001;;;\n" +
    "Cliente Demo Cinque;;;;;31/02\n" +
    "Cliente Demo Sei;;+390000000001;;;\n";
  it("the preview validates every row without writing", () => {
    const { rows, error } = parseClientCsv(csv);
    expect(error).toBeUndefined();
    expect(rows.map((r) => [r.line, r.errors])).toEqual([
      [2, []], [3, []], [4, ["telefono non valido"]], [5, ["telefono ripetuto nel file"]], [6, ["data di nascita non valida"]], [7, []]]);
    expect(rows[1]!.displayName).toBe("Cliente Demo, Due");
    expect(parseClientCsv("telefono\n333").error).toMatch(/nominativo/);
  });
  it("imports valid rows, skips existing clients, assigns to the importing advisor", async () => {
    const res = await as(adv1, (d) => importClients(d, parseClientCsv(csv).rows));
    expect(res.created).toBe(2);
    expect(res.skipped.map((s) => s.line)).toEqual([4, 5, 6, 7]); // 7: phone of an existing client
    const mine = await as(adv1, (d) => listClients(d, "cliente demo uno"));
    expect(mine).toHaveLength(1);
    expect((await as(adv1, (d) => getClient(d, mine[0]!.id)))!.preferences.birthday).toEqual({ day: 1, month: 2, year: 1980 });
    expect(await as(adv2, (d) => listClients(d, "cliente demo uno"))).toEqual([]);
    const again = await as(adv1, (d) => importClients(d, parseClientCsv(csv).rows));
    expect(again.created).toBe(0);
  });
});
