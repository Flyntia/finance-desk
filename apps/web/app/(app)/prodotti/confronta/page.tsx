import Link from "next/link";
import { COMPARE_ROWS, compareSummaries, parseUuid, withTenant, type ProductSummary } from "@finance-desk/db";
import { CostList, FactValue } from "@/components/ProductSummary";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { productPdfAction } from "../../consulenze/actions";

const dash = <small className="muted">—</small>;

function cell(s: ProductSummary, key: string): React.ReactNode {
  switch (key) {
    case "category": return s.category;
    case "whatItIs": return s.whatItIs ?? s.purpose ?? dash;
    case "forWhom": return s.forWhom ?? dash;
    case "drawer": return s.drawer ?? dash;
    case "costs": return <CostList costs={s.costs} />;
    case "risks": return s.risks.length ? <ul>{s.risks.map((r, i) => <li key={i}>{r}</li>)}</ul> : dash;
    case "documents": return s.documents ? <Link href={`/prodotti/${s.id}#docs-title`}>{s.documents} documenti</Link> : dash;
    default: return <FactValue f={s.facts[key as keyof ProductSummary["facts"]]} />;
  }
}

function hasValue(s: ProductSummary, key: string): boolean {
  switch (key) {
    case "category": return true;
    case "whatItIs": return !!(s.whatItIs ?? s.purpose);
    case "forWhom": return !!s.forWhom;
    case "drawer": return !!s.drawer;
    case "costs": return s.costs.length > 0;
    case "risks": return s.risks.length > 0;
    case "documents": return s.documents > 0;
    default: return !!s.facts[key as keyof ProductSummary["facts"]];
  }
}

export default async function CompareProductsPage({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const id = await requireIdentity();
  const raw = (await searchParams).id;
  const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(parseUuid).filter((x): x is string => !!x);
  const unique = [...new Set(ids)];
  if (unique.length < 2 || unique.length > 4) {
    return (
      <main>
        <p><Link href="/prodotti">← Prodotti</Link></p>
        <p className="error" role="status">Seleziona da 2 a 4 prodotti da confrontare.</p>
      </main>
    );
  }
  const list = await withDb((db) => withTenant(db, id, (d) => compareSummaries(d, unique), { readOnly: true }));
  if (!list) return <main><p className="error">Prodotti non trovati.</p></main>;
  // Rows empty for every product are hidden (e.g. ISIN when comparing two bank accounts).
  const rows = COMPARE_ROWS.filter((r) => list.some((s) => hasValue(s, r.key)));
  return (
    <main>
      <p><Link href="/prodotti">← Prodotti</Link></p>
      <section className="hero compact"><p className="eyebrow">CONFRONTO PRODOTTI</p><h1>{list.map((s) => s.name).join(" · ")}</h1>
        <p>Gli stessi campi per ogni prodotto, ciascuno con la sua provenienza. Le righe vuote per tutti i prodotti non sono mostrate.</p></section>
      <div className="tableWrap"><table className="table compare">
        <thead><tr><th>Dato</th>{list.map((s) => <th key={s.id}><Link href={`/prodotti/${s.id}`}>{s.name}</Link><br /><small className="muted">{s.issuer ?? ""}</small></th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}><td>{r.label}</td>{list.map((s) => <td key={s.id}>{cell(s, r.key)}</td>)}</tr>)}</tbody>
      </table></div>
      <form action={productPdfAction} className="row">
        {unique.map((x) => <input key={x} type="hidden" name="id" value={x} />)}
        <input type="hidden" name="back" value={`/prodotti/confronta?${unique.map((x) => `id=${x}`).join("&")}`} />
        <button className="ghost" name="audience" value="client" type="submit">Scarica PDF per il cliente</button>
        <button className="ghost" name="audience" value="internal" type="submit">Scarica PDF interno</button>
      </form>
      <p className="fine">I PDF contengono solo i dati verificati sui documenti ufficiali, non quelli dell&apos;archivio interno.
        Confronto di informazioni: non è una raccomandazione né una valutazione di adeguatezza.</p>
    </main>
  );
}
