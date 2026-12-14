import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { refreshMachineFacts, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { buildCatalog } from "./catalog-fixture.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const P_A = "0d000000-0000-4000-8000-000000000001";
const P_B = "0d000000-0000-4000-8000-000000000002";
const id = (userId: string, role: TenantIdentity["role"], org = ORG_A): TenantIdentity => ({ userId, organizationId: org, role });
const analyst = id(U.analystA, "analyst");
const advisor = id(U.advisor1A, "advisor");
const viewer = id(U.viewerA, "viewer");
const ownerB = id(U.ownerB, "owner", ORG_B);

let db: SqlClient & { close(): Promise<void> };
let docV1 = "", docV2 = "", factV1 = "";
const insertDoc = (d: SqlClient, sha: string, org = ORG_A, product = P_A, supersedes: string | null = null) =>
  d.query<{ id: string }>(
    `INSERT INTO documents (organization_id, product_id, document_type, original_filename, storage_key, sha256, mime_type, file_size_bytes, supersedes_document_id)
     VALUES ($1, $2, 'kid', 'kid.pdf', 'k/' || $3, $3, 'application/pdf', 1000, $4) RETURNING id`, [org, product, sha, supersedes]);
const insertFact = (d: SqlClient, doc: string, key: string, value: unknown, page = 1, product = P_A, org = ORG_A, status = "machine_extracted") =>
  d.query<{ id: string }>(
    `INSERT INTO product_facts (organization_id, product_id, fact_key, fact_value, source_document_id, source_page, verified_status, source_snippet, extraction_method)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, 'snippet', 'regex-v1') RETURNING id`, [org, product, key, JSON.stringify(value), doc, page, status]);

beforeAll(async () => {
  db = await freshDb();
  await withTenant(db, analyst, async (d) => {
    docV1 = (await insertDoc(d, "a".repeat(64))).rows[0]!.id;
    factV1 = (await insertFact(d, docV1, "sri", 3)).rows[0]!.id;
    await insertFact(d, docV1, "ongoing_costs_pct", 1.5, 2);
    await insertFact(d, docV1, "entry_costs_pct", 3, 2);
    docV2 = (await insertDoc(d, "b".repeat(64), ORG_A, P_A, docV1)).rows[0]!.id;
    await insertFact(d, docV2, "sri", 4);
    await insertFact(d, docV2, "ongoing_costs_pct", 1.5, 2);
    await insertFact(d, docV2, "exit_costs_pct", 0, 2);
    await d.query("INSERT INTO document_extractions (organization_id, document_id, page_number, extracted_content, extraction_method) VALUES ($1, $2, 1, 'Pagina uno', 'pypdf')", [ORG_A, docV1]);
  });
});
afterAll(async () => db.close());

describe("product documents: who may write", () => {
  it("advisors and viewers cannot upload product documents", async () => {
    await expect(withTenant(db, advisor, (d) => insertDoc(d, "c".repeat(64)))).rejects.toThrow(/row-level security/);
    await expect(withTenant(db, viewer, (d) => insertDoc(d, "c".repeat(64)))).rejects.toThrow(/row-level security/);
  });
  it("the same file is stored once per organization, but another firm may store it too", async () => {
    await expect(withTenant(db, analyst, (d) => insertDoc(d, "a".repeat(64)))).rejects.toThrow(/duplicate key/);
    await withTenant(db, ownerB, (d) => insertDoc(d, "a".repeat(64), ORG_B, P_B));
  });
  it("advisors cannot write page text or facts", async () => {
    await expect(withTenant(db, advisor, (d) => d.query("INSERT INTO document_extractions (organization_id, document_id, page_number, extracted_content, extraction_method) VALUES ($1, $2, 2, 'x', 'x')", [ORG_A, docV1]))).rejects.toThrow(/row-level security/);
    await expect(withTenant(db, advisor, (d) => insertFact(d, docV1, "x", 1))).rejects.toThrow(/row-level security/);
  });
  it("advisors can read documents, pages and facts of their firm", async () => {
    const n = await withTenant(db, advisor, async (d) => ({
      docs: (await d.query("SELECT 1 FROM documents WHERE client_id IS NULL")).rows.length,
      pages: (await d.query("SELECT 1 FROM document_extractions")).rows.length,
      facts: (await d.query("SELECT 1 FROM product_facts")).rows.length,
    }), { readOnly: true });
    expect(n).toEqual({ docs: 2, pages: 1, facts: 6 });
  });
  it("another firm sees none of it", async () => {
    const n = await withTenant(db, ownerB, async (d) => (await d.query("SELECT 1 FROM product_facts")).rows.length);
    expect(n).toBe(0);
  });
});

describe("fact integrity", () => {
  it("a fact cannot be born verified", async () => {
    await expect(withTenant(db, analyst, (d) => insertFact(d, docV1, "isin", "X", 1, P_A, ORG_A, "human_verified"))).rejects.toThrow(/must start unverified/);
  });
  it("a fact cannot point to another firm's product", async () => {
    await expect(withTenant(db, analyst, (d) => insertFact(d, docV1, "isin", "X", 1, P_B))).rejects.toThrow(/same organization/);
  });
  it("provenance is immutable", async () => {
    await expect(withTenant(db, analyst, (d) => d.query("UPDATE product_facts SET source_page = 9 WHERE id = $1", [factV1]))).rejects.toThrow(/immutable/);
  });
  it("status cannot be set to verified by a plain UPDATE", async () => {
    await expect(withTenant(db, analyst, (d) => d.query("UPDATE product_facts SET verified_status = 'human_verified' WHERE id = $1", [factV1]))).rejects.toThrow(/app_review_fact/);
  });
  it("page text must belong to a document of the same firm", async () => {
    await expect(withTenant(db, ownerB, (d) => d.query("INSERT INTO document_extractions (organization_id, document_id, page_number, extracted_content, extraction_method) VALUES ($1, $2, 1, 'x', 'x')", [ORG_B, docV1]))).rejects.toThrow(/same organization/);
  });
});

describe("human review", () => {
  it("an advisor cannot review", async () => {
    await expect(withTenant(db, advisor, (d) => d.query("SELECT app_review_fact($1, 'verify', NULL, NULL)", [factV1]))).rejects.toThrow(/forbidden/);
  });
  it("verify records reviewer, time and audit", async () => {
    await withTenant(db, analyst, (d) => d.query("SELECT app_review_fact($1, 'verify', NULL, 'Controllato a pagina 1')", [factV1]));
    const f = await withTenant(db, analyst, async (d) => (await d.query<{ verified_status: string; verified_by: string; verified_at: string | null }>("SELECT verified_status, verified_by, verified_at FROM product_facts WHERE id = $1", [factV1])).rows[0]!);
    expect(f.verified_status).toBe("human_verified");
    expect(f.verified_by).toBe(U.analystA);
    expect(f.verified_at).not.toBeNull();
  });
  it("correct keeps the machine value", async () => {
    const fid = await withTenant(db, analyst, async (d) => (await d.query<{ id: string }>("SELECT id FROM product_facts WHERE source_document_id = $1 AND fact_key = 'entry_costs_pct'", [docV1])).rows[0]!.id);
    await withTenant(db, analyst, (d) => d.query("SELECT app_review_fact($1, 'correct', '2.5'::jsonb, 'Il KID indica 2,5%')", [fid]));
    const f = await withTenant(db, analyst, async (d) => (await d.query<{ fact_value: number; machine_value: number }>("SELECT fact_value, machine_value FROM product_facts WHERE id = $1", [fid])).rows[0]!);
    expect(f).toEqual({ fact_value: 2.5, machine_value: 3 });
  });
  it("reject requires a note", async () => {
    const fid = await withTenant(db, analyst, async (d) => (await d.query<{ id: string }>("SELECT id FROM product_facts WHERE source_document_id = $1 AND fact_key = 'exit_costs_pct'", [docV2])).rows[0]!.id);
    await expect(withTenant(db, analyst, (d) => d.query("SELECT app_review_fact($1, 'reject', NULL, ' ')", [fid]))).rejects.toThrow(/note is required/);
    await withTenant(db, analyst, (d) => d.query("SELECT app_review_fact($1, 'reject', NULL, 'Valore letto dalla tabella sbagliata')", [fid]));
    const n = await withTenant(db, analyst, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action LIKE 'fact.%'")).rows.length);
    expect(n).toBe(3);
  });
});

describe("version comparison", () => {
  it("lists changed, added, removed and unchanged facts", async () => {
    const rows = await withTenant(db, advisor, async (d) =>
      (await d.query<{ fact_key: string; change: string }>("SELECT fact_key, change FROM app_compare_document_facts($1, $2)", [docV1, docV2])).rows, { readOnly: true });
    expect(rows).toEqual([
      { fact_key: "entry_costs_pct", change: "removed" },
      { fact_key: "exit_costs_pct", change: "added" },
      { fact_key: "ongoing_costs_pct", change: "unchanged" },
      { fact_key: "sri", change: "changed" },
    ]);
  });
  it("another firm gets nothing from the comparison", async () => {
    const rows = await withTenant(db, ownerB, async (d) => (await d.query("SELECT * FROM app_compare_document_facts($1, $2)", [docV1, docV2])).rows);
    expect(rows).toEqual([]);
  });
});

describe("re-reading a document", () => {
  it("replaces only machine facts, keeps reviewed ones, stays inside the firm", async () => {
    const db2 = await freshDb();
    const ids = await buildCatalog(db2);
    const doc = (await db2.query<{ id: string }>("SELECT id FROM documents WHERE product_id = $1", [ids.bond])).rows[0]!.id;
    const facts = async () => (await db2.query<{ fact_key: string; status: string; v: string }>(
      "SELECT fact_key, verified_status AS status, fact_value->>'value' AS v FROM product_facts WHERE source_document_id = $1 ORDER BY fact_key", [doc])).rows;
    expect((await facts()).find((f) => f.fact_key === "entry_costs_pct")).toMatchObject({ status: "machine_extracted", v: "1" });
    const r = await refreshMachineFacts(db2, ORG_A, U.ownerA, doc, [
      { key: "entry_costs_pct", value: 1.5, unit: "%", page: 3, snippet: "Costi di ingresso 1,5%", method: "kid-regex-v2" },
      { key: "sri", value: 6, unit: "1-7", page: 2, snippet: "livello 6 su 7", method: "kid-regex-v2" },
      { key: "exit_costs_pct", value: 0, unit: "%", page: 3, snippet: "Costi di uscita N/A", method: "kid-regex-v2" },
    ]);
    expect(r).toEqual({ removed: 1, added: 2 }); // sri was verified by a person: not replaced
    const after = await facts();
    expect(after.find((f) => f.fact_key === "sri")).toMatchObject({ status: "human_verified", v: "2" });
    expect(after.filter((f) => f.fact_key === "sri")).toHaveLength(1);
    expect(after.find((f) => f.fact_key === "entry_costs_pct")).toMatchObject({ status: "machine_extracted", v: "1.5" });
    await expect(refreshMachineFacts(db2, ORG_B, U.ownerB, doc, [])).rejects.toThrow(RangeError);
    expect((await db2.query("SELECT 1 FROM audit_events WHERE action = 'document.reextracted'")).rows).toHaveLength(1);
    await db2.close();
  });
});
