import Link from "next/link";
import type { Insight } from "@finance-desk/db";

const ICON: Record<Insight["rule"], string> = { kid_changed: "DOC", maturity: "SCAD", appointment: "AGENDA", no_contact: "CONTATTI", overdue: "ATTIVITÀ", cash: "LIQUIDITÀ", sync_stalled: "SISTEMA" };

/** "Spunti di oggi": fixed rules over the advisor's own data, each with its source. */
export function Insights({ items }: { items: Insight[] }) {
  return (
    <section className="card insights" aria-labelledby="ins-title">
      <h2 id="ins-title">Spunti di oggi</h2>
      {items.length === 0 ? <p className="muted">Niente da segnalare: nessun documento cambiato per i tuoi clienti, nessuna scadenza vicina.</p> : (
        <ul>{items.map((x) => (
          <li key={x.rule + x.title}>
            <span className="tag">{ICON[x.rule]}</span>
            <div><b>{x.title}</b><p>{x.detail}</p><small>Fonte: {x.source}</small></div>
            <Link href={x.href}>Apri →</Link>
          </li>))}
        </ul>)}
      <p className="fine">Spunti calcolati con regole fisse sui tuoi dati, senza AI e senza costi. Non sono raccomandazioni né valutazioni di adeguatezza; nessun cliente viene contattato.</p>
    </section>
  );
}
