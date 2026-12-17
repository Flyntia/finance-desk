// Starts the automatic update of public product sources when the server starts (same process and same database
// instance as the app: see lib/db.ts). Disable with FINANCE_DESK_SYNC=off.
export async function register() {
  // Online (Vercel) the update runs as a daily scheduled job instead (scripts/daily-sync.ts).
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.FINANCE_DESK_SYNC === "off" || process.env.VERCEL) return;
  const g = globalThis as unknown as { __fdSyncTimer?: boolean };
  if (g.__fdSyncTimer) return;
  g.__fdSyncTimer = true;
  const { runSourceSync } = await import("./lib/sync");
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runSourceSync(); } catch (e) { console.error("[sync fonti]", (e as Error).message); } finally { running = false; }
  };
  // Market data (ECB) are read in the background at start, so the Mercati page has them ready.
  const { refreshMarkets } = await import("./lib/markets");
  setTimeout(() => void refreshMarkets(), 5_000);
  setTimeout(tick, 20_000);
  setInterval(tick, 6 * 60 * 60 * 1000);
}
