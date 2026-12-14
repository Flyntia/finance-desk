/** Rounds to cents using half-away-from-zero, avoiding binary floating point artefacts (1.005 -> 1.01). */
export function roundCents(x: number): number {
  return Math.sign(x) * Math.round((Math.abs(x) + Number.EPSILON) * 100) / 100;
}

/** "2.500,50", "2500,5", "2500.50", "2.500" (thousands), "-1,5": empty or malformed = NaN (rejected by validation). */
export function parseDecimal(raw: string): number {
  const s = raw.trim().replace(/[€%\s]/g, "");
  if (!s) return NaN;
  let t: string;
  if (s.includes(".") && s.includes(",")) t = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) t = s.replace(",", ".");
  else t = /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}
