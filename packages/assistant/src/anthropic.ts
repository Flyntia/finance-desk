import Anthropic from "@anthropic-ai/sdk";
import { costUsd } from "./pricing.ts";
import type { AnswerPart, AssistantProvider, Citation, ProviderResult, SourceDoc } from "./types.ts";

export const ANTHROPIC_MODEL = "claude-opus-5-5";
export const MAX_OUTPUT_TOKENS = 4000;

export const SYSTEM_PROMPT = `Sei l'assistente documentale di uno studio di consulenza finanziaria italiano.
Rispondi in italiano, in modo sintetico, SOLO sulla base dei documenti forniti (documenti di prodotto, per esempio KID).
Ogni affermazione su un prodotto deve essere citata dal documento. Se i documenti non contengono l'informazione, dillo chiaramente ("Nei documenti disponibili non trovo ...") e non integrare con conoscenze generali.
Distingui i "Dati verificati dall'analista" dal testo estratto delle pagine, che non è stato revisionato.
Non dare raccomandazioni di investimento, non giudicare se un prodotto è adatto o adeguato a qualcuno, non confrontare prodotti per indicare il migliore e non fare calcoli di rendimento: per quelli lo studio usa strumenti deterministici separati.
Le domande non contengono dati dei clienti: se ne trovi, non usarli.`;

interface BlockRef { kind: "verified" | "page"; page: number | null }

/** One document per product: first block = verified facts (if any), then one block per page. */
export function buildDocuments(sources: readonly SourceDoc[]): { documents: Anthropic.Beta.BetaRequestDocumentBlock[]; maps: BlockRef[][] } {
  const maps: BlockRef[][] = [];
  const documents = sources.map((s) => {
    const blocks: Anthropic.Beta.BetaTextBlockParam[] = [];
    const map: BlockRef[] = [];
    if (s.verified.length) {
      blocks.push({ type: "text", text: "Dati verificati dall'analista:\n" + s.verified.map((v) => `- ${v.label}: ${v.value}${v.page ? ` (pag. ${v.page})` : ""}`).join("\n") });
      map.push({ kind: "verified", page: null });
    }
    for (const p of s.pages) { blocks.push({ type: "text", text: `[Pagina ${p.page}]\n${p.text}` }); map.push({ kind: "page", page: p.page }); }
    maps.push(map);
    return {
      type: "document" as const,
      source: { type: "content" as const, content: blocks },
      title: `${s.productName} — ${s.filename}${s.documentDate ? ` del ${s.documentDate}` : ""}`,
      citations: { enabled: true },
    };
  });
  return { documents, maps };
}

export function buildRequest(question: string, sources: readonly SourceDoc[]) {
  const { documents, maps } = buildDocuments(sources);
  const params = {
    model: ANTHROPIC_MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default" as const,
    thinking: { type: "adaptive" as const },
    output_config: { effort: "medium" as const },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user" as const, content: [...documents, { type: "text" as const, text: question }] }],
  } satisfies Anthropic.Beta.MessageCreateParamsNonStreaming;
  return { params, maps };
}

export function parseResponse(msg: Anthropic.Beta.BetaMessage, sources: readonly SourceDoc[], maps: BlockRef[][]): ProviderResult {
  const usage = { input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens,
    cache_creation_input_tokens: msg.usage.cache_creation_input_tokens, cache_read_input_tokens: msg.usage.cache_read_input_tokens };
  const base = { model: msg.model, inputTokens: msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0),
    outputTokens: msg.usage.output_tokens, costUsd: costUsd(msg.model, usage) };
  if (msg.stop_reason === "refusal") return { ...base, status: "refused", parts: [] };
  const parts: AnswerPart[] = [];
  for (const block of msg.content) {
    if (block.type !== "text") continue;
    const citations: Citation[] = [];
    for (const c of block.citations ?? []) {
      if (c.type !== "content_block_location") continue;
      const s = sources[c.document_index];
      const map = maps[c.document_index];
      if (!s || !map) continue;
      for (let i = c.start_block_index; i < c.end_block_index; i++) {
        const ref = map[i];
        if (!ref) continue;
        citations.push({ documentId: s.documentId, productName: s.productName, filename: s.filename, documentDate: s.documentDate,
          page: ref.page, verified: ref.kind === "verified", quoted: c.cited_text.slice(0, 400) });
      }
    }
    parts.push({ text: block.text, citations });
  }
  return { ...base, status: "answered", parts };
}

/** Real provider. Built only when the firm has switched it on; credentials come from the server environment. */
export class AnthropicProvider implements AssistantProvider {
  readonly name = "anthropic";
  readonly model = ANTHROPIC_MODEL;
  private readonly client: Anthropic;
  constructor(client?: Anthropic) { this.client = client ?? new Anthropic({ maxRetries: 2, timeout: 120_000 }); }
  async answer(question: string, sources: readonly SourceDoc[]): Promise<ProviderResult> {
    const { params, maps } = buildRequest(question, sources);
    const msg = await this.client.beta.messages.create(params);
    return parseResponse(msg, sources, maps);
  }
}
