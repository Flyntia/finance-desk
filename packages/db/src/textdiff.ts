/**
 * Readable difference between two versions of a source text (Product Radar). Pure functions, no database.
 * Sentence-level comparison first, then word-level inside the changed sentences, so a one-word change in a long page
 * shows as one word, with a little context around it.
 */
export type Op = { t: "=" | "-" | "+"; s: string };
export interface Hunk { before: string; parts: Op[]; after: string }
export interface TextDiff { hunks: Hunk[]; removedWords: number; addedWords: number; numbers: { removed: string[]; added: string[] } }

const MAX_CELLS = 2_000_000;

/** Longest-common-subsequence edit script between two token lists (common prefix and suffix trimmed first). */
export function lcsOps(a: string[], b: string[]): Op[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const head: Op[] = a.slice(0, pre).map((s) => ({ t: "=", s }));
  const tail: Op[] = a.slice(a.length - suf).map((s) => ({ t: "=", s }));
  const x = a.slice(pre, a.length - suf), y = b.slice(pre, b.length - suf);
  const n = x.length, m = y.length;
  let mid: Op[];
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
    mid = [...x.map((s): Op => ({ t: "-", s })), ...y.map((s): Op => ({ t: "+", s }))];
  } else {
    const w = m + 1;
    const L = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i * w + j] = x[i] === y[j] ? L[(i + 1) * w + j + 1]! + 1 : Math.max(L[(i + 1) * w + j]!, L[i * w + j + 1]!);
    mid = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { mid.push({ t: "=", s: x[i]! }); i++; j++; }
      else if (L[(i + 1) * w + j]! >= L[i * w + j + 1]!) mid.push({ t: "-", s: x[i++]! });
      else mid.push({ t: "+", s: y[j++]! });
    }
    while (i < n) mid.push({ t: "-", s: x[i++]! });
    while (j < m) mid.push({ t: "+", s: y[j++]! });
  }
  return [...head, ...mid, ...tail];
}

export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?;])\s+|\s+(?=[•·|])/).map((s) => s.trim()).filter(Boolean);
}
const words = (s: string) => s.split(/\s+/).filter(Boolean);
const NUM = /€\s?\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s?(?:%|€|euro\b|eur\b)/gi;

function merge(ops: Op[]): Op[] {
  const out: Op[] = [];
  for (const o of ops) {
    const last = out.at(-1);
    if (last && last.t === o.t) last.s += " " + o.s;
    else out.push({ ...o });
  }
  return out;
}

/** Long unchanged stretches inside a changed sentence keep only the words next to the change. */
function trimEqual(parts: Op[], context: number): Op[] {
  return parts.map((p, i) => {
    if (p.t !== "=") return p;
    const w = words(p.s);
    const first = i === 0, last = i === parts.length - 1;
    if (first && w.length > context) return { t: "=", s: "… " + w.slice(-context).join(" ") };
    if (last && w.length > context) return { t: "=", s: w.slice(0, context).join(" ") + " …" };
    if (!first && !last && w.length > 2 * context) return { t: "=", s: [...w.slice(0, context), "…", ...w.slice(-context)].join(" ") };
    return p;
  });
}

/** Decodes the HTML entities left in stored page text, for display only (stored text and hashes stay as they are). */
const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", nbsp: " ", lt: "<", gt: ">", euro: "€", laquo: "«", raquo: "»",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };
export function decodeEntities(s: string): string {
  return s.replace(/&([A-Za-z]+);/g, (m, n: string) => {
    if (NAMED[n]) return NAMED[n]!;
    const acc = /^([AEIOUaeiou])(grave|acute)$/.exec(n);
    return acc ? `${acc[1]}${acc[2] === "grave" ? "\u0300" : "\u0301"}`.normalize("NFC") : m;
  }).replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)));
}

export function diffText(oldText: string, newText: string, context = 12): TextDiff {
  const ops = lcsOps(sentences(oldText), sentences(newText));
  const hunks: Hunk[] = [];
  let removedWords = 0, addedWords = 0;
  const removedNums: string[] = [], addedNums: string[] = [];
  let k = 0;
  while (k < ops.length) {
    if (ops[k]!.t === "=") { k++; continue; }
    const start = k;
    const rem: string[] = [], add: string[] = [];
    while (k < ops.length && ops[k]!.t !== "=") (ops[k]!.t === "-" ? rem : add).push(ops[k++]!.s);
    // Figures are read from whole sentences: a word-level diff would split "3,00" from "€".
    removedNums.push(...(rem.join(" ").match(NUM) ?? []));
    addedNums.push(...(add.join(" ").match(NUM) ?? []));
    const wordOps = lcsOps(words(rem.join(" ")), words(add.join(" ")));
    const parts = trimEqual(merge(wordOps), context);
    for (const p of parts) {
      if (p.t === "-") removedWords += words(p.s).length;
      if (p.t === "+") addedWords += words(p.s).length;
    }
    const prev = start > 0 ? words(ops[start - 1]!.s) : [];
    const next = k < ops.length ? words(ops[k]!.s) : [];
    hunks.push({
      before: (prev.length > context ? "… " : "") + prev.slice(-context).join(" "),
      parts,
      after: next.slice(0, context).join(" ") + (next.length > context ? " …" : ""),
    });
  }
  const norm = (a: string[]) => [...new Set(a.map((s) => s.replace(/\s+/g, "")))];
  const r = norm(removedNums), a = norm(addedNums);
  return { hunks, removedWords, addedWords, numbers: { removed: r.filter((x) => !a.includes(x)), added: a.filter((x) => !r.includes(x)) } };
}
