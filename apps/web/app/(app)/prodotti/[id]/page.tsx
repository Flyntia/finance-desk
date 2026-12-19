import Link from "next/link";
import { notFound } from "next/navigation";
import { legacyForProduct, parseUuid, productSheet, withTenant, listRadar, productSummary, compareOptions } from "@finance-desk/db";
import { LegacyContent } from "@/components/LegacyContent";
import { ProductSummaryCard } from "@/components/ProductSummary";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { uploadKidAction } from "../actions";
import { MESSAGES, fmtValue, isWriter } from "../messages";

const fmtDate = (s: string | null) => (s ? new Date(s.slice(0, 10) + "T00:00:00Z").toLocaleDateString("it-IT", { timeZone: "UTC" }) : "data non indicata");

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const pid = parseUuid((await params).id);
  if (!pid) notFound();
  const { r } = await searchParams;
  const msg = r ? MESSAGES[r] : undefined;
  const [s, legacy, radar, summary, options] = await withDb((db) => withTenant(db, id, async (d) => [await productSheet(d, pid), await legacyForProduct(d, pid), await listRadar(d, { productId: pid, days: 365, limit: 5 }), await productSummary(d, pid), await compareOptions(d, pid)] as const, { readOnly: true }));
  if (!s) notFound();
  const officialHref = s.officialPage ?? `https://www.google.com/search?q=${encodeURIComponent(`site:bancageneraliprivate.it OR site:bgvita.it "${s.product.name.replace(/\s*\(.*\)$/, "")}"`)}`;
  return (
    <main>
      <p><Link href="/prodotti">← Prodotti</Link></p>
      <section className="hero compact prodHero">
        <p className="eyebrow">SCHEDA PRODOTTO · {s.product.category.toUpperCase()}</p>
        <h1>{s.product.name}</h1>
        <p>{s.product.issuer ?? "Banca Generali"}</p>
        <p className="row heroLinks">
          <a className="official big" href={officialHref} target="_blank" rel="noreferrer noopener">{s.officialPage ? "Pagina ufficiale del prodotto ↗" : "Cerca sul sito ufficiale ↗"}</a>
        </p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      {summary ? <ProductSummaryCard s={summary} officialHref={officialHref} /> : null}
      {legacy ? (
        <section className="card guide" aria-labelledby="guide-title">
          <h2 id="guide-title">Come funziona, come si apre, esempi</h2>
          <LegacyContent content={legacy.content} hide={["categoria", "cas", "tag", "serve", "chi", "costi", "rischi", "kb"]} />
        </section>) : null}
      {s.verifiedFacts.length ? (
        <section className="card" aria-labelledby="facts-title">
          <h2 id="facts-title">I numeri del prodotto</h2>
          <dl className="factGrid">{s.verifiedFacts.map((f) => <div key={f.id}><dt>{f.label}</dt><dd>{fmtValue(f.value, f.unit)}</dd></div>)}</dl>
          <p className="fine">Dati del documento ufficiale in vigore{s.current?.document_date ? ` (dal ${fmtDate(s.current.document_date)})` : ""}, controllati da un consulente.
            {" "}<a href={officialHref} target="_blank" rel="noreferrer noopener">Fonte ufficiale ↗</a>. Non è una raccomandazione né una valutazione di adeguatezza.</p>
        </section>) : null}
      {options.length ? (
        <form method="get" action="/prodotti/confronta" className="card compareWith">
          <input type="hidden" name="id" value={pid} />
          <label htmlFor="cmp"><b>Confronta con un altro prodotto</b></label>
          <div className="row">
            <select id="cmp" name="id" required defaultValue="">
              <option value="" disabled>Scegli un prodotto…</option>
              <optgroup label="Stessa categoria">{options.filter((o) => o.sameCategory).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup>
              <optgroup label="Altri prodotti">{options.filter((o) => !o.sameCategory).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup>
            </select>
            <button className="primary" type="submit">Confronta</button>
          </div>
        </form>) : null}
      {radar.length ? (
        <section className="card" aria-labelledby="radar-title">
          <h2 id="radar-title">Novità dalle fonti ufficiali</h2>
          <ul className="list">{radar.map((c) => <li key={c.id}><span>{c.title}{c.numbersChanged ? " · cifre cambiate" : ""}<br /><small className="muted">{new Date(c.fetchedAt).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })}</small></span><Link href={`/novita/${c.id}`}>Vedi →</Link></li>)}</ul>
        </section>
      ) : null}
      {isWriter(id.role) ? (
        <details className="card admin">
          <summary>Aggiorna i dati dal KID{s.pendingCount ? ` · ${s.pendingCount} da controllare` : ""}</summary>
          <p className="muted small">Il KID serve solo a leggere i numeri: non viene mostrato nella scheda.</p>
          {s.pendingCount > 0 && s.current ? <p><Link href={`/documenti/${s.current.id}`}>Controlla {s.pendingCount} dati letti →</Link></p> : null}
          <form action={uploadKidAction} className="form narrow">
            <input type="hidden" name="product" value={s.product.id} />
            <label htmlFor="file">Carica il KID (PDF, max 10 MB)</label>
            <input id="file" name="file" type="file" accept="application/pdf,.pdf" required />
            <button className="primary" type="submit">Carica e leggi</button>
          </form>
        </details>) : null}
    </main>
  );
}
