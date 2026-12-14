// Usage (from the repository root, with the app stopped):
//   npm run db:backup                       -> .data/backups/finance-desk-<date>.fdbk
//   npm run db:backup:verify -- <file>      -> restores into a temporary folder, compares, deletes the copy
//   npm run db:restore -- <file> <empty-folder>
// The passphrase comes from FINANCE_DESK_BACKUP_PASSPHRASE (at least 16 characters). Keep it OUTSIDE the backup's location.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createBackup, restoreBackup, type RestoreReport } from "./backup.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const ROOT = resolve(import.meta.dirname, "../../../.data");
const pass = process.env.FINANCE_DESK_BACKUP_PASSPHRASE ?? "";
const [cmd, a, b] = process.argv.slice(2);
const fail: (m: string) => never = (m) => { console.error(m); process.exit(1); };
if (process.env.DATABASE_URL) fail("Questi comandi riguardano il database locale incorporato. Per PostgreSQL/Supabase usa i backup del fornitore o pg_dump (vedi docs/BACKUP_AND_RESTORE.md).");
if (pass.length < 16) fail("Imposta FINANCE_DESK_BACKUP_PASSPHRASE (almeno 16 caratteri) in .env.local o nell'ambiente.");

const print = (r: RestoreReport) => {
  console.log(`${r.ok ? "RESTORE OK" : "RESTORE CON DIFFERENZE"}: ${r.tables} tabelle, ${r.rows} righe, ${r.files} file; backup del ${r.manifest.createdAt}, migrazioni fino a ${r.manifest.migrations.at(-1)}`);
  for (const m of r.mismatches) console.log(`  - ${m}`);
  if (!r.ok) process.exit(2);
};

if (cmd === "backup") {
  if (!existsSync(join(ROOT, "pglite"))) fail("Nessun database locale in .data/pglite.");
  const db = new PGlite(join(ROOT, "pglite"));
  const { bytes, manifest } = await createBackup(db, join(ROOT, "files"), pass);
  await db.close();
  const out = a ? resolve(a) : join(ROOT, "backups", `finance-desk-${manifest.createdAt.replace(/[:.]/g, "-")}.fdbk`);
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(out, bytes, { flag: "wx", mode: 0o600 });
  console.log(`Backup cifrato: ${out} (${(bytes.length / 1024).toFixed(0)} KB, ${Object.keys(manifest.counts).length} tabelle, ${manifest.files.length} file)`);
} else if (cmd === "verify") {
  if (!a) fail("Indica il file di backup.");
  const tmp = mkdtempSync(join(tmpdir(), "fd-verify-"));
  try { print(await restoreBackup(readFileSync(a), pass, { dbDir: join(tmp, "pglite"), filesDir: join(tmp, "files") })); }
  finally { rmSync(tmp, { recursive: true, force: true }); }
} else if (cmd === "restore") {
  if (!a || !b) fail("Uso: restore <file> <cartella-vuota>");
  print(await restoreBackup(readFileSync(a), pass, { dbDir: join(resolve(b), "pglite"), filesDir: join(resolve(b), "files") }));
  console.log(`Per usarlo: ferma l'app, sposta ${resolve(b)}/pglite e ${resolve(b)}/files al posto di .data/pglite e .data/files.`);
} else fail("Uso: backup-cli.ts <backup [file]|verify <file>|restore <file> <cartella>>");
