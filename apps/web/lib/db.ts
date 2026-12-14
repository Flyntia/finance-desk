import "server-only";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { migrate, type SqlClient } from "@finance-desk/db";

// Application data access. With DATABASE_URL: a pooled connection per unit of work.
// Without it (development): the local embedded database, with units of work serialised so that
// concurrent requests never interleave inside the same transaction.
// One embedded database per server PROCESS: Next.js may load this module more than once (pages, route handlers,
// instrumentation), and two PGlite instances on the same folder corrupt it. So the instance and its queue live on
// globalThis, shared by every copy of the module.
const g = globalThis as unknown as { __fdLite?: Promise<SqlClient>; __fdChain?: Promise<unknown>; __fdPool?: pg.Pool };

function getLite(): Promise<SqlClient> {
  g.__fdLite ??= (async () => {
    const dir = resolve(process.cwd(), "../../.data/pglite");
    mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir) as unknown as SqlClient;
    // Tells the command-line scripts that the server holds the database (they refuse to open it meanwhile).
    writeFileSync(resolve(dir, "../server.pid"), String(process.pid));
    await migrate(db);
    return db;
  })();
  return g.__fdLite;
}

export async function withDb<T>(fn: (db: SqlClient) => Promise<T>): Promise<T> {
  if (process.env.DATABASE_URL) {
    g.__fdPool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    const c = await g.__fdPool.connect();
    try {
      return await fn({
        query: async <R,>(sql: string, params?: unknown[]) => (await c.query(sql, params)) as unknown as { rows: R[] },
        exec: (sql: string) => c.query(sql),
      });
    } finally {
      c.release();
    }
  }
  const db = await getLite();
  const run = (g.__fdChain ?? Promise.resolve()).then(() => fn(db));
  g.__fdChain = run.catch(() => undefined);
  return run;
}
