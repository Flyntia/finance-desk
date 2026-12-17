"use server";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { acceptInvitation, openInvitation, profileProblem, type SignupProfile } from "@finance-desk/db";
import { validateLogo } from "@finance-desk/reports";
import { withDb } from "@/lib/db";
import { saveFile, storageKeyFor } from "@/lib/storage";

export interface SignupState { error: string | null }

const ADMIN = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return url && key.length > 20 ? { url, key } : null;
};

/** Creates the sign-in account at the identity provider (server only, secret key never sent to the browser). */
async function createAuthUser(email: string, password: string, name: string): Promise<{ id: string } | { error: string }> {
  const a = ADMIN();
  if (!a) return { error: "Le registrazioni non sono ancora attive: avvisa il titolare." };
  const res = await fetch(`${a.url}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: a.key, authorization: `Bearer ${a.key}`, "content-type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name } }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!res) return { error: "Servizio di accesso non raggiungibile: riprova tra poco." };
  if (res.status === 422 || res.status === 409) return { error: "Esiste già un account con questa email: chiedi al titolare." };
  if (!res.ok) return { error: "Non è stato possibile creare l'account: riprova o avvisa il titolare." };
  const u = (await res.json()) as { id?: string };
  return u.id ? { id: u.id } : { error: "Risposta non valida dal servizio di accesso." };
}

async function deleteAuthUser(id: string): Promise<void> {
  const a = ADMIN();
  if (!a) return;
  await fetch(`${a.url}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: { apikey: a.key, authorization: `Bearer ${a.key}` } }).catch(() => null);
}

export async function signupAction(token: string, _prev: SignupState, form: FormData): Promise<SignupState> {
  const inv = await withDb((db) => openInvitation(db, token));
  if (!inv) return { error: "Invito non valido o scaduto: chiedi al titolare un nuovo invito." };
  const s = (k: string) => String(form.get(k) ?? "").trim();
  const profile: SignupProfile = { name: s("name"), title: s("title"), phone: s("phone"), email: s("email"), office: s("office"), website: s("website") || null };
  const problem = profileProblem(profile);
  if (problem) return { error: problem };
  const password = String(form.get("password") ?? "");
  if (password.length < 12) return { error: "La password deve avere almeno 12 caratteri." };
  if (password !== String(form.get("password2") ?? "")) return { error: "Le due password non coincidono." };
  const file = form.get("logo");
  let logo: { bytes: Uint8Array; mime: "image/png" | "image/jpeg" } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > 2 * 1024 * 1024) return { error: "Il logo deve essere al massimo di 2 MB." };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = await validateLogo(bytes);
    if (!mime) return { error: "Il logo deve essere un'immagine PNG o JPEG." };
    logo = { bytes, mime };
  }
  const created = await createAuthUser(inv.email, password, profile.name);
  if ("error" in created) return { error: created.error };
  try {
    if (logo) {
      const key = storageKeyFor(inv.orgId, createHash("sha256").update(logo.bytes).digest("hex"), logo.mime === "image/png" ? "png" : "jpg");
      await saveFile(key, logo.bytes);
      profile.logo = { key, mime: logo.mime };
    }
    await withDb((db) => acceptInvitation(db, token, created.id, profile));
  } catch (e) {
    await deleteAuthUser(created.id); // no half-made accounts
    return { error: e instanceof Error && /invito|account/i.test(e.message) ? e.message : "Registrazione non completata: riprova." };
  }
  redirect("/login?r=benvenuto");
}
