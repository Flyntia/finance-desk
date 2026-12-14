/** US dollars per million tokens (Anthropic list prices, December 2026). Unknown models use the highest price. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};
const MAX = { input: 10, output: 50, cacheRead: 1 };

export interface UsageLike { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }

export function costUsd(model: string, u: UsageLike): number {
  const p = PRICES[model] ?? MAX;
  const c = (u.input_tokens * p.input + (u.cache_creation_input_tokens ?? 0) * p.input * 1.25
    + (u.cache_read_input_tokens ?? 0) * p.cacheRead + u.output_tokens * p.output) / 1e6;
  return Math.round(c * 1e6) / 1e6;
}

/** Rough upper estimate of a request's cost before sending it (about 3 characters per token). */
export function estimateCostUsd(model: string, promptChars: number, maxOutputTokens: number): number {
  return costUsd(model, { input_tokens: Math.ceil(promptChars / 3), output_tokens: maxOutputTokens });
}
