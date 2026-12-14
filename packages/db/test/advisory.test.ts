import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createSession, deleteDraftSession, finalizeSession, getReport, getSession, listReports, listSessions, productsForSession, recordReport,
  saveSessionDraft, withTenant, type SqlClient, type TenantIdentity,
} from "../src/index.ts";
import { buildCatalog } from "./catalog-fixture.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const adv1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const adv2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const viewer: TenantIdentity = { userId: U.viewerA, organizationId: ORG_A, role: "viewer" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
const SHA = "a".repeat(64);

let db: SqlClient & { close(): Promise<void> };
let p: Awaited<ReturnType<typeof buildCatalog>>;
const as = <T,>(who: TenantIdentity, fn: (d: SqlClient) => Promise<T>) => withTenant(db, who, fn);
beforeAll(async () => { db = await freshDb(); p = await buildCatalog(db); });
afterAll(async () => db.close());

const report = (over: Partial<Parameters<typeof recordReport>[1]> = {}) => ({
  clientId: C.a1, sessionId: null, kind: "comparison" as const, audience: "client" as const, templateVersion: "t1", title: "Confronto",
  content: { x: 1 }, sha256: SHA, storageKey: `${ORG_A}/${SHA}.pdf`, byteSize: 100, ...over,
});

describe("advisory sessions", () => {
  it("an advisor works on their own clients only; the session is signed by them", async () => {
    const s = await as(adv1, (d) => createSession(d, C.a1, "Revisione obiettivi 2027"));
    const row = (await as(adv1, (d) => getSession(d, s)))!;
    expect(row).toMatchObject({ advisorName: expect.any(String), status: "draft", clientId: C.a1, canWrite: true });
    await expect(as(adv1, (d) => createSession(d, C.a2, "x demo"))).rejects.toThrow(/row-level security/);
    expect(await as(adv2, (d) => getSession(d, s))).toBeNull();
    expect(await as(viewer, (d) => getSession(d, s))).not.toBeNull(); // read-only assignment on a1
    await expect(as(viewer, (d) => createSession(d, C.a1, "x demo"))).rejects.toThrow(/row-level security/);
    expect(await as(ownerB, (d) => getSession(d, s))).toBeNull();
  });
  it("only products of the same firm; at most 4", async () => {
    const s = await as(adv1, (d) => createSession(d, C.a1, "Prodotti"));
    expect(await as(adv1, (d) => saveSessionDraft(d, s, { inputs: { a: 1 }, productIds: [p.global, p.bond], notes: "n" }))).toBe(true);
    await expect(as(adv1, (d) => saveSessionDraft(d, s, { inputs: {}, productIds: ["0d000000-0000-4000-8000-000000000002"], notes: null }))).rejects.toThrow(/same organization/);
    await expect(as(adv1, (d) => saveSessionDraft(d, s, { inputs: {}, productIds: [p.global, p.bond, p.policy, "0d000000-0000-4000-8000-000000000001", C.a1], notes: null }))).rejects.toThrow(/4/);
  });
  it("verified costs with source; unverified costs are missing, never guessed", async () => {
    const r = await as(adv1, (d) => productsForSession(d, [p.global, p.bond, p.policy]));
    expect(r[0]!.ongoing).toMatchObject({ value: 1.85, source: expect.stringMatching(/kid-1\.pdf.*pag\. 3/) });
    expect(r[1]!.entry).toBeNull(); // extracted but not verified
    expect(r[2]!.facts.some((f) => f.key === "sri")).toBe(false);
  });
  it("finalizing freezes the session, is audited, and drafts can be deleted but finalized ones cannot", async () => {
    const s = await as(adv1, (d) => createSession(d, C.a1, "Da congelare"));
    expect(await as(adv1, (d) => finalizeSession(d, s, { frozen: true }))).toBe(true);
    expect((await as(adv1, (d) => getSession(d, s)))!).toMatchObject({ status: "finalized", snapshot: { frozen: true } });
    expect(await as(adv1, (d) => saveSessionDraft(d, s, { inputs: {}, productIds: [], notes: null }))).toBe(false);
    await expect(as(owner, (d) => d.query("UPDATE advisory_sessions SET notes = 'x' WHERE id = $1", [s]))).rejects.toThrow(/cannot change/);
    expect(await as(adv1, (d) => deleteDraftSession(d, s))).toBe(false);
    const audit = await as(owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action = 'advisory.finalized' AND object_id = $1", [s])).rows.length);
    expect(audit).toBe(1);
    const draft = await as(adv1, (d) => createSession(d, C.a1, "Bozza da eliminare"));
    expect(await as(adv1, (d) => deleteDraftSession(d, draft))).toBe(true);
    expect((await as(adv1, (d) => listSessions(d, C.a1))).some((x) => x.id === draft)).toBe(false);
  });
});

describe("generated reports", () => {
  it("a proposal needs a finalized session of the same client", async () => {
    const s = await as(adv1, (d) => createSession(d, C.a1, "Proposta"));
    await expect(as(adv1, (d) => recordReport(d, report({ kind: "proposal", sessionId: s })))).rejects.toThrow(/finalized session/);
    await expect(as(adv1, (d) => recordReport(d, report({ kind: "proposal", sessionId: null })))).rejects.toThrow(/check constraint/);
    await as(adv1, (d) => finalizeSession(d, s, { ok: 1 }));
    const id = await as(adv1, (d) => recordReport(d, report({ kind: "proposal", sessionId: s })));
    expect((await as(adv1, (d) => getReport(d, id)))!).toMatchObject({ kind: "proposal", sha256: SHA });
    await expect(as(owner, (d) => recordReport(d, report({ kind: "proposal", sessionId: s, clientId: C.a3 })))).rejects.toThrow(/finalized session/);
  });
  it("reports are append-only, audited, and visible only to who can see the client", async () => {
    const id = await as(adv1, (d) => recordReport(d, report()));
    await expect(as(adv1, (d) => d.query("UPDATE generated_reports SET title = 'x' WHERE id = $1", [id]))).rejects.toThrow(/permission denied/);
    await expect(as(owner, (d) => d.query("DELETE FROM generated_reports WHERE id = $1", [id]))).rejects.toThrow(/permission denied/);
    expect(await as(adv2, (d) => getReport(d, id))).toBeNull();
    expect(await as(ownerB, (d) => getReport(d, id))).toBeNull();
    expect((await as(owner, (d) => listReports(d, { clientId: C.a1 }))).map((r) => r.id)).toContain(id);
    await expect(as(adv2, (d) => recordReport(d, report()))).rejects.toThrow(/row-level security/);
    await expect(as(viewer, (d) => recordReport(d, report()))).rejects.toThrow(/row-level security/);
    const n = await as(owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action = 'report.generated' AND object_id = $1", [id])).rows.length);
    expect(n).toBe(1);
  });
  it("internal comparisons without a client are allowed to analysts too", async () => {
    const analyst: TenantIdentity = { userId: U.analystA, organizationId: ORG_A, role: "analyst" };
    const id = await as(analyst, (d) => recordReport(d, report({ clientId: null, audience: "internal" })));
    expect(await as(adv2, (d) => getReport(d, id))).not.toBeNull();
  });
});
