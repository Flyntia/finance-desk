import Link from "next/link";
import { compareProducts, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { fmtValue } from "../messages";
import { productPdfAction } from "../../consulenze/actions";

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
  const c = await withDb((db) => withTenant(db, id, (d) => compareProducts(d, unique), { readOnly: true }));
  if (!c) return <main><p className="error">Prodotti non trovati.</p></main>;
  return (
    <main>
      <p><Link href="/prodotti">← Prodotti</Link></p>
      <section className="hero compact"><p className="eyebrow">CONFRONTO PRODOTTI</p><h1>{c.products.length} prodotti a confronto</h1>
        <p>Solo dati verificati dal documento in vigore di ciascun prodotto. Le celle vuote indicano un dato non ancora verificato.</p></section>
      <div className="tableWrap"><table className="table compare">
        <thead><tr><th>Dato</th>{c.products.map((p) => <th key={p.id}><Link href={`/prodotti/${p.id}`}>{p.name}</Link><br /><small className="muted">{p.issuer ?? ""}</small></th>)}</tr></thead>
        <tbody>{c.rows.map((r) => (
          <tr key={r.key}><td>{r.label}</td>{r.cells.map((cell, i) => (
            <td key={c.products[i]!.id}>{cell ? <><b>{fmtValue(cell.value, cell.unit)}</b><br /><small className="muted">{cell.documentName}, pag. {cell.page}</small></> : <small className="muted">—</small>}</td>
          ))}</tr>))}
        </tbody></table></div>
      <form action={productPdfAction} className="row">
        {unique.map((x) => <input key={x} type="hidden" name="id" value={x} />)}
        <input type="hidden" name="back" value={`/prodotti/confronta?${unique.map((x) => `id=${x}`).join("&")}`} />
        <button className="ghost" name="audience" value="client" type="submit">Scarica PDF per il cliente</button>
        <button className="ghost" name="audience" value="internal" type="submit">Scarica PDF interno</button>
      </form>
      <p className="fine">Confronto di dati documentali. Non è una raccomandazione né una valutazione di adeguatezza: la scelta resta del consulente con il cliente.</p>
    </main>
  );
}
