/**
 * Encrypted backup of the local installation (embedded database + archived files) and verified restore.
 * Format: "FDBK1\n" | salt(16) | iv(12) | tag(16) | AES-256-GCM( gzip( len(4) | manifest JSON | db tar | files... ) )
 * Key: scrypt(passphrase, salt). Any change to the file makes decryption fail (GCM authentication).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";

const MAGIC = Buffer.from("FDBK1\n");
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const MIN_PASSPHRASE = 16;

export interface BackupManifest {
  version: 1;
  createdAt: string;
  migrations: string[];
  counts: Record<string, number>;
  db: { size: number; sha256: string };
  files: { path: string; size: number; sha256: string }[];
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const key = (pass: string, salt: Buffer) => {
  if (pass.length < MIN_PASSPHRASE) throw new RangeError(`La passphrase deve avere almeno ${MIN_PASSPHRASE} caratteri.`);
  return scryptSync(pass, salt, 32, SCRYPT);
};

/** Row count of every table in the public schema (run as the database owner: RLS does not hide rows). */
export async function tableCounts(db: PGlite): Promise<{ counts: Record<string, number>; migrations: string[] }> {
  const t = await db.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
  const counts: Record<string, number> = {};
  for (const { tablename } of t.rows) {
    counts[tablename] = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${tablename.replace(/"/g, '""')}"`)).rows[0]!.n;
  }
  const has = t.rows.some((r) => r.tablename === "schema_migrations");
  const migrations = has ? (await db.query<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version")).rows.map((r) => r.version) : [];
  return { counts, migrations };
}

function listFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else out.push(p); } };
  walk(root);
  return out.sort();
}

export async function createBackup(db: PGlite, filesDir: string, passphrase: string): Promise<{ bytes: Buffer; manifest: BackupManifest }> {
  const salt = randomBytes(16), iv = randomBytes(12);
  const k = key(passphrase, salt);
  const { counts, migrations } = await tableCounts(db);
  const dbTar = Buffer.from(await (await db.dumpDataDir("none")).arrayBuffer());
  const files = listFiles(filesDir).map((p) => ({ rel: relative(filesDir, p).split(sep).join("/"), data: readFileSync(p) }));
  const manifest: BackupManifest = {
    version: 1, createdAt: new Date().toISOString(), migrations, counts,
    db: { size: dbTar.length, sha256: sha(dbTar) },
    files: files.map((f) => ({ path: f.rel, size: f.data.length, sha256: sha(f.data) })),
  };
  const m = Buffer.from(JSON.stringify(manifest));
  const len = Buffer.alloc(4); len.writeUInt32BE(m.length);
  const plain = gzipSync(Buffer.concat([len, m, dbTar, ...files.map((f) => f.data)]));
  const c = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain), c.final()]);
  return { bytes: Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]), manifest };
}

export function openBackup(bytes: Buffer, passphrase: string): { manifest: BackupManifest; dbTar: Buffer; files: { path: string; data: Buffer }[] } {
  if (bytes.length < MAGIC.length + 44 || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Non è un backup Finance Desk.");
  let o = MAGIC.length;
  const salt = bytes.subarray(o, o += 16), iv = bytes.subarray(o, o += 12), tag = bytes.subarray(o, o += 16);
  const d = createDecipheriv("aes-256-gcm", key(passphrase, salt), iv);
  d.setAuthTag(tag);
  let plain: Buffer;
  try { plain = gunzipSync(Buffer.concat([d.update(bytes.subarray(o)), d.final()])); }
  catch { throw new Error("Backup non leggibile: passphrase errata o file alterato."); }
  const mlen = plain.readUInt32BE(0);
  const manifest = JSON.parse(plain.subarray(4, 4 + mlen).toString()) as BackupManifest;
  let p = 4 + mlen;
  const dbTar = plain.subarray(p, p += manifest.db.size);
  if (sha(dbTar) !== manifest.db.sha256) throw new Error("Impronta del database non corrispondente.");
  const files = manifest.files.map((f) => {
    const data = plain.subarray(p, p += f.size);
    if (sha(data) !== f.sha256) throw new Error(`Impronta non corrispondente: ${f.path}`);
    if (f.path.includes("..") || f.path.startsWith("/")) throw new Error(`Percorso non valido: ${f.path}`);
    return { path: f.path, data };
  });
  return { manifest, dbTar, files };
}

export interface RestoreReport { ok: boolean; tables: number; rows: number; files: number; mismatches: string[]; manifest: BackupManifest }

/** Restores into EMPTY directories and checks every table count, the migration list and every file fingerprint. */
export async function restoreBackup(bytes: Buffer, passphrase: string, target: { dbDir: string; filesDir: string }): Promise<RestoreReport> {
  const { manifest, dbTar, files } = openBackup(bytes, passphrase);
  for (const dir of [target.dbDir, target.filesDir]) {
    if (existsSync(dir) && readdirSync(dir).length) throw new Error(`La cartella di destinazione non è vuota: ${dir}`);
  }
  mkdirSync(target.filesDir, { recursive: true });
  for (const f of files) {
    const out = join(target.filesDir, ...f.path.split("/"));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, f.data, { flag: "wx" });
  }
  mkdirSync(target.dbDir, { recursive: true });
  const db = new PGlite(target.dbDir, { loadDataDir: new Blob([new Uint8Array(dbTar)]) });
  const mismatches: string[] = [];
  try {
    const { counts, migrations } = await tableCounts(db);
    for (const [t, n] of Object.entries(manifest.counts)) if (counts[t] !== n) mismatches.push(`${t}: attese ${n} righe, trovate ${counts[t] ?? "nessuna tabella"}`);
    for (const t of Object.keys(counts)) if (!(t in manifest.counts)) mismatches.push(`tabella in più: ${t}`);
    if (migrations.join() !== manifest.migrations.join()) mismatches.push("elenco delle migrazioni diverso");
  } finally {
    await db.close();
  }
  for (const f of manifest.files) {
    const data = readFileSync(join(target.filesDir, ...f.path.split("/")));
    if (sha(data) !== f.sha256) mismatches.push(`file diverso: ${f.path}`);
  }
  return { ok: mismatches.length === 0, tables: Object.keys(manifest.counts).length, rows: Object.values(manifest.counts).reduce((a, b) => a + b, 0), files: files.length, mismatches, manifest };
}
