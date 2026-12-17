import { describe, expect, it } from "vitest";
import { fetchMarkets, parseEcbCsv } from "../src/index.ts";

const CSV = "KEY,FREQ,TIME_PERIOD,OBS_VALUE\nX,M,2026-10,4.4\nX,M,2026-11,4.497\n";
describe("ECB market data", () => {
  it("reads the last observations", () => {
    expect(parseEcbCsv(CSV)).toEqual([{ period: "2026-10", value: 4.4 }, { period: "2026-11", value: 4.497 }]);
    expect(parseEcbCsv("errore")).toEqual([]);
  });
  it("a series that fails is missing, the others are shown", async () => {
    const f = (async (u: string) => String(u).includes("EXR") ? new Response("no", { status: 503 }) : new Response(CSV)) as typeof fetch;
    const r = await fetchMarkets({ fetch: f });
    expect(r.values.btp10?.last).toEqual({ period: "2026-11", value: 4.497 });
    expect(r.values.btp10?.previous?.value).toBe(4.4);
    expect(r.values.eurusd).toBeUndefined();
    expect(r.errors.some((e) => e.includes("dollaro"))).toBe(true);
  });
});
