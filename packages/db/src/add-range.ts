// Usage (app stopped): npm run range:bg — adds the official-range products missing from the legacy archive, puts their
// official pages under automatic monitoring and removes the synthetic demo product from the catalog.
import { PGlite } from "@electric-sql/pglite";
import { resolve } from "node:path";
import { importLegacy } from "./legacy.ts";
import { assertServerStopped, DATA_DIR } from "./local.ts";
import { BGVITA_RANGE, OFFICIAL_RANGE, officialPages, officialRangeImport } from "./range-bg.ts";
assertServerStopped();

const db = new PGlite(resolve(DATA_DIR, "pglite"));
const org = (await db.query<{ o: string }>("SELECT m.organization_id AS o FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0]?.o;
if (!org) { console.error("Account del titolare non collegato."); process.exit(1); }
const r = await importLegacy(db as never, org, officialRangeImport());
for (const url of officialPages()) {
  const ids = (await db.query<{ id: string }>(`SELECT product_id AS id FROM legacy_knowledge WHERE organization_id = $1 AND kind = 'product' AND content->>'link' = $2`, [org, url.replace(/%C3%A0/g, "à")])).rows.map((x) => x.id);
  const title = [...OFFICIAL_RANGE, ...BGVITA_RANGE].find((e) => url.endsWith(encodeURI(e.page)))?.name ?? "Banca Generali Private";
  await db.query(`INSERT INTO source_watch (organization_id, url, title, official, product_ids) VALUES ($1, $2, $3, true, $4)
                  ON CONFLICT (organization_id, url) DO UPDATE SET title = EXCLUDED.title, product_ids = EXCLUDED.product_ids`, [org, url, `Pagina ufficiale: ${title}`, ids]);
}
try { await db.query("DELETE FROM products WHERE organization_id = $1 AND name LIKE 'Fondo Demo%'", [org]); } catch { console.log("Prodotto demo collegato ad altri dati: lasciato."); }
console.log(`Gamma ufficiale: ${r.products} prodotti e servizi aggiunti o aggiornati, ${officialPages().length} pagine ufficiali sotto controllo.`);
await db.close();
