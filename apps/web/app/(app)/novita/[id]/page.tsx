import Link from "next/link";
import { notFound } from "next/navigation";
import { decodeEntities, parseUuid, radarDetail, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { markSeenAction } from "../actions";
import { fmtDate } from "../radar-format";

const MSG: Record<string, string> = { seen: "Segnato come visto.", forbidden: "Solo il titolare o un amministratore può segnare un cambiamento come visto." };

export default async function RadarChangePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const vid = parseUuid((await params).id);
  if (!vid) notFound();
  const { r } = await searchParams;
  const c = await withDb((db) => withTenant(db, id, (d) => radarDetail(d, vid), { readOnly: true }));
  if (!c) notFound();
  const canReview = id.role === "owner" || id.role === "admin";
  return (
    <main>
      <p><Link href="/novita">← Radar prodotti</Link></p>
      <section className="hero compact">
        <p className="eyebrow">{c.official ? "FONTE UFFICIALE" : "STAMPA"}</p>
        <h1>{c.title}</h1>
        <p>Versione del {fmtDate(c.fetchedAt)}, confrontata con quella del {fmtDate(c.previousAt)}.{" "}
          <a href={c.url} target="_blank" rel="noreferrer noopener">Apri la fonte ↗</a></p>
        {c.products.length ? <p>Prodotti collegati: {c.products.map((p, i) => <span key={p.id}>{i ? ", " : ""}<Link href={`/prodotti/${p.id}`}>{p.name}</Link></span>)}</p> : null}
      </section>
      {r && MSG[r] ? <p className="notice" role="status">{MSG[r]}</p> : null}
      {c.diff && (c.diff.numbers.removed.length || c.diff.numbers.added.length) ? (
        <section className="card">
          <h2>Cifre cambiate</h2>
          <p>Prima: <b>{c.diff.numbers.removed.join(", ") || "—"}</b> · Ora: <b>{c.diff.numbers.added.join(", ") || "—"}</b></p>
          <p className="muted">Possibile variazione di costi, tassi o importi: verifica sul documento ufficiale prima di usarla.</p>
        </section>
      ) : null}
      <section className="card">
        <h2>Cosa è cambiato</h2>
        {c.isDocument ? (
          <p>È uscita una nuova versione del documento. Se è un documento ufficiale collegato a un prodotto, Finance Desk l&apos;ha
            scaricata e aggiunta alla scheda del prodotto, con i dati da verificare.</p>
        ) : !c.diff || c.diff.hunks.length === 0 ? (
          <p className="muted">Il cambiamento riguarda solo spazi o impaginazione.</p>
        ) : (
          <ol className="diff">{c.diff.hunks.map((h, i) => (
            <li key={i}>
              {h.before ? <span className="ctx">{decodeEntities(h.before)} </span> : null}
              {h.parts.map((p, j) => p.t === "=" ? <span key={j}>{decodeEntities(p.s)} </span>
                : p.t === "-" ? <span key={j}><del aria-label="tolto">{decodeEntities(p.s)}</del> </span> : <span key={j}><ins aria-label="aggiunto">{decodeEntities(p.s)}</ins> </span>)}
              {h.after ? <span className="ctx"> {decodeEntities(h.after)}</span> : null}
            </li>))}</ol>
        )}
        <p className="muted"><del>Barrato rosso</del> = tolto · <ins>Verde</ins> = aggiunto</p>
      </section>
      {c.reviewed ? <p className="muted">Già segnato come visto il {fmtDate(c.reviewedAt)}.</p>
        : canReview ? <form action={markSeenAction}><input type="hidden" name="id" value={c.id} /><button className="primary">Segna come visto</button></form>
        : <p className="muted">Il titolare lo segnerà come visto.</p>}
    </main>
  );
}
