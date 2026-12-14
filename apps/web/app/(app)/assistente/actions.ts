"use server";
import { redirect } from "next/navigation";
import { runAssistant } from "@finance-desk/assistant";
import { assistantSources, getAiSettings, logAiActivity, mentionsAnyClient, saveAiSettings, visibleClientNames, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { providerFromEnv } from "@/lib/assistant";

const ASKERS = ["owner", "admin", "analyst", "advisor"] as const;

export async function askAction(form: FormData) {
  const id = await requireIdentity();
  const question = String(form.get("question") ?? "").trim();
  if (question.length < 5 || question.length > 2000) redirect("/assistente?r=invalid");
  const provider = providerFromEnv();
  // 1) read settings, sources and names (short read-only transaction) 2) call the provider outside any transaction 3) log
  const ctx = await withDb((db) => withTenant(db, id, async (d) => ({
    settings: await getAiSettings(d), sources: await assistantSources(d), names: await visibleClientNames(d),
    mentions: await mentionsAnyClient(d, question),
  }), { allow: [...ASKERS], readOnly: true })).catch(() => null);
  if (!ctx) redirect("/assistente?r=forbidden");
  const r = await runAssistant({ question, sources: ctx.sources, clientNames: ctx.names, mentionsClient: ctx.mentions, enabled: ctx.settings.enabled,
    monthlyBudgetUsd: ctx.settings.monthlyBudgetUsd, spentThisMonthUsd: ctx.settings.spentThisMonthUsd, provider });
  if (r.status === "blocked_disabled" || r.status === "no_sources") redirect(`/assistente?r=${r.status}`);
  const logId = await withDb((db) => withTenant(db, id, (d) => logAiActivity(d, {
    provider: provider?.name ?? "none", model: r.model ?? provider?.model ?? "none", purpose: "product_document_qa",
    status: r.status as "answered" | "refused" | "blocked_budget" | "blocked_personal_data" | "error",
    question: r.storedQuestion, answer: r.parts.length ? r.parts.map((p) => p.text).join("") : r.message,
    sourceDocumentIds: r.usedSources.map((s) => s.documentId), citations: r.parts,
    inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: r.costUsd, personalDataIncluded: false,
  }), { allow: [...ASKERS] }));
  redirect(`/assistente?a=${logId}`);
}

export async function aiSettingsAction(form: FormData) {
  const id = await requireIdentity();
  const budget = Number(String(form.get("budget") ?? "").replace(",", "."));
  try {
    await withDb((db) => withTenant(db, id, (d) => saveAiSettings(d, form.get("enabled") === "on", budget), { allow: ["owner", "admin"] }));
  } catch (e) {
    redirect(`/assistente?r=${e instanceof RangeError ? "invalid_budget" : "forbidden"}`);
  }
  redirect("/assistente?r=settings_saved");
}
