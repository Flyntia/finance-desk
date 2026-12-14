import { PGlite } from "@electric-sql/pglite";
import { migrate, seedDemo, type SqlClient } from "../src/index.ts";

// Fixed UUIDs from db/seed/demo_seed.sql (synthetic data only).
export const ORG_A = "0a000000-0000-4000-8000-000000000001";
export const ORG_B = "0a000000-0000-4000-8000-000000000002";
export const U = {
  ownerA: "0b000000-0000-4000-8000-000000000001",
  adminA: "0b000000-0000-4000-8000-000000000002",
  advisor1A: "0b000000-0000-4000-8000-000000000003",
  advisor2A: "0b000000-0000-4000-8000-000000000004",
  analystA: "0b000000-0000-4000-8000-000000000005",
  viewerA: "0b000000-0000-4000-8000-000000000006",
  ownerB: "0b000000-0000-4000-8000-000000000007",
  advisorB: "0b000000-0000-4000-8000-000000000008",
  inactiveA: "0b000000-0000-4000-8000-000000000009",
} as const;
export const C = {
  a1: "0c000000-0000-4000-8000-000000000001", // assigned to advisor1A (+ viewerA read-only)
  a2: "0c000000-0000-4000-8000-000000000002", // assigned to advisor2A (+ inactive user)
  a3: "0c000000-0000-4000-8000-000000000003", // unassigned
  b1: "0c000000-0000-4000-8000-000000000004", // org B
} as const;

export async function freshDb(): Promise<SqlClient & { close(): Promise<void> }> {
  const db = new PGlite();
  const client = db as unknown as SqlClient & { close(): Promise<void> };
  await migrate(client);
  await seedDemo(client);
  return client;
}
