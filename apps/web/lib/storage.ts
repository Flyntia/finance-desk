import "server-only";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";

// Development storage: files on the local disk under .data/files (never committed).
// Production will use Supabase Storage (private bucket) behind the same two functions.
const ROOT = resolve(process.cwd(), "../../.data/files");
const KEY_RE = /^[0-9a-f-]{36}\/[0-9a-f]{64}\.(pdf|png|jpg)$/;

export function storageKeyFor(orgId: string, sha256: string, ext: "pdf" | "png" | "jpg" = "pdf"): string {
  const key = `${orgId}/${sha256}.${ext}`;
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  return key;
}

export async function saveFile(key: string, data: Uint8Array): Promise<void> {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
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
  return readFile(join(ROOT, key));
}
