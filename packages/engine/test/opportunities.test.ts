import { describe, expect, it } from "vitest";
import { matchClients, type OppClient, type OppProduct } from "../src/index.ts";

const product: OppProduct = { id: "p", name: "Fondo Demo", category: "fondi", holdingYears: { value: 5, source: "kid.pdf, pag. 2" }, sri: { value: 4, source: "kid.pdf, pag. 2" } };
const client = (id: string, name: string, declared: OppClient["declared"]): OppClient => ({ id, name, declared });
const decl = (h: number, goal = "capitale", wrapper: "taxable" | "pension" = "taxable") => ({ horizonYears: h, goal, wrapper, finalizedAt: "2026-12-01T10:00:00Z", sessionTitle: "Revisione" });

describe("opportunities", () => {
  it("matches only on declared data compatible with verified facts, with reasons, data used, missing info and limits", () => {
    const m = matchClients(product, [client("1", "Zeta", decl(10)), client("2", "Alfa", decl(3)), client("3", "Beta", null), client("4", "Gamma", decl(5))]);
    expect(m.map((x) => x.clientName)).toEqual(["Gamma", "Zeta"]); // alphabetical, no ranking; short horizon and no data excluded
    expect(m[0]!.reasons[0]).toMatch(/5 anni.*5 anni/);
    expect(m[0]!.dataUsed.join(" ")).toContain("kid.pdf, pag. 2");
    expect(m[0]!.missing.join(" ")).toMatch(/tolleranza al rischio/);
    expect(m[0]!.limits.join(" ")).toMatch(/adeguatezza/);
  });
  it("without a verified holding period there is no horizon reason, and it is listed as missing", () => {
    const p = { ...product, holdingYears: null, sri: null };
    expect(matchClients(p, [client("1", "A", decl(10))])).toEqual([]);
    const pension = { ...p, category: "previdenza" };
    const m = matchClients(pension, [client("1", "A", decl(20, "pensione"))]);
    expect(m[0]!.reasons).toEqual(["Obiettivo previdenziale dichiarato e prodotto della categoria previdenza"]);
    expect(m[0]!.missing).toEqual(expect.arrayContaining(["Periodo di detenzione raccomandato del prodotto non verificato", "Indicatore di rischio (SRI) del prodotto non verificato"]));
  });
});
