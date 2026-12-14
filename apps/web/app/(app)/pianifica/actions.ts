"use server";
import { personalDataIn, runPlanner, type ChatTurn } from "@finance-desk/assistant";
import { getAiSettings, logAiActivity, productBriefByName, searchAll, visibleClientNames, withTenant, type TenantIdentity } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { serverConfigured } from "@/lib/assistant";

const PLANNERS = ["owner", "admin", "analyst", "advisor"] as const;
export interface PlanReply { ok: boolean; text: string; tools?: string[]; costUsd?: number }

const read = <T,>(id: TenantIdentity, fn: Parameters<typeof withTenant<T>>[2]) =>
  withDb((db) => withTenant(db, id, fn, { allow: [...PLANNERS], readOnly: true }));

export async function planAction(history: ChatTurn[]): Promise<PlanReply> {
  const id = await requireIdentity();
  if (!serverConfigured()) return { ok: false, text: "L'intelligenza artificiale non è ancora collegata: manca la chiave del servizio sul server." };
  const turns = history.filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.text === "string").slice(-20)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 6000) }));
  const last = turns.at(-1);
  if (!last || last.role !== "user" || last.text.trim().length < 3) return { ok: false, text: "Scrivi la situazione del cliente o la domanda." };
  const ctx = await read(id, async (d) => ({ settings: await getAiSettings(d), names: await visibleClientNames(d) })).catch(() => null);
  if (!ctx) return { ok: false, text: "Il tuo ruolo non può usare la pianificazione." };
  if (!ctx.settings.enabled) return { ok: false, text: "L'assistente AI è spento: il titolare lo accende dalla pagina Assistente." };
  if (ctx.settings.spentThisMonthUsd >= ctx.settings.monthlyBudgetUsd) return { ok: false, text: "Budget mensile dell'AI esaurito." };
  const found = turns.filter((t) => t.role === "user").flatMap((t) => personalDataIn(t.text, ctx.names));
  if (found.length) return { ok: false, text: `Togli i dati personali (${[...new Set(found)].join(", ")}): bastano età, cifre e obiettivi.` };
  let r;
  try {
    r = await runPlanner(turns, {
      search: (q) => read(id, async (d) => (await searchAll(d, q, 8)).map((h) => `[${h.type}] ${h.title}: ${h.snippet}`).join("\n") || "Nessun risultato."),
      product: (n) => read(id, (d) => productBriefByName(d, n)),
    });
  } catch (e) {
    console.error("[pianifica]", (e as Error).message);
    return { ok: false, text: "Il servizio AI non ha risposto. Riprova tra poco." };
  }
  await withDb((db) => withTenant(db, id, (d) => logAiActivity(d, {
    provider: "anthropic", model: r.model, purpose: "client_planning", status: r.status, question: last.text, answer: r.text,
    sourceDocumentIds: [], citations: [], inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: r.costUsd, personalDataIncluded: false,
  }), { allow: [...PLANNERS] })).catch(() => undefined);
  return { ok: r.status === "answered", text: r.text, tools: r.toolsUsed, costUsd: r.costUsd };
}
