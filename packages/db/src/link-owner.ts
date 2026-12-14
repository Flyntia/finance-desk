// Usage (app stopped): npm run link:owner -- <email> <Supabase user UID> [display name]
// Links the Supabase account to the owner of the first firm (after db:reset the seed has only synthetic users).
import { PGlite } from "@electric-sql/pglite";
import { resolve } from "node:path";
import { assertServerStopped, DATA_DIR } from "./local.ts";
assertServerStopped();
const [email, uid, name = "Titolare"] = process.argv.slice(2);
if (!email || !uid || !/^[0-9a-f-]{36}$/.test(uid)) { console.error("Uso: link-owner.ts <email> <UID>"); process.exit(1); }
const db = new PGlite(resolve(DATA_DIR, "pglite"));
const r = await db.query<{ id: string }>(
  `UPDATE users SET auth_subject = $1, email = $2, display_name = $3 WHERE id = (SELECT m.user_id FROM memberships m WHERE m.role = 'owner' ORDER BY m.organization_id, m.user_id LIMIT 1)
   RETURNING id`, [uid, email, name]);
console.log(r.rows.length ? `Account ${email} collegato al titolare.` : "Nessun titolare trovato.");
await db.close();
