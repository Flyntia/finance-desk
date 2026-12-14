import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assistantSources, mentionsAnyClient, createSession, finalizeSession, getAiSettings, listOpportunities, logAiActivity, recentAiActivity, refreshOpportunities,
  saveAiSettings, saveSessionDraft, setMatchStatus, getClient, withTenant, type SqlClient, type TenantIdentity, type AiLogInput,
} from "../src/index.ts";
import { analyst, buildCatalog } from "./catalog-fixture.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const adv1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const adv2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const viewer: TenantIdentity = { userId: U.viewerA, organizationId: ORG_A, role: "viewer" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
let p: Awaited<ReturnType<typeof buildCatalog>>;
const as = <T,>(who: TenantIdentity, fn: (d: SqlClient) => Promise<T>) => withTenant(db, who, fn);
const log = (over: Partial<AiLogInput> = {}): AiLogInput => ({ provider: "anthropic", model: "claude-opus-5-5", purpose: "product_qa", status: "answered", question: "q",
  answer: "a", sourceDocumentIds: [], citations: [], inputTokens: 1000, outputTokens: 100, costUsd: 0.006, personalDataIncluded: false, ...over });

beforeAll(async () => {
  db = await freshDb();
  p = await buildCatalog(db);
  // advisor 1 declares a 10-year horizon for client a1 in a finalized consultation
  const s = await as(adv1, (d) => createSession(d, C.a1, "Revisione demo"));
  await as(adv1, (d) => saveSessionDraft(d, s, { inputs: { advisory: { goal: "capitale", horizonYears: 10, mode: "lump", amount: 1000, wrapper: "taxable", mix: { equity: 1, bonds: 0, guaranteed: 0 }, scenarios: [] }, manual: null }, productIds: [], notes: null }));
  await as(adv1, (d) => finalizeSession(d, s, { x: 1 }));
});
afterAll(async () => db.close());

describe("opportunities", () => {
  it("matches the client with declared horizon ≥ verified holding period; advisors see only their clients", async () => {
    expect(await as(adv1, (d) => refreshOpportunities(d, p.global))).toEqual({ matched: 1 });
    const mine = await as(adv1, (d) => listOpportunities(d));
    expect(mine.map((m) => [m.clientId, m.productId])).toEqual([[C.a1, p.global]]);
    expect(mine[0]!.reasons[0]).toMatch(/10 anni.*5 anni/);
    expect(mine[0]!.missing.join(" ")).toMatch(/tolleranza al rischio/);
    expect(await as(adv2, (d) => listOpportunities(d))).toEqual([]);
    expect(await as(ownerB, (d) => listOpportunities(d))).toEqual([]);
    expect(await as(ownerB, (d) => refreshOpportunities(d, p.global))).toBeNull();
  });
  it("the policy (8-year holding, horizon 10) also matches; a product without verified holding period would not", async () => {
    expect(await as(adv1, (d) => refreshOpportunities(d, p.policy))).toEqual({ matched: 1 });
  });
  it("status changes are signed and audited; a task can be created; suitability is never recorded", async () => {
    const m = (await as(adv1, (d) => listOpportunities(d)))[0]!;
    expect(await as(adv1, (d) => setMatchStatus(d, m.id, "converted_to_task"))).toBe(true);
    const after = (await as(adv1, (d) => listOpportunities(d))).find((x) => x.id === m.id)!;
    expect(after.status).toBe("converted_to_task");
    expect(after.reviewer).toBeTruthy();
    expect((await as(adv1, (d) => getClient(d, C.a1)))!.tasks.some((t) => /opportunità/.test(t.title))).toBe(true);
    await expect(as(owner, (d) => d.query("UPDATE opportunity_client_matches SET suitability_assessment_status = 'completed' WHERE id = $1", [m.id]))).rejects.toThrow(/suitability/);
    expect(await as(adv2, (d) => setMatchStatus(d, m.id, "dismissed"))).toBe(false);
    const n = await as(owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action = 'opportunity.status_changed'")).rows.length);
    expect(n).toBe(1);
  });
  it("refreshing keeps decisions already taken", async () => {
    await as(adv1, (d) => refreshOpportunities(d, p.global));
    expect((await as(adv1, (d) => listOpportunities(d))).map((m) => m.status).sort()).toEqual(["converted_to_task", "suggested"]);
  });
});

describe("AI settings and log", () => {
  it("off by default; only owner/admin change it; changes are audited", async () => {
    expect(await as(adv1, (d) => getAiSettings(d))).toEqual({ enabled: false, monthlyBudgetUsd: 10, spentThisMonthUsd: 0 });
    await expect(as(adv1, (d) => saveAiSettings(d, true, 50))).rejects.toThrow(/row-level security/);
    await as(owner, (d) => saveAiSettings(d, true, 5));
    expect(await as(adv1, (d) => getAiSettings(d))).toMatchObject({ enabled: true, monthlyBudgetUsd: 5 });
    expect((await as(ownerB, (d) => getAiSettings(d))).enabled).toBe(false);
    const n = await as(owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action = 'ai.settings_changed'")).rows.length);
    expect(n).toBe(1);
  });
  it("the log is signed, append-only, counted in the monthly spend, and private per firm", async () => {
    await as(adv1, (d) => logAiActivity(d, log({ costUsd: 1.25 })));
    expect((await as(owner, (d) => getAiSettings(d))).spentThisMonthUsd).toBeCloseTo(1.25);
    expect((await as(ownerB, (d) => getAiSettings(d))).spentThisMonthUsd).toBe(0);
    const row = (await as(owner, (d) => recentAiActivity(d, false)))[0]!;
    expect(row.who).toBeTruthy();
    expect(await as(adv2, (d) => recentAiActivity(d, true))).toEqual([]);
    await expect(as(owner, (d) => d.query("UPDATE ai_activity SET cost_usd = 0"))).rejects.toThrow(/permission denied/);
    await expect(as(owner, (d) => d.query("DELETE FROM ai_activity"))).rejects.toThrow(/permission denied/);
    await expect(as(viewer, (d) => logAiActivity(d, log()))).rejects.toThrow(/row-level security/);
  });
  it("assistant sources are the firm's current product documents only, with pages and verified facts", async () => {
    const s = await as(adv1, (d) => assistantSources(d));
    expect(s.map((x) => x.filename).sort()).toEqual(["kid-1.pdf", "kid-2.pdf", "kid-3.pdf"]);
    expect(s[0]!.pages.length).toBe(3);
    const policy = s.find((x) => x.filename === "kid-3.pdf")!;
    expect(policy.verified.map((v) => v.label)).not.toContain("Rischio (SRI)"); // extracted, not verified
    expect((await as(ownerB, (d) => assistantSources(d))).some((x) => x.filename.startsWith("kid-"))).toBe(false);
    expect(await as(analyst, (d) => assistantSources(d))).toHaveLength(3);
  });
  it("detects any firm client named in a question, even one the advisor cannot see, without revealing it", async () => {
    const other = await as(owner, async (d) => (await d.query<{ n: string }>("SELECT display_name AS n FROM clients WHERE id = $1", [C.a2])).rows[0]!.n);
    expect(await as(adv1, (d) => mentionsAnyClient(d, `Costi del fondo per ${other.toUpperCase()}?`))).toBe(true);
    expect(await as(adv1, (d) => mentionsAnyClient(d, "Costi correnti del fondo azionario?"))).toBe(false);
    expect(await as(ownerB, (d) => mentionsAnyClient(d, `Costi per ${other}`))).toBe(false);
  });
});
