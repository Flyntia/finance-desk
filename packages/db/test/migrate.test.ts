import { cpSync, mkdtempSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, loadMigrations, migrate, type SqlClient } from "../src/index.ts";

describe("migration runner", () => {
  it("loads migrations in version order", () => {
    expect(loadMigrations().map((m) => m.version)).toEqual(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010", "0011", "0012", "0013", "0014", "0015", "0016", "0017", "0018", "0019", "0020", "0021", "0022", "0023", "0024", "0025"]);
  });

  it("applies everything on a fresh database and is idempotent", async () => {
    const db = new PGlite() as unknown as SqlClient & { close(): Promise<void> };
    expect(await migrate(db)).toHaveLength(25);
    expect(await migrate(db)).toEqual([]);
    await db.close();
  });

  it("refuses to run if an applied migration was edited", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fd-mig-"));
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    const db = new PGlite() as unknown as SqlClient & { close(): Promise<void> };
    await migrate(db, dir);
    appendFileSync(join(dir, "0001_initial.sql"), "\n-- edited later\n");
    await expect(migrate(db, dir)).rejects.toThrow(/checksum mismatch/);
    await db.close();
  });
});
