import type { SqlClient } from "./index.ts";

export interface AdvisorProfile {
  name: string; title: string | null; phone: string | null; email: string | null; office: string | null; website: string | null;
  logo: { key: string; mime: "image/png" | "image/jpeg" } | null;
}

/** The signed-in advisor's card (RLS: own firm only). Without a profile, just the name. */
export async function myAdvisorProfile(d: SqlClient): Promise<AdvisorProfile> {
  const r = (await d.query<{ name: string; title: string | null; phone: string | null; email: string | null; office: string | null; website: string | null; k: string | null; m: "image/png" | "image/jpeg" | null }>(
    `SELECT u.display_name AS name, p.title, p.phone, p.email, p.office, p.website, p.logo_storage_key AS k, p.logo_mime AS m
       FROM users u LEFT JOIN advisor_profiles p ON p.user_id = u.id AND p.organization_id = app_current_org_id()
      WHERE u.id = app_current_user_id()`)).rows[0];
  return {
    name: r?.name ?? "", title: r?.title ?? null, phone: r?.phone ?? null, email: r?.email ?? null, office: r?.office ?? null, website: r?.website ?? null,
    logo: r?.k && r.m ? { key: r.k, mime: r.m } : null,
  };
}

export type ProfileFields = Partial<Record<"title" | "phone" | "email" | "office" | "website", string | null>> & { logo?: { key: string; mime: "image/png" | "image/jpeg" } | null };

/** Owner's tool only (database owner connection): sets the card of one advisor. Undefined fields are kept. */
export async function setAdvisorProfile(db: SqlClient, orgId: string, userId: string, f: ProfileFields): Promise<void> {
  await db.query("INSERT INTO advisor_profiles (organization_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [orgId, userId]);
  for (const k of ["title", "phone", "email", "office", "website"] as const) {
    if (f[k] !== undefined) await db.query(`UPDATE advisor_profiles SET ${k} = $3, updated_at = now() WHERE organization_id = $1 AND user_id = $2`, [orgId, userId, f[k] || null]);
  }
  if (f.logo !== undefined) {
    await db.query("UPDATE advisor_profiles SET logo_storage_key = $3, logo_mime = $4, updated_at = now() WHERE organization_id = $1 AND user_id = $2",
      [orgId, userId, f.logo?.key ?? null, f.logo?.mime ?? null]);
  }
}

/** PNG or JPEG by signature; anything else is refused. */
export function imageMime(b: Uint8Array): "image/png" | "image/jpeg" | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}
