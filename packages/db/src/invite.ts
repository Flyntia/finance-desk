// Usage (web app stopped): npm run consulente:invita -- --email <email> --nome "Nome Cognome" [--ruolo advisor|admin|analyst|viewer]
//                         npm run consulente:invita -- --email <email> --revoca   (annulla un invito non ancora usato)
// Creates a one-time invitation (valid 7 days) and prints the sign-up link to send to the colleague. Only the owner, through
// Claude, invites people: the app has no sign-up of its own.
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { createInvitation, migrate, type InviteRole, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const { values: a } = parseArgs({ options: { email: { type: "string" }, nome: { type: "string" }, ruolo: { type: "string" }, revoca: { type: "boolean" } } });
if (a.email && a.revoca) {
  const db0 = new PGlite(join(resolve(import.meta.dirname, "../../../.data"), "pglite")) as unknown as SqlClient & { close(): Promise<void> };
  await migrate(db0);
  const r = await db0.query("UPDATE invitations SET revoked_at = now() WHERE lower(email) = lower($1) AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id", [a.email]);
  console.log(r.rows.length ? "Invito annullato." : "Nessun invito aperto per questa email.");
  await db0.close();
  process.exit(0);
}
if (!a.email || !a.nome) { console.error('Uso: npm run consulente:invita -- --email <email> --nome "Nome Cognome"'); process.exit(1); }
const role = (a.ruolo ?? "advisor") as InviteRole;
if (!["admin", "advisor", "analyst", "viewer"].includes(role)) { console.error("Ruolo non valido."); process.exit(1); }
const db = new PGlite(join(resolve(import.meta.dirname, "../../../.data"), "pglite")) as unknown as SqlClient & { close(): Promise<void> };
await migrate(db);
const org = (await db.query<{ o: string }>(
  "SELECT m.organization_id AS o FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0]?.o;
if (!org) { console.error("Account del titolare non collegato."); process.exit(1); }
try {
  const { token, expiresAt } = await createInvitation(db, { orgId: org, email: a.email, name: a.nome, role });
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  console.log(`Invito creato per ${a.nome} (${a.email}), valido fino al ${new Date(expiresAt).toLocaleDateString("it-IT")}.`);
  console.log(`Link da inviare (una sola volta, non condividerlo con altri):\n${base}/invito/${token}`);
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
await db.close();
