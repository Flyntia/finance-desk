import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getStatus, getStoredFile, putStoredFile, setStatus, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, U, freshDb } from "./fixtures.ts";

const a1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const KEY = `${ORG_A}/${"d".repeat(64)}.pdf`;
let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("online storage and status", () => {
  it("keeps files in the database, readable only by the server", async () => {
    await putStoredFile(db, KEY, new Uint8Array([1, 2, 3]));
    await putStoredFile(db, KEY, new Uint8Array([9])); // same key = same content: not overwritten
    expect([...(await getStoredFile(db, KEY))!]).toEqual([1, 2, 3]);
    await expect(putStoredFile(db, "../x.pdf", new Uint8Array([1]))).rejects.toThrow(/invalid/);
    await expect(withTenant(db, a1, (d) => d.query("SELECT * FROM stored_files"))).rejects.toThrow(/permission denied/);
  });
  it("shares market data and the last update, read-only for the app", async () => {
    await setStatus(db, "sync", { at: "2026-12-17T04:00:00Z" });
    expect((await getStatus<{ at: string }>(db, "sync"))!.data.at).toBe("2026-12-17T04:00:00Z");
    expect((await withTenant(db, a1, (d) => getStatus<{ at: string }>(d, "sync"), { readOnly: true }))!.data.at).toBe("2026-12-17T04:00:00Z");
    await expect(withTenant(db, a1, (d) => setStatus(d, "sync", {}))).rejects.toThrow(/permission denied/);
  });
});
