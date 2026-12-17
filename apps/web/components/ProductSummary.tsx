import { costExample, parseCostRange } from "@finance-desk/engine";
import Link from "next/link";
import type { ArchiveLine, DocFact, ProductSummary } from "@finance-desk/db";
import { fmtValue } from "@/app/(app)/prodotti/messages";

/** Where a value comes from, in plain words. */
export function Origin({ f }: { f: DocFact }) {
  return (
    <small className="muted">
      {f.origin === "verified" ? <span className="badge">verificato</span> : <span className="badge warn">da verificare</span>}{" "}
      <Link href={`/documenti/${f.documentId}`}>{f.documentName}</Link>{f.page ? `, pag. ${f.page}` : ""}
    </small>
  );
}

export function FactValue({ f }: { f: DocFact | undefined }) {
  if (!f) return <small className="muted">—</small>;
  return <><b>{fmtValue(f.value, f.unit)}</b><br /><Origin f={f} /></>;
}

const costItems = (costs: ArchiveLine[], from = 0) => costs.map((c, i) => (
  <li key={i + from}><span>{c.label}</span> <b>{c.value}</b>
    {c.source ? <><br /><small className="muted">fonte: {c.source.link
      ? <a href={c.source.link} target="_blank" rel="noreferrer noopener">{c.source.title} ↗</a> : c.source.title}</small></> : null}
  </li>));

/** The first lines are the main costs; the rest stays one click away so the overview remains short. */
export function CostList({ costs, first = 6 }: { costs: ArchiveLine[]; first?: number }) {
  if (costs.length === 0) return <small className="muted">—</small>;
  const rest = costs.slice(first);
  return (
    <>
      <ul className="costList">{costItems(costs.slice(0, first))}</ul>
      {rest.length ? <details className="more"><summary>Mostra tutti i costi ({costs.length})</summary><ul className="costList">{costItems(rest, first)}</ul></details> : null}
    </>
  );
}

const ROW = (label: string, body: React.ReactNode) => <div className="sumRow"><dt>{label}</dt><dd>{body}</dd></div>;

/** "Scheda in breve" on the product page: the same fields for every product, each with its origin. */
// What each kind of product is for, told with a typical case (no figures: those come only from the product's documents).
const CATEGORY_EXAMPLE: Record<string, string> = {
  "Assicurativo d'investimento": "Esempio: un cliente di 60 anni vuole far crescere i risparmi e lasciarli ai figli con le tutele della polizza (beneficiari designati, impignorabilità nei limiti di legge). Si sceglie tra gestione separata (più stabile) e fondi (più potenziale, più oscillazioni).",
  "Previdenza": "Esempio: un dipendente di 40 anni versa ogni mese per integrare la pensione pubblica. I versamenti sono deducibili dal reddito entro il limite annuo di legge, e in più può destinarvi il TFR.",
  "Fondi e Sicav": "Esempio: un cliente con orizzonte di 10 anni investe una parte del patrimonio, o un PAC mensile, in fondi diversificati. Il valore oscilla: conta il periodo consigliato del KID.",
  "Amministrato e mercati": "Esempio: un cliente vuole comprare titoli di Stato o azioni singole e tenerli sul conto titoli: sceglie lui cosa comprare, con i costi di compravendita e custodia.",
  "Conti e pagamenti": "Esempio: il conto su cui arrivano stipendio o pensione e da cui partono gli investimenti, con carte e pagamenti.",
  "Wealth Advisory": "Esempio: una famiglia con patrimonio importante vuole pianificare il passaggio generazionale o la gestione degli immobili: servizi di consulenza, non un investimento.",
  "Impresa, credito, estero": "Esempio: un imprenditore cliente cerca supporto su finanziamenti, operazioni straordinarie o attività all'estero della propria azienda.",
};

function Example({ s }: { s: ProductSummary }) {
  const range = parseCostRange(s.facts.ongoing_costs_pct?.value);
  const yrs = parseCostRange(s.facts.recommended_holding_years?.value);
  const years = yrs ? Math.round(yrs[1]) : 5;
  const text = CATEGORY_EXAMPLE[s.category];
  if (!range && !text) return null;
  const ex = range ? costExample(10000, range, years).value : null;
  const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const span = (a: number, b: number) => (a === b ? eur(a) : `da ${eur(a)} a ${eur(b)}`);
  return (
    <div className="example">
      <h3>Esempio pratico</h3>
      {text ? <p>{text}</p> : null}
      {ex ? <p><b>Con 10.000 € investiti</b> i costi annui del KID pesano {span(ex.low.perYear, ex.high.perYear)} l&apos;anno, cioè
        {" "}{span(ex.low.total, ex.high.total)} in {years} anni{yrs ? " (periodo consigliato)" : ""}{range && range[0] !== range[1] ? ", secondo l'opzione scelta" : ""}.
        {" "}<small className="muted">Capitale costante, senza rendimenti: solo per dare l&apos;ordine di grandezza. Dato da verificare sul KID.</small></p> : null}
    </div>
  );
}

export function ProductSummaryCard({ s }: { s: ProductSummary }) {
  const f = s.facts;
  const docFacts = (["isin", "sri", "recommended_holding_years", "ongoing_costs_pct", "entry_costs_pct", "exit_costs_pct", "transaction_costs_pct", "performance_fees_pct"] as const)
    .filter((k) => f[k]);
  return (
    <section className="card summary" aria-labelledby="sum-title">
      <h2 id="sum-title">Scheda in breve</h2>
      <dl>
        {ROW("Cos'è", s.whatItIs ?? s.purpose ?? <small className="muted">—</small>)}
        {s.whatItIs && s.purpose ? ROW("A cosa serve", s.purpose) : null}
        {ROW("A chi si rivolge", s.forWhom ?? <small className="muted">—</small>)}
        {s.drawer ? ROW("Cassetto", s.drawer) : null}
        {ROW("Costi", <CostList costs={s.costs} />)}
        {docFacts.map((k) => <div key={k}>{ROW(f[k]!.label, <FactValue f={f[k]} />)}</div>)}
        {ROW("Rischi principali", s.risks.length ? <ul>{s.risks.map((r, i) => <li key={i}>{r}</li>)}</ul> : <small className="muted">—</small>)}
        {ROW("Documenti ufficiali", s.documents ? <a href="#docs-title">{s.documents} documenti</a> : <small className="muted">nessuno caricato</small>)}
      </dl>
      <Example s={s} />
      {s.missing.length ? <p className="notice">Mancano: {s.missing.join(", ")}.</p> : null}
      <p className="fine">Costi, rischi e descrizione vengono dall&apos;archivio interno (non verificati); i dati con il nome del documento
        sono letti dai documenti ufficiali. Prima di parlarne con un cliente controlla il documento in vigore.</p>
    </section>
  );
}
