// Usage (web app stopped): npm run consulente:profilo -- --utente <email di accesso> [--titolo "..."] [--telefono "..."]
//   [--email "..."] [--ufficio "..."] [--sito "..."] [--logo /percorso/logo.png | --logo nessuno]
// Sets the card printed on the reports of one advisor. Changes are made only this way (through Claude), not in the app.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { imageMime, migrate, setAdvisorProfile, type ProfileFields, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const { values: a } = parseArgs({ options: { utente: { type: "string" }, titolo: { type: "string" }, telefono: { type: "string" }, email: { type: "string" }, ufficio: { type: "string" }, sito: { type: "string" }, logo: { type: "string" } } });
if (!a.utente) { console.error("Indica --utente con l'email di accesso del consulente."); process.exit(1); }
const ROOT = resolve(import.meta.dirname, "../../../.data");
const db = new PGlite(join(ROOT, "pglite")) as unknown as SqlClient & { close(): Promise<void> };
await migrate(db);
const who = (await db.query<{ user_id: string; organization_id: string }>(
  "SELECT m.user_id, m.organization_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE lower(u.email) = lower($1)", [a.utente])).rows;
if (!who.length) { console.error("Nessun utente con questa email."); process.exit(1); }
const f: ProfileFields = { title: a.titolo, phone: a.telefono, email: a.email, office: a.ufficio, website: a.sito };
if (a.logo === "nessuno") f.logo = null;
else if (a.logo) {
  const bytes = new Uint8Array(readFileSync(a.logo));
  const mime = imageMime(bytes);
  if (!mime || bytes.length > 2 * 1024 * 1024) { console.error("Il logo deve essere un PNG o JPEG fino a 2 MB."); process.exit(1); }
  const sha = createHash("sha256").update(bytes).digest("hex");
  for (const w of who) {
    const key = `${w.organization_id}/${sha}.${mime === "image/png" ? "png" : "jpg"}`;
    const path = join(ROOT, "files", key);
    if (!existsSync(path)) { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, bytes); }
    f.logo = { key, mime };
  }
}
for (const w of who) await setAdvisorProfile(db, w.organization_id, w.user_id, f);
console.log(`Profilo aggiornato (${who.length} studio/i).`);
await db.close();
