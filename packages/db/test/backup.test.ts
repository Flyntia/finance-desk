import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBackup, openBackup, restoreBackup } from "../src/backup.ts";
import { migrate, seedDemo, type SqlClient } from "../src/index.ts";

const PASS = "passphrase-di-prova-lunga";
let tmp = "";
let src: PGlite;
let files = "";

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), "fd-backup-"));
  src = new PGlite(join(tmp, "src-db"));
  await migrate(src as unknown as SqlClient);
  await seedDemo(src as unknown as SqlClient);
  files = join(tmp, "src-files");
  mkdirSync(join(files, "org"), { recursive: true });
  writeFileSync(join(files, "org", "a.pdf"), "%PDF-1.7 demo");
  writeFileSync(join(files, "org", "b.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
}, 60000);
afterAll(async () => { await src.close(); rmSync(tmp, { recursive: true, force: true }); });

describe("encrypted backup and restore", () => {
  it("restores into empty folders with identical row counts, migrations and file fingerprints", async () => {
    const { bytes, manifest } = await createBackup(src, files, PASS);
    expect(bytes.subarray(0, 6).toString()).toBe("FDBK1\n");
    expect(bytes.includes(Buffer.from("Studio Demo"))).toBe(false); // nothing readable in clear
    expect(manifest.counts.clients).toBeGreaterThan(0);
    expect(manifest.migrations).toContain("0017");
    const r = await restoreBackup(bytes, PASS, { dbDir: join(tmp, "r1-db"), filesDir: join(tmp, "r1-files") });
    expect(r).toMatchObject({ ok: true, files: 2, mismatches: [] });
    expect(r.rows).toBe(Object.values(manifest.counts).reduce((a, b) => a + b, 0));
    const back = new PGlite(join(tmp, "r1-db"));
    expect((await back.query<{ n: string }>("SELECT name AS n FROM organizations ORDER BY name LIMIT 1")).rows[0]!.n).toBeTruthy();
    await back.close();
  }, 120000);
  it("refuses a wrong passphrase, an altered file, a short passphrase and a non-empty destination", async () => {
    const { bytes } = await createBackup(src, files, PASS);
    expect(() => openBackup(bytes, "passphrase-sbagliata-123")).toThrow(/passphrase errata o file alterato/);
    const bad = Buffer.from(bytes); const i = bad.length - 10; bad[i] = bad[i]! ^ 0xff;
    expect(() => openBackup(bad, PASS)).toThrow(/alterato/);
    expect(() => openBackup(Buffer.from("altro"), PASS)).toThrow(/Non è un backup/);
    await expect(createBackup(src, files, "corta")).rejects.toThrow(/almeno 16/);
    await expect(restoreBackup(bytes, PASS, { dbDir: join(tmp, "src-db"), filesDir: join(tmp, "x") })).rejects.toThrow(/non è vuota/);
  }, 120000);
});
