import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Minimal query interface shared by PGlite (local/tests) and node-postgres (real databases). */
export interface SqlClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = resolve(here, "../../../db/migrations");
export const SEED_FILE = resolve(here, "../../../db/seed/demo_seed.sql");

export interface Migration {
  version: string;
  file: string;
  sql: string;
  checksum: string;
}

export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((file) => {
      const sql = readFileSync(join(dir, file), "utf8");
      return {
        version: file.slice(0, 4),
        file,
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    });
}

/**
 * Applies pending migrations in order, each in its own transaction.
 * Refuses to continue if an already-applied migration file was modified afterwards.
 */
export async function migrate(db: SqlClient, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    file TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const { rows } = await db.query<{ version: string; checksum: string }>(
    "SELECT version, checksum FROM schema_migrations",
  );
  const applied = new Map(rows.map((r) => [r.version, r.checksum]));
  const done: string[] = [];
  for (const m of loadMigrations(dir)) {
    const prev = applied.get(m.version);
    if (prev) {
      if (prev !== m.checksum) {
        throw new Error(`Migration ${m.file} was modified after being applied (checksum mismatch).`);
      }
      continue;
    }
    await db.exec("BEGIN");
    try {
      await db.exec(m.sql);
      await db.query("INSERT INTO schema_migrations (version, file, checksum) VALUES ($1, $2, $3)", [
        m.version,
        m.file,
        m.checksum,
      ]);
      await db.exec("COMMIT");
    } catch (err) {
      await db.exec("ROLLBACK");
      throw new Error(`Migration ${m.file} failed: ${(err as Error).message}`, { cause: err });
    }
    done.push(m.file);
  }
  return done;
}

export async function seedDemo(db: SqlClient, file = SEED_FILE): Promise<void> {
  await db.exec(readFileSync(file, "utf8"));
}

/**
 * Runs `fn` as the application role with a verified identity, inside one transaction,
 * exactly as the backend must do. Rolls back at the end unless `commit` is true.
 */
export async function asUser<T>(
  db: SqlClient,
  identity: { userId: string; organizationId: string },
  fn: (db: SqlClient) => Promise<T>,
  opts: { commit?: boolean } = {},
): Promise<T> {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('app.user_id', $1, true), set_config('app.organization_id', $2, true)", [
      identity.userId,
      identity.organizationId,
    ]);
    await db.exec("SET LOCAL ROLE finance_desk_app");
    const result = await fn(db);
    await db.exec(opts.commit ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (err) {
    await db.exec("ROLLBACK");
    throw err;
  }
}
export * from "./tenant.ts";
export * from "./access.ts";
export * from "./team.ts";
export * from "./documents.ts";
export * from "./catalog.ts";
export * from "./academy.ts";
export * from "./crm.ts";
export * from "./advisory.ts";
export * from "./opportunities.ts";
export * from "./ai.ts";
export * from "./portfolio.ts";
export * from "./calendar.ts";
export * from "./legacy.ts";
export * from "./search.ts";
export * from "./sources.ts";
export * from "./textdiff.ts";
export * from "./radar.ts";
export * from "./summary.ts";
export * from "./kid-finder.ts";
export * from "./doctype.ts";
export * from "./range-bg.ts";
export * from "./listino.ts";
export * from "./markets.ts";
export * from "./advisor.ts";
export * from "./invitations.ts";
export * from "./chat.ts";
export * from "./insights.ts";
export * from "./cloud.ts";
export * from "./sync-run.ts";
