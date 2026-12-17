import { describe, expect, it } from "vitest";
import { spreadBps, yearlyInterest } from "../src/index.ts";

// Hand-worked: 4,497% − 3,293% = 1,204% → 120 points; 10.000 € × 2,75% = 275 €; 10.000 € × 1,20% = 120 €.
describe("market examples", () => {
  it("spread in points", () => expect(spreadBps(4.497, 3.293).value).toBe(120));
  it("yearly interest", () => {
    expect(yearlyInterest(10000, 2.75).value).toBe(275);
    expect(yearlyInterest(10000, 1.2).value).toBe(120);
    expect(() => yearlyInterest(0, 1)).toThrow(RangeError);
  });
});
