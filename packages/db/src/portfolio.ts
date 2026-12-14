import { ASSET_CLASSES, PORTFOLIO_FIELDS, isValidIsin, type AssetClass, type Holding, type PortfolioField } from "@finance-desk/engine";
export { PORTFOLIO_FIELDS, PORTFOLIO_FIELD_LABEL, type PortfolioField } from "@finance-desk/engine";
import type { SqlClient } from "./index.ts";
import { splitCsv } from "./crm.ts";

export const PORTFOLIO_MAX_ROWS = 500;

const ALIASES: Record<PortfolioField, string[]> = {
  name: ["strumento", "nome", "descrizione", "titolo", "prodotto", "denominazione", "name", "security"],
  isin: ["isin", "codice isin", "cod. isin", "codice"],
  marketValue: ["controvalore", "controvalore eur", "controvalore €", "valore", "valore di mercato", "importo", "market value", "value"],
  assetClass: ["classe", "classe di attività", "classe di attivita", "asset class", "tipologia", "categoria", "tipo"],
  currency: ["valuta", "divisa", "currency"],
  maturity: ["scadenza", "data scadenza", "maturity"],
};
const CLASS_WORDS: [RegExp, AssetClass][] = [
  // order matters: "obbligazioni" contains "azion"
  [/obblig|bond|\bbtp\b|\bbot\b|\bcct\b|titoli di stato/i, "bond"], [/azion|equity|stock/i, "equity"], [/bilanc|balanced|flessib/i, "balanced"],
  [/monetar|money/i, "money_market"], [/immobil|real estate/i, "real_estate"], [/materie|commodit|oro|gold/i, "commodity"],
  [/assicur|polizz|insurance|ramo/i, "insurance"], [/liquidit|conto|cash|deposit/i, "cash"], [/altr|other/i, "other"],
];

export type Mapping = Partial<Record<PortfolioField, number>>;

export interface PortfolioRow {
  line: number; name: string; isin: string | null; marketValue: number | null; assetClass: AssetClass | null;
  currency: string | null; maturity: string | null; errors: string[]; warnings: string[];
}

/** Italian and international amounts: "1.234,56", "1234,56", "1,234.56", "1234.56", "€ 1.000". */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[€\s]|EUR/gi, "");
  if (!s) return null;
  let n: string;
  if (s.includes(".") && s.includes(",")) n = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) n = /^-?\d{1,3}(,\d{3})+$/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  else n = /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  if (!/^-?\d+(\.\d+)?$/.test(n)) return null;
  return Number(n);
}

function parseDate(raw: string): string | null | "invalid" {
  const s = raw.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; }
  else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) { d = +m[1]!; mo = +m[2]!; y = +m[3]!; }
  else return "invalid";
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "invalid";
  return dt.toISOString().slice(0, 10);
}

export function guessMapping(header: readonly string[]): Mapping {
  const m: Mapping = {};
  header.forEach((h, i) => {
    const k = h.trim().toLowerCase();
    for (const f of PORTFOLIO_FIELDS) if (m[f] === undefined && ALIASES[f].includes(k)) { m[f] = i; break; }
  });
  return m;
}

export function parsePortfolioCsv(text: string, mapping?: Mapping): { header: string[]; mapping: Mapping; rows: PortfolioRow[]; error?: string } {
  const clean = text.replace(/^\uFEFF/, "");
  const first = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const table = splitCsv(clean, sep).filter((r) => r.some((c) => c.trim()));
  const header = (table[0] ?? []).map((h) => h.trim());
  const map = mapping ?? guessMapping(header);
  if (table.length < 2) return { header, mapping: map, rows: [], error: "Il file non contiene righe oltre all'intestazione." };
  if (table.length - 1 > PORTFOLIO_MAX_ROWS) return { header, mapping: map, rows: [], error: `Massimo ${PORTFOLIO_MAX_ROWS} righe.` };
  if (map.name === undefined || map.marketValue === undefined) return { header, mapping: map, rows: [], error: "Indica almeno le colonne «Strumento» e «Controvalore»." };
  for (const v of Object.values(map)) if (v !== undefined && (v < 0 || v >= header.length)) return { header, mapping: map, rows: [], error: "Mappatura colonne non valida." };
  const rows = table.slice(1).map((cells, i): PortfolioRow => {
    const get = (f: PortfolioField) => { const j = map[f]; return j === undefined ? "" : (cells[j] ?? "").trim(); };
    const errors: string[] = [], warnings: string[] = [];
    const name = get("name");
    if (!name || name.length > 200) errors.push("strumento mancante o troppo lungo");
    const mv = parseAmount(get("marketValue"));
    if (mv === null || mv < 0 || mv > 1e13) errors.push("controvalore non valido");
    const isinRaw = get("isin").toUpperCase();
    let isin: string | null = null;
    if (isinRaw) { if (isValidIsin(isinRaw)) isin = isinRaw; else warnings.push("ISIN non valido: ignorato"); }
    const cls = get("assetClass");
    const assetClass = cls ? (CLASS_WORDS.find(([re]) => re.test(cls))?.[1] ?? null) : null;
    if (cls && !assetClass) warnings.push(`classe «${cls.slice(0, 30)}» non riconosciuta`);
    const cur = get("currency").toUpperCase().replace("€", "EUR");
    const currency = /^[A-Z]{3}$/.test(cur) ? cur : null;
    if (cur && !currency) warnings.push("valuta non riconosciuta");
    const mat = parseDate(get("maturity"));
    if (mat === "invalid") errors.push("scadenza non valida");
    return { line: i + 2, name, isin, marketValue: mv, assetClass, currency, maturity: mat === "invalid" ? null : mat, errors, warnings };
  });
  return { header, mapping: map, rows };
}

export async function importPortfolio(d: SqlClient, x: { clientId: string; name: string; asOf: string; filename: string | null; rows: PortfolioRow[] }): Promise<{ id: string; imported: number }> {
  const ok = x.rows.filter((r) => !r.errors.length);
  if (!ok.length) throw new RangeError("Nessuna riga valida.");
  if (x.name.trim().length < 2 || x.name.length > 200 || !/^\d{4}-\d{2}-\d{2}$/.test(x.asOf)) throw new RangeError("Nome o data non validi.");
  const p = await d.query<{ id: string }>(
    `INSERT INTO portfolios (organization_id, client_id, name, as_of, source_filename, created_by)
     VALUES (app_current_org_id(), $1, $2, $3, $4, app_current_user_id()) RETURNING id`,
    [x.clientId, x.name.trim(), x.asOf, x.filename?.slice(0, 255) ?? null]);
  const id = p.rows[0]!.id;
  for (const r of ok) {
    await d.query(
      `INSERT INTO portfolio_holdings (organization_id, portfolio_id, line, name, isin, asset_class, currency, market_value, maturity)
       VALUES (app_current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, r.line, r.name, r.isin, r.assetClass, r.currency, r.marketValue, r.maturity]);
  }
  return { id, imported: ok.length };
}

export async function listPortfolios(d: SqlClient, clientId: string) {
  const r = await d.query<{ id: string; name: string; as_of: string; total: string; n: number }>(
    `SELECT p.id, p.name, p.as_of::text, coalesce(sum(h.market_value), 0)::text AS total, count(h.id)::int AS n
       FROM portfolios p LEFT JOIN portfolio_holdings h ON h.portfolio_id = p.id
      WHERE p.client_id = $1 GROUP BY p.id ORDER BY p.as_of DESC, p.created_at DESC`, [clientId]);
  return r.rows.map((x) => ({ id: x.id, name: x.name, asOf: x.as_of, total: Number(x.total), positions: x.n }));
}

export interface PortfolioDetail {
  id: string; clientId: string; clientName: string; name: string; asOf: string; filename: string | null; createdBy: string | null;
  holdings: (Holding & { line: number; productId: string | null; productName: string | null })[];
}

/** Holdings joined by ISIN to the firm's products; the ongoing cost comes only from a verified fact of the current document. */
export async function getPortfolio(d: SqlClient, id: string): Promise<PortfolioDetail | null> {
  const p = await d.query<{ id: string; client_id: string; client_name: string; name: string; as_of: string; source_filename: string | null; who: string | null }>(
    `SELECT p.id, p.client_id, c.display_name AS client_name, p.name, p.as_of::text, p.source_filename, u.display_name AS who
       FROM portfolios p JOIN clients c ON c.id = p.client_id LEFT JOIN users u ON u.id = p.created_by WHERE p.id = $1`, [id]);
  const row = p.rows[0];
  if (!row) return null;
  const h = await d.query<{ line: number; name: string; isin: string | null; asset_class: AssetClass | null; currency: string | null; market_value: string; maturity: string | null;
    product_id: string | null; product_name: string | null; cost: { value: unknown } | null; doc: string | null; doc_date: string | null; page: number | null }>(
    `SELECT h.line, h.name, h.isin, h.asset_class, h.currency, h.market_value::text, h.maturity::text,
            pr.id AS product_id, pr.name AS product_name, oc.fact_value AS cost, oc.original_filename AS doc, oc.document_date::text AS doc_date, oc.source_page AS page
       FROM portfolio_holdings h
       LEFT JOIN LATERAL (
         SELECT f.product_id FROM product_facts f JOIN documents doc ON doc.id = f.source_document_id
          WHERE f.organization_id = app_current_org_id() AND f.fact_key = 'isin' AND f.verified_status = 'human_verified'
            AND upper(f.fact_value->>'value') = h.isin
            AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
          LIMIT 1) m ON TRUE
       LEFT JOIN products pr ON pr.id = m.product_id
       LEFT JOIN LATERAL (
         SELECT f.fact_value, doc.original_filename, doc.document_date, f.source_page FROM product_facts f JOIN documents doc ON doc.id = f.source_document_id
          WHERE f.product_id = pr.id AND f.fact_key = 'ongoing_costs_pct' AND f.verified_status = 'human_verified'
            AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
          LIMIT 1) oc ON TRUE
      WHERE h.portfolio_id = $1 ORDER BY h.line`, [id]);
  return {
    id: row.id, clientId: row.client_id, clientName: row.client_name, name: row.name, asOf: row.as_of, filename: row.source_filename, createdBy: row.who,
    holdings: h.rows.map((x) => ({
      line: x.line, name: x.name, isin: x.isin, assetClass: x.asset_class && (ASSET_CLASSES as readonly string[]).includes(x.asset_class) ? x.asset_class : null,
      currency: x.currency, marketValue: Number(x.market_value), maturity: x.maturity, productId: x.product_id, productName: x.product_name,
      ongoingCost: x.cost && typeof x.cost.value === "number" ? { pct: x.cost.value, source: `${x.doc}${x.doc_date ? ` del ${x.doc_date}` : ""}, pag. ${x.page ?? "—"}` } : null,
    })),
  };
}

export async function deletePortfolio(d: SqlClient, id: string): Promise<boolean> {
  return (await d.query<{ id: string }>("DELETE FROM portfolios WHERE id = $1 RETURNING id", [id])).rows.length === 1;
}
