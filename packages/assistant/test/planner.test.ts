import { describe, expect, it } from "vitest";
import { runPlanner, runTool, type PlannerData } from "../src/planner.ts";

const data: PlannerData = { search: async (q) => `risultati per ${q}`, product: async (n) => `scheda di ${n}` };

describe("planner tools", () => {
  it("simulators run on the deterministic engine", async () => {
    const pac = JSON.parse(await runTool("simula_pac", { rata_mensile: 100, anni: 10, rendimento_pct: 0 }, data));
    expect(pac.gross).toBe(12000);
    const prev = JSON.parse(await runTool("risparmio_previdenza", { versamento_annuo: 8000, aliquota_marginale_pct: 35 }, data));
    expect(prev.saving).toBe(1855);
    expect(await runTool("simula_pac", { rata_mensile: -5, anni: 10, rendimento_pct: 3 }, data)).toMatch(/^Errore/);
  });

  it("loops through tool calls and returns the final text (fake model, no network)", async () => {
    const replies = [
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "cerca_gamma", input: { domanda: "pensione" } }] },
      { stop_reason: "end_turn", content: [{ type: "text", text: "Ipotesi di lavoro: ..." }] },
    ];
    const sent: unknown[] = [];
    const fake = { beta: { messages: { create: async (p: { messages: unknown[] }) => { sent.push(structuredClone(p.messages)); return { model: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 5 }, ...replies.shift()! }; } } } };
    const r = await runPlanner([{ role: "user", text: "Cliente 40 anni, vuole pensare alla pensione" }], data, fake as never);
    expect(r.status).toBe("answered");
    expect(r.text).toContain("Ipotesi");
    expect(r.toolsUsed).toEqual(["cerca_gamma"]);
    expect(JSON.stringify(sent[1])).toContain("risultati per pensione");
  });
});
