import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const DATA_DIR = resolve(import.meta.dirname, "../../../.data");

/** Command-line scripts must never open the embedded database while the web server holds it (corruption). */
export function assertServerStopped(): void {
  const f = resolve(DATA_DIR, "server.pid");
  if (!existsSync(f)) return;
  const pid = Number(readFileSync(f, "utf8"));
  try {
    if (pid > 0) process.kill(pid, 0);
  } catch {
    return; // stale file: that process is gone
  }
  console.error(`L'app è accesa (processo ${pid}): fermala prima di usare questo comando.`);
  process.exit(1);
}
