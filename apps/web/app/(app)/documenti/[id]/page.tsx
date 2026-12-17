import Link from "next/link";
import { notFound } from "next/navigation";
import { docKind, getDocument, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { reviewFactAction } from "../../prodotti/actions";
import { MESSAGES, STATUS_LABEL, fmtValue, isWriter } from "../../prodotti/messages";

export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const did = parseUuid((await params).id);
  if (!did) notFound();
  const { r } = await searchParams;
  const msg = r ? MESSAGES[r] : undefined;
  const doc = await withDb((db) => withTenant(db, id, (d) => getDocument(d, did), { readOnly: true }));
  if (!doc) notFound();
  const writer = isWriter(id.role);
  const kind = docKind(doc.original_filename, doc.pages[0]?.text);
  const pending = doc.facts.filter((f) => f.status === "machine_extracted" || f.status === "unverified").length;
  return (
    <main>
      <p><Link href={`/prodotti/${doc.product_id}`}>← {doc.product_name}</Link></p>
      <section className="hero compact">
        <p className="eyebrow">{doc.product_name}</p>
        <h1>{kind.kind}</h1>
        <p><b>A cosa serve:</b> {kind.purpose}</p>
        <p><small>{doc.original_filename} · {doc.page_count} pagine</small></p>
        {doc.official_url ? <p><a className="cta" href={doc.official_url} target="_blank" rel="noreferrer noopener">Apri il file ufficiale ↗</a></p> : null}
        <p>
          <a href={`/documenti/${doc.id}/file`} target="_blank" rel="noopener">Apri il PDF originale</a>
          {doc.supersedes_document_id ? <> · <Link href={`/documenti/confronto?da=${doc.supersedes_document_id}&a=${doc.id}`}>confronta con la versione precedente</Link></> : null}
          {doc.superseded_by ? <> · <b>sostituito da una versione più recente</b></> : null}
        </p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}

      <section aria-labelledby="facts-title">
        <div className="sectionHead"><h2 id="facts-title">Dati letti dal documento</h2><span>{pending} DA VERIFICARE</span></div>
        <p className="muted">Lettura automatica senza intelligenza artificiale: trova solo frasi con la forma standard del KID. Controlla ogni valore sulla pagina indicata.</p>
        {doc.facts.length === 0 ? <p className="muted">Nessun dato riconosciuto automaticamente.</p> : (
          <ul className="factList">
            {doc.facts.map((f) => (
              <li key={f.id} id={`f-${f.id}`} className={`fact ${f.status}`}>
                <div className="factHead">
                  <b>{f.label}</b>
                  <span className={`badge ${f.status === "human_verified" ? "" : f.status === "disputed" ? "bad" : "warn"}`}>{STATUS_LABEL[f.status]}</span>
                </div>
                <p className="factValue">{fmtValue(f.value, f.unit)}{f.machineValue !== null ? <small className="muted"> (letto: {fmtValue(f.machineValue, f.unit)})</small> : null}</p>
                <p className="snippet">Pagina {f.page}: «{f.snippet}»</p>
                {f.verifiedBy ? <p className="muted small">{f.status === "disputed" ? "Contestato" : "Verificato"} da {f.verifiedBy}{f.note ? ` · ${f.note}` : ""}</p> : null}
                {writer && (f.status === "machine_extracted" || f.status === "unverified") ? (
                  <div className="reviewRow">
                    <form action={reviewFactAction}>
                      <input type="hidden" name="fact" value={f.id} /><input type="hidden" name="doc" value={doc.id} />
                      <button className="primary small" name="decision" value="verify" type="submit">Corretto</button>
                    </form>
                    <details><summary>Correggi</summary>
                      <form action={reviewFactAction} className="inline wrap">
                        <input type="hidden" name="fact" value={f.id} /><input type="hidden" name="doc" value={doc.id} />
                        <label className="sr" htmlFor={`v-${f.id}`}>Valore corretto</label>
                        <input id={`v-${f.id}`} name="value" required placeholder="valore corretto" />
                        <label className="sr" htmlFor={`n-${f.id}`}>Nota</label>
                        <input id={`n-${f.id}`} name="note" placeholder="nota (facoltativa)" />
                        <button className="ghost" name="decision" value="correct" type="submit">Salva</button>
                      </form>
                    </details>
                    <details><summary>Non corretto</summary>
                      <form action={reviewFactAction} className="inline wrap">
                        <input type="hidden" name="fact" value={f.id} /><input type="hidden" name="doc" value={doc.id} />
                        <label className="sr" htmlFor={`r-${f.id}`}>Motivo</label>
                        <input id={`r-${f.id}`} name="note" required placeholder="motivo" />
                        <button className="danger" name="decision" value="reject" type="submit">Segna</button>
                      </form>
                    </details>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pages-title">
        <h2 id="pages-title">Testo del documento</h2>
        {doc.pages.map((p) => (
          <details key={p.page}><summary>Pagina {p.page}</summary><pre className="pageText">{p.text || "(nessun testo)"}</pre></details>
        ))}
      </section>
    </main>
  );
}
