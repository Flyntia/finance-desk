import { personalDataIn } from "./guard.ts";
import { estimateCostUsd } from "./pricing.ts";
import { selectSources } from "./retrieve.ts";
import type { AnswerPart, AssistantProvider, SourceDoc } from "./types.ts";

export type RunStatus = "answered" | "refused" | "no_sources" | "blocked_budget" | "blocked_personal_data" | "blocked_disabled" | "error";

export interface RunResult {
  status: RunStatus;
  message: string;
  parts: AnswerPart[];
  /** Whether a request was sent to the provider (only then is it logged with tokens and cost). */
  sent: boolean;
  usedSources: SourceDoc[];
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Question as it may be stored: replaced when it contained personal data. */
  storedQuestion: string;
}

export interface RunInput {
  question: string;
  sources: readonly SourceDoc[];
  clientNames: readonly string[];
  /** Result of the database check over all clients of the firm (see app_text_mentions_client). */
  mentionsClient?: boolean;
  enabled: boolean;
  monthlyBudgetUsd: number;
  spentThisMonthUsd: number;
  provider: AssistantProvider | null;
}

const empty = { parts: [], sent: false, usedSources: [], model: null, inputTokens: 0, outputTokens: 0, costUsd: 0 };

export async function runAssistant(x: RunInput): Promise<RunResult> {
  const question = x.question.trim().slice(0, 2000);
  if (!x.provider || !x.enabled) {
    return { ...empty, status: "blocked_disabled", storedQuestion: question,
      message: "L'assistente non è attivo. Lo attiva il titolare dello studio, dopo aver configurato il servizio sul server." };
  }
  const pd = personalDataIn(question, x.clientNames);
  if (x.mentionsClient && !pd.includes("nome di un cliente")) pd.push("nome di un cliente");
  if (pd.length) {
    return { ...empty, status: "blocked_personal_data", storedQuestion: "[domanda non inviata: conteneva dati personali]",
      message: `Domanda non inviata: contiene ${pd.join(", ")}. L'assistente risponde solo su documenti di prodotto: riformula senza dati dei clienti.` };
  }
  const used = selectSources(question, x.sources);
  if (!used.length) {
    return { ...empty, status: "no_sources", storedQuestion: question,
      message: "Nessun documento di prodotto dello studio corrisponde alla domanda: non ho inviato nulla. Prova a indicare il nome del prodotto o il tema (costi, rischio, periodo di detenzione...)." };
  }
  const chars = used.reduce((n, s) => n + s.pages.reduce((m, p) => m + p.text.length, 0) + 500, 3000 + question.length);
  const estimate = estimateCostUsd(x.provider.model, chars, 4000);
  if (x.spentThisMonthUsd + estimate > x.monthlyBudgetUsd) {
    return { ...empty, status: "blocked_budget", storedQuestion: question,
      message: `Budget mensile raggiunto: spesi ${x.spentThisMonthUsd.toFixed(2)} $ su ${x.monthlyBudgetUsd.toFixed(2)} $ (questa domanda costerebbe fino a circa ${estimate.toFixed(2)} $). Il titolare può aumentarlo.` };
  }
  try {
    const r = await x.provider.answer(question, used);
    const cited = r.parts.some((p) => p.citations.length);
    return {
      status: r.status, parts: r.parts, sent: true, usedSources: used, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens,
      costUsd: r.costUsd, storedQuestion: question,
      message: r.status === "refused" ? "Il servizio ha rifiutato la domanda. Riformulala restando sui documenti di prodotto."
        : cited ? "Risposta basata sui documenti citati: verifica sempre le fonti prima di usarla." : "Risposta senza citazioni: non usarla come fonte, verifica sui documenti.",
    };
  } catch (e) {
    return { ...empty, status: "error", sent: true, usedSources: used, model: x.provider.model, storedQuestion: question,
      message: `Il servizio AI non ha risposto (${e instanceof Error ? e.name : "errore"}). Nessuna risposta generata.` };
  }
}
