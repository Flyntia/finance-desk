import Link from "next/link";
import { notFound } from "next/navigation";
import { docKind, legacyForProduct, parseUuid, productSheet, withTenant, listRadar, productSummary, compareOptions } from "@finance-desk/db";
import { LegacyContent } from "@/components/LegacyContent";
import { ProductSummaryCard } from "@/components/ProductSummary";
import { productPdfAction } from "../../consulenze/actions";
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
  return (
    <main>
      <p><Link href="/prodotti">← Prodotti</Link></p>
      <section className="hero compact">
        <p className="eyebrow">SCHEDA PRODOTTO · {s.product.category.toUpperCase()}</p>
        <h1>{s.product.name}</h1>
        <p>{s.product.issuer ?? "Emittente non indicato"}</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      {summary ? <ProductSummaryCard s={summary} /> : null}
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
      {legacy ? (
        <details className="card">
          <summary><b>Approfondimenti: come si colloca, esempi, domande</b></summary>
          <p className="muted small">Dall’archivio BG PRODOTTI · uso interno · da confrontare con il documento ufficiale in vigore.</p>
          <LegacyContent content={legacy.content} hide={["categoria", "cas", "tag", "serve", "chi", "costi", "rischi"]} />
        </details>) : null}

      <section aria-labelledby="facts-title">
        <div className="sectionHead"><h2 id="facts-title">Dati verificati</h2>
          <span>{s.current ? `FONTE: ${s.current.original_filename} · ${fmtDate(s.current.document_date)}` : "NESSUN DOCUMENTO"}</span></div>
        {s.verifiedFacts.length && id.role !== "viewer" ? (
          <form action={productPdfAction} className="row"><input type="hidden" name="id" value={s.product.id} /><input type="hidden" name="back" value={`/prodotti/${s.product.id}`} />
            <button className="ghost" name="audience" value="client" type="submit">Scheda PDF per il cliente</button>
            <button className="ghost" name="audience" value="internal" type="submit">Scheda PDF interna</button>
          </form>) : null}
        {s.verifiedFacts.length === 0 ? (
          <p className="muted">Nessun dato verificato per il documento in vigore{s.pendingCount ? `: ${s.pendingCount} dati attendono la verifica.` : "."}</p>
        ) : (
          <div className="tableWrap"><table className="table">
            <thead><tr><th>Dato</th><th>Valore</th><th>Fonte</th><th>Verificato da</th></tr></thead>
            <tbody>{s.verifiedFacts.map((f) => (
              <tr key={f.id}>
                <td>{f.label}</td>
                <td><b>{fmtValue(f.value, f.unit)}</b>{f.machineValue !== null ? <><br /><small className="muted">corretto (letto: {fmtValue(f.machineValue, f.unit)})</small></> : null}</td>
                <td>{s.current!.original_filename}, pag. {f.page}</td>
                <td>{f.verifiedBy}<br /><small className="muted">{fmtDate(f.verifiedAt)}</small></td>
              </tr>))}
            </tbody></table></div>
        )}
        {s.pendingCount > 0 && s.current ? <p><Link href={`/documenti/${s.current.id}`}>{s.pendingCount} dati da verificare →</Link></p> : null}
        {s.disputedCount > 0 ? <p className="muted">{s.disputedCount} dati segnati come non corretti non sono mostrati.</p> : null}
        <p className="fine">Informazioni tratte dal documento ufficiale del prodotto. Non costituiscono una raccomandazione né una valutazione di adeguatezza.</p>
      </section>

      {radar.length ? (
        <section className="card" aria-labelledby="radar-title">
          <h2 id="radar-title">Cambiamenti recenti nelle fonti</h2>
          <ul className="list">{radar.map((c) => <li key={c.id}><span>{c.title}{c.numbersChanged ? " · cifre cambiate" : ""}<br /><small className="muted">{new Date(c.fetchedAt).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })}</small></span><Link href={`/novita/${c.id}`}>Vedi →</Link></li>)}</ul>
        </section>
      ) : null}

      <section aria-labelledby="docs-title">
        <div className="sectionHead"><h2 id="docs-title">Documenti: a cosa servono</h2><span>{s.documents.length}</span></div>
        {s.documents.length === 0 ? <p className="muted">Nessun documento caricato.</p> : (
          <ul className="docList">
            {[...s.documents].sort((a, b) => docKind(a.original_filename, a.first_page).order - docKind(b.original_filename, b.first_page).order).map((doc) => {
              const k = docKind(doc.original_filename, doc.first_page);
              return (
                <li key={doc.id} className={k.official ? "" : "personal"}>
                  <Link href={`/documenti/${doc.id}`}><b>{k.kind}</b></Link>
                  <p>{k.purpose}</p>
                  <small className="muted">{doc.document_date ? `In vigore dal ${fmtDate(doc.document_date)}` : doc.original_filename}{doc.id === s.current?.id ? " · documento di riferimento" : ""}</small>
                  {doc.official_url ? <p><a className="official" href={doc.official_url} target="_blank" rel="noreferrer noopener">Apri il file ufficiale ↗</a></p> : null}
                </li>
              );
            })}
          </ul>
        )}
        {isWriter(id.role) ? (
          <form action={uploadKidAction} className="form narrow">
            <input type="hidden" name="product" value={s.product.id} />
            <label htmlFor="file">Carica il KID (PDF, max 10 MB){s.current ? ": diventerà la nuova versione in vigore" : ""}</label>
            <input id="file" name="file" type="file" accept="application/pdf,.pdf" required />
            <button className="primary" type="submit">Carica e leggi</button>
          </form>
        ) : null}
      </section>
    </main>
  );
}
