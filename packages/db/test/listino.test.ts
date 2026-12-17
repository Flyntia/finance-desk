import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findFundReports, fundList, mainClass, saveFundReport, unreadFundReports, withTenant, type ParsedReport, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const adv: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const ownerA: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
const R1 = "https://gestore.example/site/home/LUX_IM_AUDFS_ITA_ITA_20251231.html";
const report = (navs: { date: string; nav: number }[]): ParsedReport => ({
  sha256: "a".repeat(64),
  classes: [
    { fund: "LUX IM – Fondo Finto", share_class: "A - EUR - Capitalizzazione", currency: "EUR", hedged: false, accumulating: true, isin: "LU0000000001", navs },
    { fund: "LUX IM – Fondo Finto", share_class: "Dl - EUR - Capitalizzazione", currency: "EUR", hedged: false, accumulating: true, isin: null, navs },
  ],
});

beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("fund price list", () => {
  it("finds the official reports on the management company's page, honouring robots.txt", async () => {
    const page = `<a href="/site/home/LUX_IM_AUDFS_ITA_ITA_20251231.html">Relazione</a><a href="/site/home/LUXIM_SEMIA_IT_IT_20260630.html">Semestrale</a><a href="/site/home/altro.html">x</a>`;
    const ok = (async (u: string) => String(u).endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(page)) as typeof fetch;
    const r = await findFundReports({ fetch: ok });
    expect(r.urls).toEqual(["https://www.bgfml.lu/site/home/LUX_IM_AUDFS_ITA_ITA_20251231.html", "https://www.bgfml.lu/site/home/LUXIM_SEMIA_IT_IT_20260630.html"]);
    const blocked = (async (u: string) => String(u).endsWith("/robots.txt")
      ? new Response("User-agent: *\nDisallow: /site/", { headers: { "content-type": "text/plain" } }) : new Response(page)) as typeof fetch;
    expect((await findFundReports({ fetch: blocked })).urls).toEqual([]);
  });

  it("stores each report once and shows it only to the same firm, read-only", async () => {
    expect(await unreadFundReports(db, ORG_A, [R1])).toEqual([R1]);
    await saveFundReport(db, ORG_A, R1, report([{ date: "2024-12-31", nav: 100 }, { date: "2025-12-31", nav: 110 }]));
    expect(await unreadFundReports(db, ORG_A, [R1])).toEqual([]);
    await saveFundReport(db, ORG_A, "https://gestore.example/semestrale", report([{ date: "2025-12-31", nav: 110 }, { date: "2026-06-30", nav: 115 }]));
    const list = await withTenant(db, adv, (d) => fundList(d), { readOnly: true });
    expect(list).toHaveLength(1);
    expect(mainClass(list[0]!).shareClass).toBe("Dl - EUR - Capitalizzazione");
    expect(list[0]!.classes[0]!.navs.map((n) => n.date)).toEqual(["2024-12-31", "2025-12-31", "2026-06-30"]);
    expect(list[0]!.classes[0]!.isin).toBe("LU0000000001");
    expect(await withTenant(db, ownerB, (d) => fundList(d), { readOnly: true })).toEqual([]);
    await expect(withTenant(db, ownerA, (d) => d.query("UPDATE fund_navs SET nav = 1"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db, ownerA, (d) => d.query("DELETE FROM fund_reports"))).rejects.toThrow(/permission denied/);
  });
});
