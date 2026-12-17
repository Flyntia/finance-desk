import "server-only";
import { runFullSync } from "@finance-desk/db";
import { withDb } from "./db";
import { saveFile, storageKeyFor } from "./storage";
import { extractPdf, readFundReport } from "./worker";

/** Automatic update of public sources inside the local server. Online, the same routine runs once a day as a
 * scheduled job (scripts/daily-sync.ts), because the web functions have no worker and short time limits. */
export async function runSourceSync(): Promise<void> {
  const g = globalThis as unknown as { __fdSearch?: number };
  const search = !g.__fdSearch || Date.now() - g.__fdSearch > 20 * 60 * 60 * 1000;
  if (search) g.__fdSearch = Date.now();
  const s = await runFullSync({ withDb, saveFile, storageKeyFor, extractPdf, readFundReport, log: (m) => console.warn("[sync]", m) },
    { searchKids: search, searchFunds: search, markets: false });
  console.log(`[sync] fonti controllate ${s.sources}, cambiate ${s.changed}, relazioni fondi ${s.fundReports}`);
}
