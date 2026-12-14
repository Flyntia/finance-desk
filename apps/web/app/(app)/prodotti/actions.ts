"use server";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createProduct, ingestProductDocument, parseFactValue, parseEnum, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { saveFile, storageKeyFor } from "@/lib/storage";
import { WorkerError, extractPdf } from "@/lib/worker";

const WRITERS = ["owner", "admin", "analyst"] as const;
const CATEGORIES = ["fondi", "polizze", "previdenza", "certificati", "gestioni", "altro"] as const;
// Catalog is read-only in the web app for every role (see messages.ts isWriter).
const CATALOG_LOCKED = true;
const MAX_BYTES = 10 * 1024 * 1024;

export async function createProductAction(form: FormData) {
  const id = await requireIdentity();
  if (CATALOG_LOCKED) redirect("/prodotti?r=forbidden");
  const name = String(form.get("name") ?? "");
  const issuer = String(form.get("issuer") ?? "");
  const category = parseEnum(form.get("category"), CATEGORIES);
  if (!category || name.trim().length < 2 || name.length > 200 || issuer.length > 200) redirect("/prodotti?r=invalid");
  let pid: string;
  try {
    pid = await withDb((db) => withTenant(db, id, (d) => createProduct(d, name, issuer, category), { allow: [...WRITERS] }));
  } catch {
    redirect("/prodotti?r=forbidden");
  }
  revalidatePath("/prodotti");
  redirect(`/prodotti/${pid}?r=created`);
}

export async function uploadKidAction(form: FormData) {
  const id = await requireIdentity();
  if (CATALOG_LOCKED) redirect("/prodotti?r=forbidden");
  const productId = parseUuid(form.get("product"));
  if (!productId) redirect("/prodotti?r=invalid");
  const back = (r: string) => redirect(`/prodotti/${productId}?r=${r}`);
  if (!(WRITERS as readonly string[]).includes(id.role)) back("forbidden");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) back("no_file");
  const f = file as File;
  if (f.size > MAX_BYTES) back("too_large");
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") back("not_pdf");
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  let extraction: Awaited<ReturnType<typeof extractPdf>>;
  try {
    extraction = await extractPdf(bytes);
  } catch (e) {
    back(e instanceof WorkerError ? `worker_${e.code}` : "worker_rejected");
    return;
  }
  if (extraction.sha256 !== sha256) back("worker_rejected");
  if (!extraction.text_found) back("no_text");

  const key = storageKeyFor(id.organizationId, sha256);
  await saveFile(key, bytes);
  let docId: string;
  let duplicate: boolean;
  try {
    const r = await withDb((db) =>
      withTenant(db, id, (d) => ingestProductDocument(d, { productId: productId!, filename: f.name, storageKey: key, extraction }), { allow: [...WRITERS] }),
    );
    docId = r.documentId;
    duplicate = r.duplicate;
  } catch {
    back("forbidden");
    return;
  }
  revalidatePath(`/prodotti/${productId}`);
  redirect(`/documenti/${docId}?r=${duplicate ? "duplicate" : "uploaded"}`);
}

export async function reviewFactAction(form: FormData) {
  const id = await requireIdentity();
  if (CATALOG_LOCKED) redirect("/prodotti?r=forbidden");
  const factId = parseUuid(form.get("fact"));
  const docId = parseUuid(form.get("doc"));
  const decision = parseEnum(form.get("decision"), ["verify", "correct", "reject"] as const);
  if (!factId || !docId || !decision) redirect("/prodotti?r=invalid");
  const back = (r: string) => redirect(`/documenti/${docId}?r=${r}#f-${factId}`);
  const note = String(form.get("note") ?? "").trim().slice(0, 500) || null;
  if (decision === "reject" && !note) back("note_required");
  let ok = true;
  try {
    await withDb((db) =>
      withTenant(db, id, async (d) => {
        let value: string | null = null;
        if (decision === "correct") {
          const f = (await d.query<{ fact_key: string; fact_value: { unit?: string } }>(
            "SELECT fact_key, fact_value FROM product_facts WHERE id = $1", [factId])).rows[0];
          if (!f) throw new Error("not found");
          const v = parseFactValue(f.fact_key, String(form.get("value") ?? ""));
          if (v === null) throw new RangeError("invalid value");
          value = JSON.stringify({ value: v, unit: f.fact_value?.unit ?? "" });
        }
        await d.query("SELECT app_review_fact($1, $2, $3::jsonb, $4)", [factId, decision, value, note]);
      }, { allow: [...WRITERS] }),
    );
  } catch (e) {
    ok = false;
    back(e instanceof RangeError ? "invalid_value" : "forbidden");
  }
  if (ok) {
    revalidatePath(`/documenti/${docId}`);
    back(decision === "reject" ? "rejected" : "reviewed");
  }
}
