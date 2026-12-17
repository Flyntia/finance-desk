import { fundList, mainClass, withTenant, type ListinoClass } from "@finance-desk/db";
import { fundReturns } from "@finance-desk/engine";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const cls = (n: number | null | undefined) => (n === null || n === undefined ? "muted" : n >= 0 ? "up" : "down");
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
const short = (f: string) => f.replace(/^LUX IM\s*[–-]\s*/, "");

function Row({ c, years, name }: { c: ListinoClass; years: number[]; name?: string }) {
  const r = fundReturns(c.navs).value;
  const by = new Map(r.years.map((y) => [y.year, y.pct]));
  return (
    <tr>
      <td>{name ? <b>{name}</b> : null}{name ? <br /> : null}<small className="muted">{c.shareClass}{c.isin ? ` · ${c.isin}` : ""}</small></td>
      {years.map((y) => <td key={y} className={`num ${cls(by.get(y))}`}>{pct(by.get(y))}</td>)}
      <td className={`num ${cls(r.ytd?.pct)}`}>{r.ytd ? <>{pct(r.ytd.pct)}<br /><small className="muted">al {day(r.ytd.to)}</small></> : "—"}</td>
      <td className={`num ${cls(r.averagePct)}`}><b>{pct(r.averagePct)}</b></td>
      <td className={`num ${cls(r.annualizedPct)}`}>{pct(r.annualizedPct)}</td>
      <td><a className="official" href={c.sourceUrl} target="_blank" rel="noreferrer noopener">Relazione ↗</a>
        {c.isin ? <><br /><a href={`https://www.borsaitaliana.it/borsa/searchengine/search.html?q=${c.isin}`} target="_blank" rel="noreferrer noopener"><small>Quotazione ↗</small></a></> : null}</td>
    </tr>
  );
}

export default async function ListinoPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const id = await requireIdentity();
  const q = ((await searchParams).q ?? "").trim().toLowerCase();
  const all = await withDb((db) => withTenant(db, id, (d) => fundList(d), { readOnly: true }));
  const funds = all.filter((f) => !q || f.fund.toLowerCase().includes(q) || f.classes.some((c) => c.isin?.toLowerCase() === q));
  const years = [...new Set(all.flatMap((f) => fundReturns(mainClass(f).navs).value.years.map((y) => y.year)))].sort().slice(-10);
  const lastDate = all.flatMap((f) => f.classes.flatMap((c) => c.navs.map((n) => n.date))).sort().pop();
  return (
    <main>
      <section className="hero compact art art-listino">
        <p className="eyebrow">LISTINO FONDI</p>
        <h1>Rendimenti dei fondi che collochiamo</h1>
        <p>Rendimento di ogni anno solare e media, calcolati sul valore della quota pubblicato nelle relazioni ufficiali della
          società di gestione. Si aggiorna da solo quando esce una nuova relazione{lastDate ? `; ultimo valore: ${day(lastDate)}` : ""}.</p>
      </section>
      {all.length === 0 ? (
        <section className="card"><p>Il listino si sta preparando: la prima lettura delle relazioni ufficiali richiede qualche minuto e parte con l&apos;aggiornamento automatico.</p></section>
      ) : (
        <>
          <form method="get" className="row" role="search">
            <label htmlFor="q" className="sr-only">Cerca un fondo</label>
            <input id="q" name="q" defaultValue={q} placeholder="Cerca per nome o ISIN" />
            <button className="ghost" type="submit">Cerca</button>
          </form>
          <div className="example">
            <h3>Come si legge</h3>
            <p>Esempio: se un fondo mostra +10,00% nel 2024 e −10,00% nel 2025, la <b>media annua</b> è 0,00%, ma chi era investito
              dall&apos;inizio ha perso lo 0,50% l&apos;anno: è il <b>rendimento annualizzato</b>, quello che conta davvero nel tempo.</p>
            <p>Per ogni fondo è mostrata la classe ad accumulo in euro per la clientela retail; apri &laquo;Altre classi&raquo; per vedere le
              altre. Le classi a distribuzione non hanno il rendimento calcolato, perché la quota scende quando paga la cedola.</p>
          </div>
          <div className="tableWrap">
            <table className="table listino">
              <thead><tr><th>Fondo</th>{years.map((y) => <th key={y} className="num">{y}</th>)}<th className="num">Da inizio anno</th>
                <th className="num">Media annua</th><th className="num">Annualizzato</th><th>Fonte</th></tr></thead>
              <tbody>
                {funds.map((f) => {
                  const main = mainClass(f);
                  const others = f.classes.filter((c) => c !== main && c.accumulating);
                  return [
                    <Row key={f.fund} c={main} years={years} name={short(f.fund)} />,
                    others.length ? (
                      <tr key={`${f.fund}-more`} className="more"><td colSpan={years.length + 5}>
                        <details><summary>Altre classi ({others.length})</summary>
                          <table className="table"><tbody>{others.map((c) => <Row key={c.shareClass} c={c} years={years} />)}</tbody></table>
                        </details></td></tr>
                    ) : null,
                  ];
                })}
              </tbody>
            </table>
          </div>
          <p className="fine">Fonte: relazioni annuali e semestrali ufficiali della società di gestione. Rendimenti al netto dei costi della classe,
            senza commissioni di sottoscrizione e tasse. I rendimenti passati non sono indicativi di quelli futuri. Non è una
            raccomandazione né una valutazione di adeguatezza. Gli anni mostrati sono quelli pubblicati nelle relazioni disponibili: il
            listino si allunga di un anno a ogni nuova relazione annuale.</p>
        </>
      )}
    </main>
  );
}
