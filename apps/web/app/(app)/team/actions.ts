"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { LEVELS, ROLES, parseEnum, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

// Identity always comes from the verified session, never from the form. The database re-checks
// every permission (SQL functions + RLS); these actions only validate input shape.
async function run(sql: string, params: unknown[], okCode: string) {
  const id = await requireIdentity();
  let code = okCode;
  try {
    await withDb((db) => withTenant(db, id, (d) => d.query(sql, params), { allow: ["owner", "admin"] }));
  } catch (e) {
    const msg = (e as Error).message;
    code = /last owner/.test(msg) ? "last_owner" : /only an owner/.test(msg) ? "owner_only" : "forbidden";
  }
  revalidatePath("/team");
  redirect(`/team?r=${code}`);
}

const bad = () => redirect("/team?r=invalid");

export async function setRole(form: FormData) {
  const user = parseUuid(form.get("user"));
  const role = parseEnum(form.get("role"), ROLES);
  if (!user || !role) return bad();
  await run("SELECT app_set_member_role($1, $2)", [user, role], "role_changed");
}

export async function revokeSessions(form: FormData) {
  const user = parseUuid(form.get("user"));
  if (!user) return bad();
  await run("SELECT app_revoke_user_sessions($1, 'revocato dalla pagina Team')", [user], "sessions_revoked");
}

export async function removeMember(form: FormData) {
  const user = parseUuid(form.get("user"));
  if (!user || form.get("confirm") !== "RIMUOVI") return bad();
  await run("SELECT app_remove_member($1, 'rimosso dalla pagina Team')", [user], "member_removed");
}

export async function assignClient(form: FormData) {
  const client = parseUuid(form.get("client"));
  const user = parseUuid(form.get("user"));
  const level = parseEnum(form.get("level"), LEVELS);
  if (!client || !user || !level) return bad();
  await run("SELECT app_assign_client($1, $2, $3)", [client, user, level], "assigned");
}

export async function unassignClient(form: FormData) {
  const client = parseUuid(form.get("client"));
  const user = parseUuid(form.get("user"));
  if (!client || !user) return bad();
  await run("SELECT app_unassign_client($1, $2)", [client, user], "unassigned");
}
