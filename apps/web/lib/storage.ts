import "server-only";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";
import { getStoredFile, putStoredFile } from "@finance-desk/db";
import { withDb } from "./db";

// Files: on the local disk under .data/files (never committed); online (DATABASE_URL set) inside the database,
// table stored_files, readable only by the server.
const ROOT = resolve(process.cwd(), "../../.data/files");
const KEY_RE = /^[0-9a-f-]{36}\/[0-9a-f]{64}\.(pdf|png|jpg)$/;

export function storageKeyFor(orgId: string, sha256: string, ext: "pdf" | "png" | "jpg" = "pdf"): string {
  const key = `${orgId}/${sha256}.${ext}`;
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  return key;
}

export async function saveFile(key: string, data: Uint8Array): Promise<void> {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  if (process.env.DATABASE_URL) return withDb((db) => putStoredFile(db, key, data));
  const path = join(ROOT, key);
  await mkdir(resolve(path, ".."), { recursive: true });
  try {
    await access(path);
    return; // content-addressed: same key = same bytes
  } catch {
    await writeFile(path, data, { flag: "wx" });
  }
}

export async function loadFile(key: string): Promise<Buffer> {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  if (process.env.DATABASE_URL) {
    const b = await withDb((db) => getStoredFile(db, key));
    if (!b) throw new Error("file not found");
    return b;
  }
  return readFile(join(ROOT, key));
}
