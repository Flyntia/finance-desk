// Usage (app stopped), after import:bg and import:pdfs: npm run organize:bg
// Puts the documents imported from the local folders on the right product of the range, gives proper names to the
// products that did not exist in the old app, and makes an official document (not personal notes) the current one.
import { PGlite } from "@electric-sql/pglite";
import { resolve } from "node:path";
import { assertServerStopped, DATA_DIR } from "./local.ts";
assertServerStopped();

const MOVE: Record<string, string> = {
  "Ds Bgpiu' Azgen": "BG Più", "Fi Bg Piu' Azgen": "BG Più", "Documento Informativo Sulle Spese Bgpiu'": "BG Più",
  "Ds Fascicolo Unico Dei Ds Servizi Accessori Bgpiu Listino Base": "BG Più", "Cc Business": "BG Business",
  "Fpa Generali Global Regolamento 2026 10": "Fondo pensione aperto Generali Global", "Certificate Acquistabili": "BG Certificate & Bond Hub",
  "Bg Performance Semestrale": "BG Solution", "Termini Sile Libero 50 E Pac Caratteristiche": "BG Stile Libero (50 Plus 2.0)",
};
const FILE_MOVE: Record<string, string> = {
  "BG_PAC caratteristiche.pdf": "PAC su fondi e Sicav", "PAC_note_personali.pdf": "PAC su fondi e Sicav",
  "LUX IM_Servizio Twin MIX_Novembre 2023 (12).pdf": "Twin Mix (LUX IM)", "Twin_Mix_note_personali.pdf": "Twin Mix (LUX IM)",
};
const RENAME: Record<string, [string, string]> = {
  "Comparti A Cedola": ["Comparti a cedola", "Fondi e Sicav"], "Note Personali Bg Investimenti": ["Note personali BG Investimenti", "Regole e metodo"],
  "Global Equity Iv": ["Global Equity IV", "Altri prodotti BG"], "Gp Obiettivo Cedola": ["GP Obiettivo Cedola", "Altri prodotti BG"],
  "Plateau Royal": ["Plateau Royal", "Altri prodotti BG"], "Manuale Operativo Conti Correnti": ["Manuale operativo conti correnti", "Conti e pagamenti"],
};
// Official documents first by kind: a KID beats other official papers; personal notes never become current.
// Order of each product's chain, last = current: a document that really is a KID (its first pages say so) wins.
const RANK = `CASE WHEN original_filename ~* '(note|appunti|termini)' THEN 0
  WHEN EXISTS (SELECT 1 FROM document_extractions e WHERE e.document_id = documents.id AND e.page_number = 1
               AND left(regexp_replace(e.extracted_content, '\\s+', ' ', 'g'), 300) ILIKE '%documento contenente le informazioni chiave%') THEN 3
  WHEN original_filename ~* 'kid' THEN 2 ELSE 1 END`;

const db = new PGlite(resolve(DATA_DIR, "pglite"));
const org = (await db.query<{ o: string }>("SELECT m.organization_id AS o FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0]?.o;
if (!org) { console.error("Account del titolare non collegato."); process.exit(1); }
const pid = async (name: string) => (await db.query<{ id: string }>("SELECT id FROM products WHERE organization_id = $1 AND name = $2", [org, name])).rows[0]?.id;
const moveDocs = async (where: string, params: unknown[], to: string) => {
  for (const { id } of (await db.query<{ id: string }>(`SELECT id FROM documents WHERE organization_id = $1 AND client_id IS NULL AND ${where}`, [org, ...params])).rows) {
    await db.query("UPDATE documents SET product_id = $2 WHERE id = $1", [id, to]);
    await db.query("UPDATE product_facts SET product_id = $2 WHERE source_document_id = $1", [id, to]);
  }
};
await db.exec("BEGIN; ALTER TABLE product_facts DISABLE TRIGGER product_facts_guard;"); // provenance kept: only the product changes
try {
  for (const [f, to] of Object.entries(FILE_MOVE)) { const t = await pid(to); if (t) await moveDocs("original_filename = $2", [f], t); }
  for (const [from, to] of Object.entries(MOVE)) {
    const a = await pid(from), b = await pid(to);
    if (!a || !b) continue;
    await moveDocs("product_id = $2", [a], b);
    await db.query("DELETE FROM products WHERE id = $1", [a]);
  }
  for (const [from, [name, cat]] of Object.entries(RENAME)) await db.query("UPDATE products SET name = $3, category = $4 WHERE organization_id = $1 AND name = $2", [org, from, name, cat]);
  await db.query("UPDATE documents SET supersedes_document_id = NULL WHERE organization_id = $1 AND client_id IS NULL", [org]);
  for (const { p } of (await db.query<{ p: string }>("SELECT DISTINCT product_id AS p FROM documents WHERE organization_id = $1 AND client_id IS NULL AND product_id IS NOT NULL", [org])).rows) {
    const docs = (await db.query<{ id: string }>(`SELECT id FROM documents WHERE product_id = $1 AND client_id IS NULL ORDER BY ${RANK}, created_at`, [p])).rows;
    for (let i = 1; i < docs.length; i++) await db.query("UPDATE documents SET supersedes_document_id = $2 WHERE id = $1", [docs[i]!.id, docs[i - 1]!.id]);
  }
  await db.exec("ALTER TABLE product_facts ENABLE TRIGGER product_facts_guard; COMMIT;");
  console.log("Prodotti e documenti riordinati.");
} catch (e) {
  await db.exec("ROLLBACK");
  console.error("Riordino non riuscito:", (e as Error).message);
  process.exitCode = 1;
}
await db.close();
