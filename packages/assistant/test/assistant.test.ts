import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import {
  AnthropicProvider, buildRequest, costUsd, parseResponse, personalDataIn, runAssistant, selectSources,
  type AssistantProvider, type RunInput, type SourceDoc,
} from "../src/index.ts";

const doc = (id: string, name: string, pages: string[], verified: SourceDoc["verified"] = []): SourceDoc => ({
  documentId: id, productId: `p-${id}`, productName: name, filename: `kid-${id}.pdf`, documentDate: "2026-01-15",
  pages: pages.map((text, i) => ({ page: i + 1, text })), verified,
});
const sources = [
  doc("1", "Fondo Demo Azionario Globale", ["Obiettivi e politica di investimento azionaria globale.", "Costi correnti 1,85% annuo. Periodo di detenzione raccomandato 5 anni."], [{ label: "Costi correnti", value: "1.85%", page: 2 }]),
  doc("2", "Polizza Demo Rivalutabile", ["Gestione separata con garanzia.", "Costi di uscita nei primi anni."]),
];

describe("personal data guard", () => {
  it("blocks client names, surnames, tax codes, emails, phones, IBAN and birth dates", () => {
    const names = ["Mario Rossi Demo", "Giulia Bianchi"];
    expect(personalDataIn("Costi del fondo per Giulia Bianchi?", names)).toEqual(["nome di un cliente"]);
    expect(personalDataIn("la signora bianchi ha chiesto dei costi", names)).toEqual(["nome di un cliente"]);
    expect(personalDataIn("la sig.ra Bianchi", names)).toEqual(["nome di un cliente"]);
    expect(personalDataIn("RSSMRA80A01H501U", [])).toContain("codice fiscale");
    expect(personalDataIn("scrivi a a.b@example.com", [])).toContain("indirizzo email");
    expect(personalDataIn("chiamare +39 333 1234567", [])).toContain("numero di telefono");
    expect(personalDataIn("IT60X0542811101000000123456", [])).toContain("IBAN");
    expect(personalDataIn("nato il 3/4/1961", [])).toContain("data di nascita o data personale");
    expect(personalDataIn("Quali sono i costi correnti del Fondo Demo Azionario Globale?", names)).toEqual([]);
  });
});

describe("retrieval", () => {
  it("selects matching product documents, product name first, and nothing when no word matches", () => {
    expect(selectSources("costi correnti azionario globale", sources).map((s) => s.documentId)).toEqual(["1"]);
    expect(selectSources("costi di uscita della polizza", sources)[0]!.documentId).toBe("2");
    expect(selectSources("meteo domani a Roma", sources)).toEqual([]);
  });
});

describe("Anthropic request and response", () => {
  it("sends only product documents, with citations on, the current model and server-side fallback", () => {
    const { params, maps } = buildRequest("Costi?", [sources[0]!]);
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    const d = params.messages[0]!.content[0] as Anthropic.Beta.BetaRequestDocumentBlock;
    expect(d.citations).toEqual({ enabled: true });
    expect(d.title).toBe("Fondo Demo Azionario Globale — kid-1.pdf del 2026-01-15");
    expect(maps[0]).toEqual([{ kind: "verified", page: null }, { kind: "page", page: 1 }, { kind: "page", page: 2 }]);
    expect(JSON.stringify(params)).not.toMatch(/Bianchi|Rossi/);
  });
  it("maps citations back to document, date and page; prices the tokens", () => {
    const { maps } = buildRequest("Costi?", sources);
    const msg = {
      model: "claude-opus-5-5", stop_reason: "end_turn",
      usage: { input_tokens: 2000, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      content: [
        { type: "thinking", thinking: "", signature: "x" },
        { type: "text", text: "I costi correnti sono 1,85% annuo.", citations: [
          { type: "content_block_location", cited_text: "Costi correnti 1,85% annuo.", document_index: 0, document_title: "t", start_block_index: 2, end_block_index: 3 },
          { type: "content_block_location", cited_text: "Costi correnti: 1.85%", document_index: 0, document_title: "t", start_block_index: 0, end_block_index: 1 }] },
        { type: "text", text: " Per la polizza non trovo l'informazione.", citations: null },
      ],
    } as unknown as Anthropic.Beta.BetaMessage;
    const r = parseResponse(msg, sources, maps);
    expect(r.status).toBe("answered");
    expect(r.parts[0]!.citations.map((c) => [c.filename, c.documentDate, c.page, c.verified])).toEqual([["kid-1.pdf", "2026-01-15", 2, false], ["kid-1.pdf", "2026-01-15", null, true]]);
    expect(r.parts[1]!.citations).toEqual([]);
    expect(r.costUsd).toBeCloseTo((2000 * 4 + 300 * 20) / 1e6, 9);
    expect(costUsd("modello-sconosciuto", { input_tokens: 1e6, output_tokens: 0 })).toBe(10);
    expect(parseResponse({ ...msg, stop_reason: "refusal" } as Anthropic.Beta.BetaMessage, sources, maps).status).toBe("refused");
  });
  it("AnthropicProvider calls the SDK once with the built request (mocked client, no network)", async () => {
    const calls: unknown[] = [];
    const fake = { beta: { messages: { create: async (p: unknown) => { calls.push(p); return { model: "claude-opus-5-5", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "ok", citations: [] }] }; } } } };
    const r = await new AnthropicProvider(fake as unknown as Anthropic).answer("costi", [sources[0]!]);
    expect(calls).toHaveLength(1);
    expect(r.parts[0]!.text).toBe("ok");
  });
});

describe("runAssistant", () => {
  const sent: string[] = [];
  const provider: AssistantProvider = { name: "fake", model: "claude-opus-5-5", answer: async (q, s) => {
    sent.push(q);
    return { status: "answered", model: "claude-opus-5-5", inputTokens: 100, outputTokens: 10, costUsd: 0.01,
      parts: [{ text: "risposta", citations: [{ documentId: s[0]!.documentId, productName: "x", filename: "f", documentDate: null, page: 1, verified: false, quoted: "q" }] }] };
  } };
  const base: RunInput = { question: "Costi correnti del fondo azionario globale?", sources, clientNames: ["Giulia Bianchi"], enabled: true, monthlyBudgetUsd: 5, spentThisMonthUsd: 0, provider };

  it("answers with citations when enabled, within budget and with matching sources", async () => {
    const r = await runAssistant(base);
    expect(r).toMatchObject({ status: "answered", sent: true, costUsd: 0.01 });
    expect(r.usedSources.map((s) => s.documentId)).toEqual(["1"]);
  });
  it("sends nothing when disabled, without provider, with personal data, without sources or over budget", async () => {
    sent.length = 0;
    expect((await runAssistant({ ...base, enabled: false })).status).toBe("blocked_disabled");
    expect((await runAssistant({ ...base, provider: null })).status).toBe("blocked_disabled");
    const pd = await runAssistant({ ...base, question: "costi del fondo per Giulia Bianchi" });
    expect(pd.status).toBe("blocked_personal_data");
    expect(pd.storedQuestion).not.toContain("Bianchi");
    expect((await runAssistant({ ...base, mentionsClient: true })).status).toBe("blocked_personal_data");
    expect((await runAssistant({ ...base, question: "che tempo fa" })).status).toBe("no_sources");
    const b = await runAssistant({ ...base, spentThisMonthUsd: 4.99 });
    expect(b.status).toBe("blocked_budget");
    expect(b.message).toMatch(/4\.99 \$ su 5\.00 \$/);
    expect(sent).toEqual([]);
  });
  it("a provider error produces no answer", async () => {
    const r = await runAssistant({ ...base, provider: { ...provider, answer: async () => { throw new TypeError("rete"); } } });
    expect(r).toMatchObject({ status: "error", parts: [], sent: true });
  });
});
