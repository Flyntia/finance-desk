/**
 * Keeps client personal data out of questions sent to an AI provider.
 * Deterministic and deliberately strict: when in doubt the question is blocked and the advisor rephrases it.
 */
const PATTERNS: [RegExp, string][] = [
  [/[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]/i, "codice fiscale"],
  [/\bIT\d{2}[A-Z]\d{10}[0-9A-Z]{12}\b/i, "IBAN"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, "indirizzo email"],
  [/(?:\+|00)\d[\d\s]{7,}|\b3\d{2}[\s.]?\d{6,7}\b/, "numero di telefono"],
  [/\b(?:nat[oa] il|data di nascita)\b|\b\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2}\b/i, "data di nascita o data personale"],
];

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function personalDataIn(question: string, clientNames: readonly string[]): string[] {
  const found = new Set<string>();
  for (const [re, label] of PATTERNS) if (re.test(question)) found.add(label);
  const q = ` ${norm(question).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  for (const name of clientNames) {
    const words = norm(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
    const full = words.join(" ");
    const firstTwo = words.slice(0, 2).join(" ");
    // full name, first + last name, or a name word after a courtesy title ("la signora Bianchi")
    const titled = words.some((w) => w.length >= 3 && new RegExp(` (?:sig(?: ra)?|signor|signora|signore|dott|dottor|dottoressa|cliente|clienti) ${w} `).test(q));
    if ((full.length >= 3 && q.includes(` ${full} `)) || (words.length >= 2 && q.includes(` ${firstTwo} `)) || titled) { found.add("nome di un cliente"); break; }
  }
  return [...found];
}
