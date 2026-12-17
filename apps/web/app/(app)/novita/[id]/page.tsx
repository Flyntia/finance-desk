import Link from "next/link";
import { notFound } from "next/navigation";
import { decodeEntities, parseUuid, radarDetail, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { markSeenAction } from "../actions";
import { fmtDay, readableChanges } from "../radar-format";

const MSG: Record<string, string> = { seen: "Segnato come visto.", forbidden: "Solo il titolare o un amministratore può segnare un cambiamento come visto." };

export default async function RadarChangePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const vid = parseUuid((await params).id);
  if (!vid) notFound();
  const { r } = await searchParams;
  const c = await withDb((db) => withTenant(db, id, (d) => radarDetail(d, vid), { readOnly: true }));
  if (!c) notFound();
  const canReview = id.role === "owner" || id.role === "admin";
  const ch = c.diff ? readableChanges(c.diff.hunks, decodeEntities) : null;
  return (
    <main className="page">
      <p className="crumb"><Link href="/novita">Novità sui prodotti</Link> / {c.official ? "Fonte ufficiale" : "Stampa"}</p>
      <header className="pageHead">
        <h1>{c.title}</h1>
        <p className="lead">Aggiornata il {fmtDay(c.fetchedAt)}
          {c.products.length ? <> · riguarda {c.products.map((p, i) => <span key={p.id}>{i ? ", " : ""}<Link href={`/prodotti/${p.id}`}>{p.name}</Link></span>)}</> : null}
        </p>
        <a className="cta" href={c.url} target="_blank" rel="noreferrer noopener">Vai alla pagina originale</a>
      </header>
      {r && MSG[r] ? <p className="notice" role="status">{MSG[r]}</p> : null}

      <section className="block">
        <h2>In breve</h2>
        {c.isDocument ? (
          <p>È uscita una nuova versione del documento. Se è un documento ufficiale di un prodotto, l&apos;abbiamo già aggiunto alla
            sua scheda: i dati letti restano da verificare.</p>
        ) : !ch || (ch.texts.length === 0 && ch.figures === 0 && ch.minor === 0) ? (
          <p>Nessuna novità nei contenuti: sono cambiate solo parti secondarie della pagina (menu, elenchi, date).</p>
        ) : (
          <ul className="bullets">
            {ch.texts.length ? <li>{ch.texts.length + ch.more === 1 ? "È cambiato un passaggio del testo: lo trovi qui sotto." : `Sono cambiati ${ch.texts.length + ch.more} passaggi del testo: li trovi qui sotto.`}</li> : null}
            {ch.figures ? <li>Sono state aggiornate alcune cifre (prezzi, rendimenti o costi). Prima di usarle con un cliente controllale sulla pagina originale.</li> : null}
            {ch.minor ? <li>Altre piccole modifiche alla pagina (menu, elenchi, date) che non riguardano il prodotto.</li> : null}
          </ul>
        )}
      </section>

      {ch && ch.texts.length ? (
        <section className="block">
          <h2>Cosa è cambiato nel testo</h2>
          {ch.texts.map((t, i) => (
            <div key={i} className="change">
              {t.after ? <><p className="label">Testo nuovo</p><p>{t.after}</p></> : null}
              {t.before ? <><p className="label">{t.after ? "Al posto di" : "Testo tolto"}</p><p className="old">{t.before}</p></> : null}
            </div>
          ))}
          {ch.more ? <p className="muted">Altri {ch.more} passaggi cambiati: li trovi sulla pagina originale.</p> : null}
        </section>
      ) : null}

      <div className="pageFoot">
        {c.reviewed ? <p className="muted">Già segnato come visto il {fmtDay(c.reviewedAt)}.</p>
          : canReview ? <form action={markSeenAction}><input type="hidden" name="id" value={c.id} /><button className="primary">Segna come visto</button></form>
          : <p className="muted">Il titolare lo segnerà come visto.</p>}
      </div>
    </main>
  );
}
