"use server";
import { importClients, parseClientCsv, withTenant, type ImportRow } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

export type ImportState =
  | { step: "start"; error?: string }
  | { step: "preview"; csv: string; rows: ImportRow[]; valid: number }
  | { step: "done"; created: number; skipped: { line: number; reason: string }[] };

const MAX_BYTES = 1024 * 1024;
const WRITERS = ["owner", "admin", "advisor"] as const;

/** Step 1: read and validate. Nothing is written. Step 2: import, re-parsing on the server (the preview is never trusted). */
export async function importAction(_: ImportState, form: FormData): Promise<ImportState> {
  const id = await requireIdentity();
  if (!(WRITERS as readonly string[]).includes(id.role)) return { step: "start", error: "Il tuo ruolo non può importare clienti." };
  if (form.get("confirm") === "1") {
    const csv = String(form.get("csv") ?? "");
    if (!csv || csv.length > MAX_BYTES) return { step: "start", error: "File non valido." };
    const { rows, error } = parseClientCsv(csv);
    if (error) return { step: "start", error };
    const res = await withDb((db) => withTenant(db, id, (d) => importClients(d, rows), { allow: [...WRITERS] }));
    return { step: "done", ...res };
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { step: "start", error: "Scegli un file CSV." };
  if (file.size > MAX_BYTES) return { step: "start", error: "Il file supera 1 MB." };
  const csv = new TextDecoder("utf-8", { fatal: false }).decode(await file.arrayBuffer());
  const { rows, error } = parseClientCsv(csv);
  if (error) return { step: "start", error };
  return { step: "preview", csv, rows, valid: rows.filter((r) => !r.errors.length).length };
}
