import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyzePortfolio } from "@finance-desk/engine";
import { deletePortfolio, getPortfolio, importPortfolio, listPortfolios, parseAmount, parsePortfolioCsv, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { buildCatalog } from "./catalog-fixture.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const adv1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const adv2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const viewer: TenantIdentity = { userId: U.viewerA, organizationId: ORG_A, role: "viewer" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
const as = <T,>(who: TenantIdentity, fn: (d: SqlClient) => Promise<T>) => withTenant(db, who, fn);

const CSV = `Descrizione;ISIN;Controvalore;Tipologia;Divisa;Scadenza
Fondo Demo Azionario Globale;XS0000000009;60.000,00;Azionario;EUR;
BTP demo 2027;IT0000000001;30.000,00;Obbligazioni;EUR;01/06/2027
Conto deposito;;10.000;Liquidità;€;
Riga rotta;;abc;;;
Titolo USA;US0378331005;1,234.50;Azioni;USD;31/02/2027`;

beforeAll(async () => { db = await freshDb(); await buildCatalog(db); });
afterAll(async () => db.close());

describe("portfolio CSV", () => {
  it("parses Italian and international amounts", () => {
    expect([parseAmount("60.000,00"), parseAmount("1,234.50"), parseAmount("10.000"), parseAmount("1234,5"), parseAmount("€ 1.000"), parseAmount("abc")])
      .toEqual([60000, 1234.5, 10000, 1234.5, 1000, null]);
  });
  it("guesses columns, validates rows, keeps warnings, honours a manual mapping", () => {
    const r = parsePortfolioCsv(CSV);
    expect(r.mapping).toEqual({ name: 0, isin: 1, marketValue: 2, assetClass: 3, currency: 4, maturity: 5 });
    expect(r.rows.map((x) => x.errors.length ? "ko" : "ok")).toEqual(["ok", "ok", "ok", "ko", "ko"]);
    expect(r.rows[1]!.warnings).toContain("ISIN non valido: ignorato");
    expect(r.rows[1]).toMatchObject({ assetClass: "bond", maturity: "2027-06-01" });
    expect(r.rows[2]).toMatchObject({ currency: "EUR", assetClass: "cash", marketValue: 10000 });
    expect(r.rows[4]!.errors).toContain("scadenza non valida");
    expect(parsePortfolioCsv("a;b\nx;1", { name: 0 }).error).toMatch(/Controvalore/);
    expect(parsePortfolioCsv("a;b\nx;1", { name: 0, marketValue: 1 }).rows[0]).toMatchObject({ name: "x", marketValue: 1 });
  });
});

describe("portfolios in the database", () => {
  let pid = "";
  it("the advisor imports for an own client; costs link by ISIN to verified facts with source", async () => {
    const { rows } = parsePortfolioCsv(CSV);
    const r = await as(adv1, (d) => importPortfolio(d, { clientId: C.a1, name: "Dossier titoli demo", asOf: "2026-12-01", filename: "estratto.csv", rows }));
    expect(r.imported).toBe(3);
    pid = r.id;
    const p = (await as(adv1, (d) => getPortfolio(d, pid)))!;
    expect(p.holdings[0]!.ongoingCost).toEqual({ pct: 1.85, source: "kid-1.pdf, pag. 3" });
    expect(p.holdings[0]!.productName).toBeTruthy();
    const a = analyzePortfolio(p.holdings, p.asOf);
    expect(a.value.total).toBe(100000);
    expect(a.value.cost).toMatchObject({ weightedPct: 1.85, coveredPct: 60 });
    expect(a.value.maturities).toEqual([{ name: "BTP demo 2027", date: "2027-06-01", value: 30000 }]);
    expect(await as(adv1, (d) => listPortfolios(d, C.a1))).toMatchObject([{ id: pid, total: 100000, positions: 3 }]);
  });
  it("other advisors, viewers and other firms cannot write; only allowed readers see it", async () => {
    const { rows } = parsePortfolioCsv(CSV);
    await expect(as(adv2, (d) => importPortfolio(d, { clientId: C.a1, name: "x x", asOf: "2026-12-01", filename: null, rows }))).rejects.toThrow(/row-level security/);
    await expect(as(viewer, (d) => importPortfolio(d, { clientId: C.a1, name: "x x", asOf: "2026-12-01", filename: null, rows }))).rejects.toThrow(/row-level security/);
    expect(await as(adv2, (d) => getPortfolio(d, pid))).toBeNull();
    expect(await as(ownerB, (d) => getPortfolio(d, pid))).toBeNull();
    expect((await as(viewer, (d) => getPortfolio(d, pid)))?.holdings).toHaveLength(3);
    // holdings cannot be appended to someone else's (or an old) portfolio
    await expect(as(owner, (d) => d.query("INSERT INTO portfolio_holdings (organization_id, portfolio_id, line, name, market_value) VALUES (app_current_org_id(), $1, 99, 'x', 1)", [pid]))).rejects.toThrow(/row-level security/);
    await expect(as(adv1, (d) => d.query("UPDATE portfolio_holdings SET market_value = 0"))).rejects.toThrow(/permission denied/);
  });
  it("delete is limited to writers and audited", async () => {
    expect(await as(adv2, (d) => deletePortfolio(d, pid))).toBe(false);
    expect(await as(adv1, (d) => deletePortfolio(d, pid))).toBe(true);
    const n = await as(owner, async (d) => (await d.query<{ action: string }>("SELECT action FROM audit_events WHERE action LIKE 'portfolio.%' ORDER BY created_at")).rows.map((x) => x.action));
    expect(n).toEqual(["portfolio.imported", "portfolio.deleted"]);
  });
});
