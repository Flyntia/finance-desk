import { describe, expect, it } from "vitest";
import { REVIEW_INTERVAL_DAYS, buildQuestion, formatFactValue, nextReview, type SourcedFact } from "../src/index.ts";

const f = (factId: string, key: string, value: number | string, unit: string, productName = "Fondo Demo A"): SourcedFact =>
  ({ factId, productId: "p-" + factId, productName, key, value, unit, documentName: "kid.pdf", page: 2 });

describe("question building", () => {
  it("the correct option is the verified value and the source is shown", () => {
    const q = buildQuestion(f("1", "sri", 4, "1-7"), [], "s")!;
    expect(q.options[q.correctIndex]).toBe("4 su 7");
    expect(q.answer).toBe("4 su 7");
    expect(q.options).toHaveLength(4);
    expect(new Set(q.options).size).toBe(4);
    expect(q.source).toBe("kid.pdf, pag. 2");
    expect(q.flashcard.back).toContain("fonte: kid.pdf, pag. 2");
  });
  it("prefers other products' verified values as wrong options", () => {
    const peers = [f("2", "ongoing_costs_pct", 0.9, "%", "B"), f("3", "ongoing_costs_pct", 2.4, "%", "C")];
    const q = buildQuestion(f("1", "ongoing_costs_pct", 1.85, "%"), peers, "s")!;
    expect(q.options).toEqual(expect.arrayContaining(["1,85%", "0,9%", "2,4%"]));
  });
  it("is deterministic for the same seed and varies across seeds", () => {
    const a = buildQuestion(f("1", "sri", 4, "1-7"), [], "x")!;
    expect(buildQuestion(f("1", "sri", 4, "1-7"), [], "x")).toEqual(a);
    const orders = new Set(["a", "b", "c", "d", "e", "f"].map((s) => buildQuestion(f("1", "sri", 4, "1-7"), [], s)!.correctIndex));
    expect(orders.size).toBeGreaterThan(1);
  });
  it("never produces negative or duplicate numbers", () => {
    const q = buildQuestion(f("1", "exit_costs_pct", 0, "%"), [], "s")!;
    expect(q.options.every((o) => !o.startsWith("-"))).toBe(true);
    expect(new Set(q.options).size).toBe(q.options.length);
  });
  it("text facts need real alternatives, otherwise no question", () => {
    expect(buildQuestion(f("1", "manufacturer", "Emittente Fittizio Spa", "text"), [], "s")).toBeNull();
    const q = buildQuestion(f("1", "manufacturer", "Emittente Fittizio Spa", "text"),
      [f("2", "manufacturer", "Compagnia Inventata Spa", "text"), f("3", "manufacturer", "Altra Casa Demo", "text")], "s")!;
    expect(q.options).toHaveLength(3);
  });
  it("refuses unsourced facts and unknown keys", () => {
    expect(() => buildQuestion({ ...f("1", "sri", 4, "1-7"), page: null }, [], "s")).toThrow(/sourced/);
    expect(buildQuestion(f("1", "document_date", "2026-01-10", "data"), [], "s")).toBeNull();
  });
  it("formats values in Italian", () => {
    expect(formatFactValue(1.85, "%")).toBe("1,85%");
    expect(formatFactValue(1, "anni")).toBe("1 anno");
    expect(formatFactValue(5, "anni")).toBe("5 anni");
  });
});

describe("spaced repetition", () => {
  const now = new Date("2026-12-14T09:00:00Z");
  it("follows 0-1-3-7-14-30 days on correct answers and caps at 30", () => {
    let box = 0;
    const days: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = nextReview(box, true, now);
      box = r.box;
      days.push((r.dueAt.getTime() - now.getTime()) / 86_400_000);
    }
    expect(days).toEqual([1, 3, 7, 14, 30, 30, 30]);
    expect(REVIEW_INTERVAL_DAYS).toEqual([0, 1, 3, 7, 14, 30]);
  });
  it("a wrong answer sends the card back to today", () => {
    expect(nextReview(4, false, now)).toEqual({ box: 0, dueAt: now });
    expect(() => nextReview(9, true, now)).toThrow();
  });
});
