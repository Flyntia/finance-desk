"use server";
import { importPortfolio, parsePortfolioCsv, parseUuid, withTenant, PORTFOLIO_FIELDS, type Mapping, type PortfolioRow } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

export type PfState =
  | { step: "start"; error?: string }
  | { step: "preview"; csv: string; header: string[]; mapping: Mapping; rows: PortfolioRow[]; name: string; asOf: string; filename: string; error?: string }
  | { step: "done"; id: string; imported: number; skipped: number };

const MAX_BYTES = 512 * 1024;
const WRITERS = ["owner", "admin", "advisor"] as const;

function mappingFrom(form: FormData): Mapping {
  const m: Mapping = {};
  for (const f of PORTFOLIO_FIELDS) {
    const v = String(form.get(`map_${f}`) ?? "");
    if (/^\d{1,3}$/.test(v)) m[f] = Number(v);
  }
  return m;
}

/** Upload → preview with editable column mapping → import. The server re-parses the file at every step. */
export async function portfolioImportAction(_: PfState, form: FormData): Promise<PfState> {
  const id = await requireIdentity();
  const clientId = parseUuid(form.get("client"));
  if (!clientId) return { step: "start", error: "Cliente non valido." };
  if (!(WRITERS as readonly string[]).includes(id.role)) return { step: "start", error: "Il tuo ruolo non può importare portafogli." };
  const name = String(form.get("name") ?? "").trim().slice(0, 200);
  const asOf = String(form.get("asOf") ?? "");
  if (name.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return { step: "start", error: "Indica nome e data di riferimento." };
  let csv: string, filename: string;
  if (form.get("csv")) {
    csv = String(form.get("csv"));
    filename = String(form.get("filename") ?? "").slice(0, 255);
    if (csv.length > MAX_BYTES) return { step: "start", error: "File non valido." };
  } else {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { step: "start", error: "Scegli un file CSV." };
    if (file.size > MAX_BYTES) return { step: "start", error: "Il file supera 512 KB." };
    csv = new TextDecoder("utf-8").decode(await file.arrayBuffer());
    filename = file.name.slice(0, 255);
  }
  const mapping = form.get("csv") ? mappingFrom(form) : undefined;
  const parsed = parsePortfolioCsv(csv, mapping);
  const base = { step: "preview" as const, csv, header: parsed.header, mapping: parsed.mapping, rows: parsed.rows, name, asOf, filename };
  if (parsed.error) return parsed.header.length ? { ...base, error: parsed.error } : { step: "start", error: parsed.error };
  if (form.get("confirm") !== "1") return base;
  try {
    const r = await withDb((db) => withTenant(db, id, (d) => importPortfolio(d, { clientId, name, asOf, filename, rows: parsed.rows }), { allow: [...WRITERS] }));
    return { step: "done", id: r.id, imported: r.imported, skipped: parsed.rows.length - r.imported };
  } catch (e) {
    return { ...base, error: e instanceof RangeError ? e.message : "Importazione non consentita per questo cliente." };
  }
}
