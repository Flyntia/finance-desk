// Usage: node --experimental-strip-types src/cli.ts <migrate|reset>
// Without DATABASE_URL it uses a local embedded PostgreSQL (PGlite) stored in ./.data/pglite.
// `reset` is refused on anything but the local embedded database.
import { mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { migrate, seedDemo, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const LOCAL_DIR = resolve(import.meta.dirname, "../../../.data/pglite");
const cmd = process.argv[2];
const url = process.env.DATABASE_URL;

async function open(): Promise<{ db: SqlClient; close: () => Promise<void> }> {
  if (url) {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    const db: SqlClient = {
      query: async <T,>(sql: string, params?: unknown[]) => (await client.query(sql, params)) as unknown as { rows: T[] },
      exec: (sql) => client.query(sql),
    };
    return { db, close: () => client.end() };
  }
  mkdirSync(LOCAL_DIR, { recursive: true });
  const lite = new PGlite(LOCAL_DIR);
  return { db: lite as unknown as SqlClient, close: () => lite.close() };
}

if (cmd === "reset") {
  if (url) {
    console.error("db:reset works only on the local embedded database. Unset DATABASE_URL.");
    process.exit(1);
  }
  rmSync(LOCAL_DIR, { recursive: true, force: true });
}
if (cmd !== "migrate" && cmd !== "reset") {
  console.error("Usage: cli.ts <migrate|reset>");
  process.exit(1);
}

const { db, close } = await open();
try {
  const applied = await migrate(db);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database already up to date.");
  if (cmd === "reset") {
    await seedDemo(db);
    console.log("Synthetic demo data loaded (no real client data).");
  }
} finally {
  await close();
}
