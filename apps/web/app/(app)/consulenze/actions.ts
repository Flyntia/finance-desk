"use server";
import { redirect } from "next/navigation";
import {
  compareProducts, createSession, deleteDraftSession, finalizeSession, getSession, parseUuid, productsForSession, saveSessionDraft, withTenant,
  catalog, parseEnum,
} from "@finance-desk/db";
import { comparisonDoc, productSheetDoc, proposalDoc, type ProposalSnapshot } from "@finance-desk/reports";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { generateReport, orgAndMe } from "@/lib/reports";
import { IT_TAX_2026, computeSession } from "./compute";
import { parseDraft } from "./parse";

const WRITERS = ["owner", "admin", "advisor"] as const;

export async function newSessionAction(form: FormData) {
  const id = await requireIdentity();
  const clientId = parseUuid(form.get("client"));
  if (!clientId) redirect("/clienti?r=invalid");
  let sid: string;
  try {
    sid = await withDb((db) => withTenant(db, id, (d) => createSession(d, clientId, String(form.get("title") ?? "")), { allow: [...WRITERS] }));
  } catch {
    redirect(`/clienti/${clientId}?r=forbidden`);
  }
  redirect(`/consulenze/${sid}`);
}

export async function saveDraftAction(form: FormData) {
  const id = await requireIdentity();
  const sid = parseUuid(form.get("session"));
  if (!sid) redirect("/clienti?r=invalid");
  let draft;
  try {
    draft = parseDraft(form);
  } catch (e) {
    redirect(`/consulenze/${sid}?e=${encodeURIComponent(e instanceof RangeError ? e.message.slice(0, 120) : "Dati non validi.")}`);
  }
  const productIds = form.getAll("product").map(parseUuid).filter((x): x is string => !!x);
  if (productIds.length > 4) redirect(`/consulenze/${sid}?e=${encodeURIComponent("Al massimo 4 prodotti.")}`);
  let ok: boolean;
  try {
    ok = await withDb((db) => withTenant(db, id, (d) => saveSessionDraft(d, sid, { inputs: draft as unknown as Record<string, unknown>, productIds, notes: String(form.get("notes") ?? "") }), { allow: [...WRITERS] }));
  } catch { ok = false; }
  redirect(`/consulenze/${sid}?r=${ok ? "saved" : "forbidden"}`);
}

export async function deleteDraftAction(form: FormData) {
  const id = await requireIdentity();
  const sid = parseUuid(form.get("session"));
  if (!sid) redirect("/clienti");
  const clientId = await withDb((db) => withTenant(db, id, async (d) => {
    const s = await getSession(d, sid);
    if (!s || !(await deleteDraftSession(d, sid))) return null;
    return s.clientId;
  }, { allow: [...WRITERS] })).catch(() => null);
  redirect(clientId ? `/clienti/${clientId}?r=saved` : `/consulenze/${sid}?r=forbidden`);
}

/** Freezes the session: verified facts, costs, assumptions and results are copied into the snapshot, in one transaction. */
export async function finalizeAction(form: FormData) {
  const id = await requireIdentity();
  const sid = parseUuid(form.get("session"));
  if (!sid) redirect("/clienti");
  const res = await withDb((db) => withTenant(db, id, async (d) => {
    const s = await getSession(d, sid);
    if (!s || !s.canWrite || s.status !== "draft") return "forbidden";
    const c = await computeSession(d, s);
    if (!c.draft || !c.result) return c.error ?? "Compila e salva la consulenza prima di finalizzarla.";
    const { orgName, me } = await orgAndMe(d);
    const snapshot: ProposalSnapshot = {
      version: 1, createdAt: new Date().toISOString(), orgName, advisorName: s.advisorName || me, clientName: s.clientName, sessionTitle: s.title,
      input: c.draft.advisory, alternatives: c.result.value,
      products: c.products.map((p) => ({ name: p.name, issuer: p.issuer, facts: p.facts.map(({ label, value, unit, source }) => ({ label, value, unit, source })) })),
      formula: c.result.formula, assumptions: c.result.assumptions, limits: c.result.limits,
      assumptionSet: { id: IT_TAX_2026.id, version: IT_TAX_2026.version },
      hasUnverifiedAssumptions: c.result.assumptions.some((a) => a.includes("DA VERIFICARE")), notes: s.notes, excluded: c.excluded,
    };
    return (await finalizeSession(d, sid, snapshot as unknown as Record<string, unknown>)) ? "finalized" : "forbidden";
  }, { allow: [...WRITERS] })).catch(() => "forbidden");
  redirect(res === "finalized" || res === "forbidden" ? `/consulenze/${sid}?r=${res}` : `/consulenze/${sid}?e=${encodeURIComponent(res)}`);
}

export async function proposalPdfAction(form: FormData) {
  const id = await requireIdentity();
  const sid = parseUuid(form.get("session"));
  const audience = parseEnum(form.get("audience"), ["client", "internal"] as const);
  if (!sid || !audience) redirect("/clienti");
  const rid = await withDb((db) => withTenant(db, id, async (d) => {
    const s = await getSession(d, sid);
    if (!s || s.status !== "finalized" || !s.snapshot) return null;
    const snap = s.snapshot as unknown as ProposalSnapshot;
    return generateReport(d, id.organizationId, (ref, at) => proposalDoc(snap, audience, ref, at),
      { clientId: s.clientId, sessionId: s.id, kind: "proposal", audience, content: { snapshot: snap, audience } });
  }, { allow: [...WRITERS] })).catch(() => null);
  if (!rid) redirect(`/consulenze/${sid}?r=forbidden`);
  redirect(`/consulenze/${sid}?r=pdf&pdf=${rid}`);
}

/** Comparison or product sheet PDF (verified data only). Optional client: then it is filed on the client. */
export async function productPdfAction(form: FormData) {
  const id = await requireIdentity();
  const ids = form.getAll("id").map(parseUuid).filter((x): x is string => !!x);
  const audience = parseEnum(form.get("audience"), ["client", "internal"] as const) ?? "internal";
  const clientId = parseUuid(form.get("client"));
  const back = String(form.get("back") ?? "/prodotti");
  const safeBack = /^\/prodotti(\/[0-9a-f-]{36}|\/confronta\?[\w=&%-]*)?$/.test(back) ? back : "/prodotti";
  if (ids.length < 1 || ids.length > 4) redirect(safeBack);
  const rid = await withDb((db) => withTenant(db, id, async (d) => {
    const { orgName, me } = await orgAndMe(d);
    let clientName: string | null = null;
    if (clientId) {
      clientName = (await d.query<{ n: string }>("SELECT display_name AS n FROM clients WHERE id = $1", [clientId])).rows[0]?.n ?? null;
      if (!clientName) return null;
    }
    if (ids.length === 1) {
      const [p] = await productsForSession(d, ids);
      const prod = (await catalog(d)).find((x) => x.id === ids[0]);
      if (!p || !prod) return null;
      const data = { orgName, preparedBy: me, product: { name: prod.name, issuer: prod.issuer, category: prod.category }, facts: p.facts.map(({ label, value, unit, source }) => ({ label, value, unit, source })) };
      return generateReport(d, id.organizationId, (ref, at) => productSheetDoc(data, audience, ref, at), { clientId, sessionId: null, kind: "product_sheet", audience, content: data });
    }
    const c = await compareProducts(d, ids);
    if (!c) return null;
    const data = {
      orgName, preparedBy: me, clientName, products: c.products.map((p) => ({ name: p.name, issuer: p.issuer })),
      rows: c.rows.map((r) => ({ label: r.label, cells: r.cells.map((x) => (x ? { value: x.value, unit: x.unit, source: `${x.documentName}${x.documentDate ? ` del ${x.documentDate}` : ""}, pag. ${x.page ?? "—"}` } : null)) })),
    };
    return generateReport(d, id.organizationId, (ref, at) => comparisonDoc(data, audience, ref, at), { clientId, sessionId: null, kind: "comparison", audience, content: data });
  })).catch(() => null);
  if (!rid) redirect(`${safeBack}${safeBack.includes("?") ? "&" : "?"}r=forbidden`);
  redirect(`/report/${rid}`);
}
