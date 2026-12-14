import Link from "next/link";
import { notFound } from "next/navigation";
import { compareDocuments, getDocument, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { fmtValue } from "../../prodotti/messages";

const CHANGE = { changed: "Cambiato", added: "Nuovo", removed: "Non più presente", unchanged: "Uguale" } as const;

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ da?: string; a?: string }> }) {
  const id = await requireIdentity();
  const q = await searchParams;
  const from = parseUuid(q.da);
  const to = parseUuid(q.a);
  if (!from || !to) notFound();
  const data = await withDb((db) => withTenant(db, id, async (d) => {
    const [a, b] = [await getDocument(d, from), await getDocument(d, to)];
    if (!a || !b || a.product_id !== b.product_id) return null;
    return { a, b, diff: await compareDocuments(d, from, to) };
  }, { readOnly: true }));
  if (!data) notFound();
  const unit = (key: string) => data.b.facts.find((f) => f.key === key)?.unit ?? data.a.facts.find((f) => f.key === key)?.unit ?? "";
  const changed = data.diff.filter((x) => x.change !== "unchanged").length;
  return (
    <main>
      <p><Link href={`/prodotti/${data.a.product_id}`}>← {data.a.product_name}</Link></p>
      <section className="hero compact">
        <p className="eyebrow">CONFRONTO TRA VERSIONI</p>
        <h1>{changed} differenz{changed === 1 ? "a" : "e"}</h1>
        <p>{data.a.original_filename} → {data.b.original_filename}</p>
      </section>
      <p className="muted">Il confronto riguarda i dati letti dai due documenti, verificati o no: controlla sempre sul PDF.</p>
      <div className="tableWrap"><table className="table">
        <thead><tr><th>Dato</th><th>Prima</th><th>Dopo</th><th>Esito</th></tr></thead>
        <tbody>{data.diff.map((x) => (
          <tr key={x.key} className={x.change === "unchanged" ? "dim" : ""}>
            <td>{x.label}</td><td>{fmtValue(x.oldValue, unit(x.key))}</td><td><b>{fmtValue(x.newValue, unit(x.key))}</b></td><td>{CHANGE[x.change]}</td>
          </tr>))}
        </tbody></table></div>
    </main>
  );
}
