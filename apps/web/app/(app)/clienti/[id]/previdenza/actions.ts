"use server";
import { redirect } from "next/navigation";
import { pensionGap, validatePension, type PensionResult } from "@finance-desk/engine";
import { parseEnum, parseUuid, withTenant } from "@finance-desk/db";
import { pensionDoc } from "@finance-desk/reports";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { generateReport, orgAndMe } from "@/lib/reports";
import { parsePension } from "./parse";

export type PensionState = { values: Record<string, string>; errors: string[]; result: PensionResult | null; assumptions: string[]; limits: string[]; formula: string };

/** Computes on the server and returns the result; nothing is stored. */
export async function computePensionAction(_: PensionState, form: FormData): Promise<PensionState> {
  await requireIdentity();
  const values = Object.fromEntries([...form.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));
  const { input } = parsePension(form);
  const errors = validatePension(input);
  if (errors.length) return { values, errors, result: null, assumptions: [], limits: [], formula: "" };
  const r = pensionGap(input);
  return { values, errors: [], result: r.value, assumptions: r.assumptions, limits: r.limits, formula: r.formula };
}

/** Freezes the inputs and result in an archived PDF. */
export async function pensionPdfAction(form: FormData) {
  const id = await requireIdentity();
  const clientId = parseUuid(form.get("client"));
  const audience = parseEnum(form.get("audience"), ["client", "internal"] as const) ?? "internal";
  if (!clientId) redirect("/clienti");
  const { input, notes } = parsePension(form);
  if (validatePension(input).length) redirect(`/clienti/${clientId}/previdenza?r=invalid`);
  const r = pensionGap(input);
  const rid = await withDb((db) => withTenant(db, id, async (d) => {
    const c = (await d.query<{ n: string }>("SELECT display_name AS n FROM clients WHERE id = $1", [clientId])).rows[0];
    if (!c) return null;
    const { orgName, me } = await orgAndMe(d);
    const data = { orgName, preparedBy: me, clientName: c.n, input, result: r.value, formula: r.formula, assumptions: r.assumptions, limits: r.limits, notes };
    return generateReport(d, id.organizationId, (ref, at) => pensionDoc(data, audience, ref, at), { clientId, sessionId: null, kind: "pension", audience, content: data });
  }, { allow: ["owner", "admin", "advisor"] })).catch(() => null);
  redirect(rid ? `/report/${rid}` : `/clienti/${clientId}/previdenza?r=forbidden`);
}
