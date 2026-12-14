import Link from "next/link";
import { searchAll, withTenant, type SearchHit } from "@finance-desk/db";
import { BigSearch } from "@/components/BigSearch";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

const TYPE: Record<SearchHit["type"], string> = { prodotto: "Prodotto", scheda: "Scheda prodotto", documento: "Documento", banca: "Banca", pac: "PAC", fonte: "Fonte pubblica" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const id = await requireIdentity();
  const q = ((await searchParams).q ?? "").slice(0, 200);
  const hits = q.trim() ? await withDb((db) => withTenant(db, id, (d) => searchAll(d, q), { readOnly: true })) : [];
  return (
    <main>
      <BigSearch q={q} autoFocus={!q} />
      {q.trim() ? <p className="muted">{hits.length ? `${hits.length} risultati per “${q}”` : `Nessun risultato per “${q}”. Prova con meno parole o un sinonimo.`}</p> : null}
      <ul className="results">{hits.map((h, i) => (
        <li key={i} className={i === 0 ? "card best" : "card"}>
          <span className="badge">{i === 0 ? "Più pertinente · " : ""}{TYPE[h.type]}</span>
          <h3>{h.href.startsWith("http") ? <a href={h.href} target="_blank" rel="noreferrer noopener">{h.title} ↗</a> : <Link href={h.href}>{h.title}</Link>}</h3>
          <p>{h.snippet}</p>
        </li>))}
      </ul>
      {q.trim() ? <p className="fine">Ricerca nei contenuti dell’app: schede prodotto, documenti caricati, archivio BG PRODOTTI e fonti pubbliche controllate. Per una risposta scritta usa l’<Link href="/assistente">Assistente</Link> (se attivo).</p> : null}
    </main>
  );
}
