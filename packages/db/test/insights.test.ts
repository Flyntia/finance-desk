import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advisorInsights, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const a1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const a2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const b: TenantIdentity = { userId: U.advisorB, organizationId: ORG_B, role: "advisor" };
const NOW = new Date("2026-12-17T09:00:00Z");
const ISIN = "LU0000000001";
let db: SqlClient & { close(): Promise<void> };

beforeAll(async () => {
  db = await freshDb();
  const prod = (await db.query<{ id: string }>("INSERT INTO products (organization_id, name, isin, category) VALUES ($1, 'Fondo Demo', $2, 'Fondi') RETURNING id", [ORG_A, ISIN])).rows[0]!.id;
  await db.query("INSERT INTO source_watch (organization_id, url, title, official, product_ids, last_changed_at) VALUES ($1, 'https://example.org/kid.pdf', 'KID Fondo Demo', TRUE, ARRAY[$2]::uuid[], '2026-12-10')", [ORG_A, prod]);
  // Client a1 (advisor1A): old portfolio without the fund, newer one with fund + bond maturing in January + much cash.
  const old = (await db.query<{ id: string }>("INSERT INTO portfolios (organization_id, client_id, name, as_of, created_by) VALUES ($1, $2, 'Vecchio', '2025-01-01', $3) RETURNING id", [ORG_A, C.a1, U.ownerA])).rows[0]!.id;
  await db.query("INSERT INTO portfolio_holdings (organization_id, portfolio_id, line, name, market_value, maturity) VALUES ($1, $2, 1, 'BTP vecchio', 999, '2027-01-05')", [ORG_A, old]);
  const p = (await db.query<{ id: string }>("INSERT INTO portfolios (organization_id, client_id, name, as_of, created_by) VALUES ($1, $2, 'Attuale', '2026-11-30', $3) RETURNING id", [ORG_A, C.a1, U.ownerA])).rows[0]!.id;
  await db.query(`INSERT INTO portfolio_holdings (organization_id, portfolio_id, line, name, isin, asset_class, market_value, maturity) VALUES
    ($1, $2, 1, 'Fondo Demo', $3, 'equity', 40000, NULL), ($1, $2, 2, 'BTP gennaio', NULL, 'bond', 10000, '2027-01-15'), ($1, $2, 3, 'Conto', NULL, 'cash', 30000, NULL)`, [ORG_A, p, ISIN]);
  await db.query("INSERT INTO appointments (organization_id, owner_user_id, client_id, title, starts_at, ends_at, created_by) VALUES ($1, $2, $3, 'Revisione', '2026-12-19T10:00:00Z', '2026-12-19T11:00:00Z', $2)", [ORG_A, U.advisor1A, C.a1]);
  await db.query("INSERT INTO client_tasks (organization_id, client_id, assigned_to, task_type, title, due_at) VALUES ($1, $2, $3, 'call', 'Richiamare', '2026-12-01')", [ORG_A, C.a1, U.advisor1A]);
});
afterAll(async () => db.close());

describe("rule-based insights", () => {
  it("finds changed documents for held products, maturities, appointments, overdue tasks and idle cash, with sources", async () => {
    const r = await withTenant(db, a1, (d) => advisorInsights(d, { ecbRate: 2.75, now: NOW }), { readOnly: true });
    const by = Object.fromEntries(r.map((x) => [x.rule, x]));
    expect(by.kid_changed).toMatchObject({ count: 1, href: "/novita" });
    expect(by.kid_changed!.title).toContain("KID Fondo Demo");
    expect(by.maturity).toMatchObject({ count: 1 }); // only the latest portfolio counts
    expect(by.maturity!.detail).toContain("10.000");
    expect(by.appointment).toMatchObject({ count: 1 });
    expect(by.overdue).toMatchObject({ count: 1 });
    expect(by.cash!.detail).toContain("2,75%"); // 30.000 of 80.000 = 37.5%
    expect(by.no_contact!.count).toBeGreaterThanOrEqual(1);
    for (const x of r) expect(x.source.length).toBeGreaterThan(3);
    expect(JSON.stringify(r)).not.toMatch(/consigli|acquist|vend/i); // prompts, never product advice
  });
  it("warns when the online daily update has stopped", async () => {
    const r = await withTenant(db, a2, (d) => advisorInsights(d, { now: NOW, lastSyncAt: "2026-12-10T04:00:00Z" }), { readOnly: true });
    expect(r[0]).toMatchObject({ rule: "sync_stalled" });
    const ok = await withTenant(db, a2, (d) => advisorInsights(d, { now: NOW, lastSyncAt: "2026-12-17T04:00:00Z" }), { readOnly: true });
    expect(ok.map((x) => x.rule)).not.toContain("sync_stalled");
  });
  it("only uses data the user may see", async () => {
    const r2 = await withTenant(db, a2, (d) => advisorInsights(d, { now: NOW }), { readOnly: true });
    expect(r2.map((x) => x.rule)).not.toContain("kid_changed");
    expect(r2.map((x) => x.rule)).not.toContain("appointment");
    const rb = await withTenant(db, b, (d) => advisorInsights(d, { now: NOW }), { readOnly: true });
    expect(rb.map((x) => x.rule)).not.toContain("cash");
  });
});
