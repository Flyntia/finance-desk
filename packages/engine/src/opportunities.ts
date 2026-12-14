/**
 * Opportunities: which clients may be worth a conversation about a product, and why.
 * Deterministic rules on VERIFIED product facts and on what the client declared in a finalized consultation.
 * It is never a recommendation, a target-market check or a suitability assessment: every match lists the data used,
 * the missing information and its limits. No ranking: results are ordered by client name.
 */

export interface OppProduct {
  id: string;
  name: string;
  category: string;
  holdingYears: { value: number; source: string } | null;
  sri: { value: number; source: string } | null;
}

export interface OppClient {
  id: string;
  name: string;
  /** From the most recent FINALIZED consultation, if any. */
  declared: { horizonYears: number; goal: string; wrapper: "taxable" | "pension"; finalizedAt: string; sessionTitle: string } | null;
}

export interface OppMatch {
  clientId: string;
  clientName: string;
  reasons: string[];
  dataUsed: string[];
  missing: string[];
  limits: string[];
}

export const OPPORTUNITY_LIMITS = [
  "Compatibilità preliminare su pochi dati: non è una raccomandazione, né una verifica del mercato di riferimento, né una valutazione di adeguatezza.",
  "Il consulente decide se e come approfondire; Finance Desk non contatta il cliente.",
];

export function matchClients(product: OppProduct, clients: readonly OppClient[]): OppMatch[] {
  const out: OppMatch[] = [];
  for (const c of clients) {
    const d = c.declared;
    if (!d) continue; // no declared needs: nothing to compare (the client is not "matched" on guesses)
    const reasons: string[] = [];
    const dataUsed = [`Consulenza «${d.sessionTitle}» finalizzata il ${d.finalizedAt.slice(0, 10)}: orizzonte ${d.horizonYears} anni, obiettivo ${d.goal}`];
    const missing: string[] = ["Conoscenza ed esperienza, situazione finanziaria e tolleranza al rischio: non presenti in Finance Desk"];
    if (product.holdingYears) {
      if (d.horizonYears < product.holdingYears.value) continue; // documented incompatibility of horizon: not listed
      reasons.push(`Orizzonte dichiarato (${d.horizonYears} anni) almeno pari al periodo di detenzione raccomandato (${product.holdingYears.value} anni)`);
      dataUsed.push(`Periodo di detenzione raccomandato: ${product.holdingYears.source}`);
    } else {
      missing.push("Periodo di detenzione raccomandato del prodotto non verificato");
    }
    if (product.category === "previdenza" && (d.goal === "pensione" || d.wrapper === "pension")) {
      reasons.push("Obiettivo previdenziale dichiarato e prodotto della categoria previdenza");
    }
    if (product.sri) dataUsed.push(`Indicatore di rischio ${product.sri.value} su 7: ${product.sri.source} (da confrontare con la tolleranza al rischio, non raccolta qui)`);
    else missing.push("Indicatore di rischio (SRI) del prodotto non verificato");
    if (!reasons.length) continue;
    out.push({ clientId: c.id, clientName: c.name, reasons, dataUsed, missing, limits: OPPORTUNITY_LIMITS });
  }
  return out.sort((a, b) => a.clientName.localeCompare(b.clientName, "it"));
}
