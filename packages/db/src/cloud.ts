import type { SqlClient } from "./index.ts";

// Online deployment helpers: files inside the database and shared status. Called with the server's own connection
// (owner of the database), never inside withTenant.
const KEY_RE = /^[0-9a-f-]{36}\/[0-9a-f]{64}\.(pdf|png|jpg)$/;

export async function putStoredFile(db: SqlClient, key: string, bytes: Uint8Array): Promise<void> {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  await db.query("INSERT INTO stored_files (key, bytes) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [key, Buffer.from(bytes)]);
}
export async function getStoredFile(db: SqlClient, key: string): Promise<Buffer | null> {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  const r = (await db.query<{ bytes: Uint8Array }>("SELECT bytes FROM stored_files WHERE key = $1", [key])).rows[0];
  return r ? Buffer.from(r.bytes) : null;
}

export type StatusKey = "markets" | "sync";
export async function setStatus(db: SqlClient, key: StatusKey, data: unknown): Promise<void> {
  await db.query(`INSERT INTO app_status (key, data, updated_at) VALUES ($1, $2::jsonb, now())
                  ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [key, JSON.stringify(data)]);
}
export async function getStatus<T>(db: SqlClient, key: StatusKey): Promise<{ data: T; updatedAt: string } | null> {
  const r = (await db.query<{ data: T; updated_at: string }>("SELECT data, updated_at::text FROM app_status WHERE key = $1", [key])).rows[0];
  return r ? { data: r.data, updatedAt: r.updated_at } : null;
}
