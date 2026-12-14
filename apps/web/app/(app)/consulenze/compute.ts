import "server-only";
import { productsForSession, type ProductCosts, type SessionRow, type SqlClient } from "@finance-desk/db";
import { IT_TAX_2026, advisoryProjection, type CostSource, type Explained, type AlternativeResult } from "@finance-desk/engine";
import type { DraftInputs } from "./parse";

export interface Computed {
  draft: DraftInputs | null;
  products: ProductCosts[];
  alternatives: CostSource[];
  excluded: string[];
  result: Explained<AlternativeResult[]> | null;
  error: string | null;
}

/**
 * Alternatives come only from VERIFIED costs (current KID, with source) or from costs the advisor typed in.
 * A product without verified ongoing AND entry costs is left out of the projection and listed with the reason.
 */
export async function computeSession(d: SqlClient, s: SessionRow): Promise<Computed> {
  const draft = (s.inputs && "advisory" in s.inputs ? s.inputs : null) as DraftInputs | null;
  const products = await productsForSession(d, s.productIds);
  const alternatives: CostSource[] = [], excluded: string[] = [];
  for (const p of products) {
    if (p.ongoing && p.entry) {
      alternatives.push({ label: p.name, productId: p.productId, ongoingPercent: p.ongoing.value, entryPercent: p.entry.value,
        source: p.ongoing.source === p.entry.source ? p.ongoing.source : `${p.ongoing.source}; ${p.entry.source}` });
    } else {
      excluded.push(`${p.name} (${[!p.ongoing && "costi correnti", !p.entry && "costi di ingresso"].filter(Boolean).join(" e ")} non verificati)`);
    }
  }
  if (draft?.manual) alternatives.push({ label: "Costi indicati dal consulente", productId: null, ongoingPercent: draft.manual.ongoing, entryPercent: draft.manual.entry, source: "inseriti a mano dal consulente" });
  if (!draft) return { draft, products, alternatives, excluded, result: null, error: null };
  if (!alternatives.length) return { draft, products, alternatives, excluded, result: null, error: "Serve almeno un prodotto con costi verificati o dei costi inseriti a mano." };
  try {
    return { draft, products, alternatives, excluded, result: advisoryProjection(draft.advisory, alternatives, IT_TAX_2026), error: null };
  } catch (e) {
    return { draft, products, alternatives, excluded, result: null, error: e instanceof RangeError ? e.message : "Calcolo non riuscito." };
  }
}
export { IT_TAX_2026 };
