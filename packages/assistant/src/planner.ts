import Anthropic from "@anthropic-ai/sdk";
import { pensionDeduction, simulateLumpSum, simulatePacPlan, simulateWithdrawals } from "@finance-desk/engine";
import { costUsd } from "./pricing.ts";
import { ANTHROPIC_MODEL } from "./anthropic.ts";

/** Conversation with the advisor to build a plan for a client. Numbers come only from the deterministic engine (tools). */
export const PLANNER_PROMPT = `Sei l'assistente di pianificazione di un consulente finanziario abilitato all'offerta fuori sede di Banca Generali Private. Parli con il consulente, non con il cliente. Rispondi in italiano semplice, frasi brevi, senza gergo inutile.

Come lavori:
- Organizza il ragionamento con il metodo dei cassetti: Quotidiano, Riserva, Protezione, Crescita, Pensione (più Successione quando serve).
- Proponi solo prodotti e servizi della gamma Banca Generali presenti nel catalogo: prima di citarne uno usa cerca_gamma o scheda_prodotto e usa i dati che trovi (minimi, costi, caratteristiche). Se un dato non c'è, dillo.
- Ogni numero (capitali futuri, rate, risparmi fiscali, durata di un capitale) va calcolato con gli strumenti di simulazione: non fare calcoli a mente. Dichiara sempre il rendimento ipotizzato e che è un'ipotesi, non una promessa.
- Se mancano informazioni importanti (età, reddito, patrimonio, obiettivi, orizzonte, tolleranza alle perdite, esigenze di liquidità e successione), fai al massimo 3 domande precise prima di proporre.

Formato della proposta: 1) situazione in due righe; 2) i bisogni per cassetto; 3) per ogni bisogno una o due ipotesi dalla gamma, con il perché e i numeri principali; 4) simulazioni; 5) cosa verificare prima di proporre (KID in vigore, questionario MiFID/IDD, documenti da consegnare); 6) domande da fare al cliente.

Limiti che rispetti sempre: sono ipotesi di lavoro per il consulente. Non dire che un prodotto è "adatto" o "adeguato" al cliente: lo decide il consulente con la valutazione di adeguatezza. Non garantire rendimenti. Non chiedere e non usare nomi, codici fiscali, IBAN, indirizzi o altri dati personali: bastano età, cifre e obiettivi.`;

export interface PlannerData {
  search(query: string): Promise<string>;
  product(name: string): Promise<string>;
}
export interface ChatTurn { role: "user" | "assistant"; text: string }
export interface PlannerResult { status: "answered" | "refused" | "error"; text: string; toolsUsed: string[]; model: string; inputTokens: number; outputTokens: number; costUsd: number }

const n = (props: Record<string, string>, required: string[]) => ({
  type: "object" as const, additionalProperties: false, required,
  properties: Object.fromEntries(Object.entries(props).map(([k, d]) => [k, { type: "number", description: d }])),
});
export const PLANNER_TOOLS: Anthropic.Beta.BetaTool[] = [
  { name: "cerca_gamma", description: "Cerca nel catalogo Banca Generali (prodotti, schede, documenti ufficiali, archivio). Usalo per trovare i prodotti adatti a un bisogno o per verificare un dato.", input_schema: { type: "object", additionalProperties: false, required: ["domanda"], properties: { domanda: { type: "string", description: "parole chiave, es. 'polizza successione', 'PAC rata minima'" } } } },
  { name: "scheda_prodotto", description: "Scheda completa di un prodotto della gamma (a cosa serve, per chi, costi, rischi, fatti, domande frequenti).", input_schema: { type: "object", additionalProperties: false, required: ["nome"], properties: { nome: { type: "string", description: "nome del prodotto, es. 'BG Stile Esclusivo'" } } } },
  { name: "simula_pac", description: "Simula un piano di accumulo: valore futuro, versato, guadagno, netto dopo il 26%.", input_schema: n({ rata_mensile: "euro al mese", anni: "durata in anni", rendimento_pct: "rendimento annuo lordo ipotizzato in %", versamento_iniziale: "euro, opzionale", commissione_ingresso_pct: "%, opzionale", costi_annui_pct: "% annuo dal KID, opzionale" }, ["rata_mensile", "anni", "rendimento_pct"]) },
  { name: "simula_versamento_unico", description: "Simula un versamento unico: valore futuro, guadagno, netto dopo il 26%.", input_schema: n({ capitale: "euro", anni: "durata", rendimento_pct: "rendimento annuo ipotizzato in %", commissione_ingresso_pct: "%, opzionale", costi_annui_pct: "% annuo, opzionale" }, ["capitale", "anni", "rendimento_pct"]) },
  { name: "durata_capitale", description: "Per quanti anni un capitale paga un prelievo annuo fisso (decumulo).", input_schema: n({ capitale: "euro", prelievo_annuo: "euro l'anno", rendimento_pct: "rendimento annuo ipotizzato in %" }, ["capitale", "prelievo_annuo", "rendimento_pct"]) },
  { name: "risparmio_previdenza", description: "Tasse risparmiate deducendo i versamenti alla previdenza complementare (limite 5.300 € dal 2026).", input_schema: n({ versamento_annuo: "euro l'anno", aliquota_marginale_pct: "23, 35 o 43" }, ["versamento_annuo", "aliquota_marginale_pct"]) },
];

type In = Record<string, unknown>;
const num = (x: In, k: string): number | undefined => (typeof x[k] === "number" ? (x[k] as number) : undefined);

export async function runTool(name: string, input: In, data: PlannerData): Promise<string> {
  try {
    switch (name) {
      case "cerca_gamma": return await data.search(String(input.domanda ?? ""));
      case "scheda_prodotto": return await data.product(String(input.nome ?? ""));
      case "simula_pac": {
        const r = simulatePacPlan({ monthly: num(input, "rata_mensile")!, years: num(input, "anni")!, ratePct: num(input, "rendimento_pct")!, initial: num(input, "versamento_iniziale"), entryFeePct: num(input, "commissione_ingresso_pct"), annualCostPct: num(input, "costi_annui_pct") });
        const { rows, ...v } = r.value; return JSON.stringify({ ...v, ultimi_anni: rows.slice(-3), ipotesi: r.assumptions, limiti: r.limits });
      }
      case "simula_versamento_unico": {
        const r = simulateLumpSum({ capital: num(input, "capitale")!, years: num(input, "anni")!, ratePct: num(input, "rendimento_pct")!, entryFeePct: num(input, "commissione_ingresso_pct"), annualCostPct: num(input, "costi_annui_pct") });
        const { rows, ...v } = r.value; return JSON.stringify({ ...v, ultimi_anni: rows.slice(-3), ipotesi: r.assumptions, limiti: r.limits });
      }
      case "durata_capitale": {
        const r = simulateWithdrawals({ capital: num(input, "capitale")!, yearlyWithdrawal: num(input, "prelievo_annuo")!, ratePct: num(input, "rendimento_pct")! });
        return JSON.stringify({ anni: r.value.years ?? "oltre 60", ipotesi: r.assumptions });
      }
      case "risparmio_previdenza": {
        const r = pensionDeduction({ yearlyContribution: num(input, "versamento_annuo")!, marginalRatePct: num(input, "aliquota_marginale_pct")! });
        return JSON.stringify({ ...r.value, ipotesi: r.assumptions, limiti: r.limits });
      }
      default: return "Strumento sconosciuto.";
    }
  } catch (e) {
    return `Errore: ${(e as Error).message}`;
  }
}

export async function runPlanner(history: readonly ChatTurn[], data: PlannerData, client = new Anthropic()): Promise<PlannerResult> {
  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.text }));
  const used: string[] = [];
  let inTok = 0, outTok = 0, cost = 0, model = ANTHROPIC_MODEL;
  for (let step = 0; step < 10; step++) {
    const msg = await client.beta.messages.create({
      model: ANTHROPIC_MODEL, max_tokens: 6000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      thinking: { type: "adaptive" }, output_config: { effort: "medium" },
      system: [{ type: "text", text: PLANNER_PROMPT, cache_control: { type: "ephemeral" } }], tools: PLANNER_TOOLS, messages,
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    model = msg.model;
    inTok += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
    outTok += msg.usage.output_tokens;
    cost += costUsd(msg.model, msg.usage);
    const base = { toolsUsed: used, model, inputTokens: inTok, outputTokens: outTok, costUsd: cost };
    if (msg.stop_reason === "refusal") return { status: "refused", text: "La richiesta non può essere elaborata. Riformulala.", ...base };
    messages.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });
    const calls = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (msg.stop_reason !== "tool_use" || calls.length === 0) {
      const text = msg.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
      return { status: "answered", text: text || "Nessuna risposta.", ...base };
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      used.push(c.name);
      results.push({ type: "tool_result", tool_use_id: c.id, content: (await runTool(c.name, (c.input ?? {}) as In, data)).slice(0, 12000) });
    }
    messages.push({ role: "user", content: results });
  }
  return { status: "error", text: "Troppi passaggi: prova a fare una domanda più precisa.", toolsUsed: used, model, inputTokens: inTok, outputTokens: outTok, costUsd: cost };
}
