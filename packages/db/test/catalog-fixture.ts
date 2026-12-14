import { createProduct, getDocument, ingestProductDocument, withTenant, type ExtractionResult, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, U } from "./fixtures.ts";

export const analyst: TenantIdentity = { userId: U.analystA, organizationId: ORG_A, role: "analyst" };
export const advisor: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };

type F = [key: string, value: number | string, unit: string, page: number, verify: boolean];
const ex = (sha: string, facts: F[]): ExtractionResult => ({
  sha256: sha.repeat(64), size: 1000, page_count: 3, method: "kid-regex-v1",
  pages: [{ page: 1, text: "p1" }, { page: 2, text: "p2" }, { page: 3, text: "p3" }],
  facts: facts.map(([key, value, unit, page]) => ({ key, value, unit, page, snippet: `${key}: ${value}`, method: "kid-regex-v1" })),
});

/** Three synthetic products. Only facts marked `verify` are confirmed by the analyst. */
export async function buildCatalog(db: SqlClient) {
  const specs: { name: string; issuer: string; category: string; sha: string; facts: F[] }[] = [
    { name: "Fondo Demo Azionario Globale", issuer: "Emittente Fittizio Spa", category: "fondi", sha: "1", facts: [
      ["isin", "XS0000000009", "codice", 1, true], ["sri", 4, "1-7", 2, true], ["ongoing_costs_pct", 1.85, "%", 3, true],
      ["entry_costs_pct", 3, "%", 3, true], ["recommended_holding_years", 5, "anni", 2, true]] },
    { name: "Fondo Demo Obbligazionario Breve", issuer: "Emittente Fittizio Spa", category: "fondi", sha: "2", facts: [
      ["sri", 2, "1-7", 2, true], ["ongoing_costs_pct", 0.9, "%", 3, true], ["entry_costs_pct", 1, "%", 3, false],
      ["recommended_holding_years", 2, "anni", 2, true]] },
    { name: "Polizza Demo Multiramo", issuer: "Compagnia Inventata Spa", category: "polizze", sha: "3", facts: [
      ["sri", 3, "1-7", 2, false], ["ongoing_costs_pct", 2.4, "%", 3, true], ["recommended_holding_years", 8, "anni", 2, true]] },
  ];
  const ids: Record<string, string> = {};
  for (const s of specs) {
    const pid = await withTenant(db, analyst, (d) => createProduct(d, s.name, s.issuer, s.category));
    const { documentId } = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: pid, filename: `kid-${s.sha}.pdf`, storageKey: `k/${s.sha}`, extraction: ex(s.sha, s.facts) }));
    await withTenant(db, analyst, async (d) => {
      const doc = (await getDocument(d, documentId))!;
      for (const [key, , , , verify] of s.facts) if (verify) await d.query("SELECT app_review_fact($1, 'verify', NULL, NULL)", [doc.facts.find((f) => f.key === key)!.id]);
    });
    ids[s.sha] = pid;
  }
  return { global: ids["1"]!, bond: ids["2"]!, policy: ids["3"]! };
}
