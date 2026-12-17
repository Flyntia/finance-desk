import { SYNC_UA } from "./sources.ts";

/** Public ECB statistics (data-api.ecb.europa.eu): free reuse with the source cited. */
export const ECB_SERIES = {
  dfr: { key: "FM/B.U2.EUR.4F.KR.DFR.LEV", label: "Tasso sui depositi BCE", unit: "%" },
  y1: { key: "YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_1Y", label: "Titoli di Stato area euro (AAA) a 1 anno", unit: "%" },
  btp10: { key: "IRS/M.IT.L.L40.CI.0000.EUR.N.Z", label: "BTP 10 anni (media del mese)", unit: "%" },
  bund10: { key: "IRS/M.DE.L.L40.CI.0000.EUR.N.Z", label: "Bund tedesco 10 anni (media del mese)", unit: "%" },
  eurusd: { key: "EXR/D.USD.EUR.SP00.A", label: "Euro / dollaro (cambio di riferimento BCE)", unit: "" },
  hicpIt: { key: "ICP/M.IT.N.000000.4.ANR", label: "Inflazione Italia (annua)", unit: "%" },
  hicpEa: { key: "ICP/M.U2.N.000000.4.ANR", label: "Inflazione area euro (annua)", unit: "%" },
} as const;
export type SeriesId = keyof typeof ECB_SERIES;
export interface Observation { period: string; value: number }
export interface SeriesValue { id: SeriesId; label: string; unit: string; last: Observation; previous: Observation | null; source: string }

/** Last two observations of an ECB CSV answer (TIME_PERIOD, OBS_VALUE columns). */
export function parseEcbCsv(csv: string): Observation[] {
  const lines = csv.trim().split(/\r?\n/);
  const head = (lines.shift() ?? "").split(",");
  const t = head.indexOf("TIME_PERIOD"), v = head.indexOf("OBS_VALUE");
  if (t < 0 || v < 0) return [];
  return lines.map((l) => l.split(",")).map((c) => ({ period: c[t]!, value: Number(c[v]) }))
    .filter((o) => /^\d{4}-\d{2}(-\d{2})?$/.test(o.period) && Number.isFinite(o.value)).sort((a, b) => a.period.localeCompare(b.period));
}

/** Reads every series; one that does not answer is simply missing (the page says so). */
export async function fetchMarkets(deps: { fetch: typeof fetch }): Promise<{ values: Partial<Record<SeriesId, SeriesValue>>; errors: string[] }> {
  const values: Partial<Record<SeriesId, SeriesValue>> = {}, errors: string[] = [];
  // One request at a time: the ECB service is slow under parallel load.
  for (const id of Object.keys(ECB_SERIES) as SeriesId[]) await (async () => {
    const s = ECB_SERIES[id];
    const url = `https://data-api.ecb.europa.eu/service/data/${s.key}?lastNObservations=2&detail=dataonly`;
    try {
      const res = await deps.fetch(url, { headers: { accept: "text/csv", "user-agent": SYNC_UA }, signal: AbortSignal.timeout(45000) });
      if (!res.ok) { errors.push(`${s.label}: ${res.status}`); return; }
      const obs = parseEcbCsv(await res.text());
      const last = obs[obs.length - 1];
      if (!last) { errors.push(`${s.label}: nessun dato`); return; }
      values[id] = { id, label: s.label, unit: s.unit, last, previous: obs[obs.length - 2] ?? null, source: `https://data.ecb.europa.eu/data/datasets/${s.key.split("/")[0]}/${s.key.replace("/", ".")}` };
    } catch (e) { errors.push(`${s.label}: ${(e as Error).name}`); }
  })();
  return { values, errors };
}
