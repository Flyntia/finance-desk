import { fundList, mainClass, withTenant, type ListinoClass, type ListinoFund } from "@finance-desk/db";
import { fundReturns, fundSnapshot } from "@finance-desk/engine";
import Link from "next/link";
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
      <td><a className="official" href={c.sourceUrl} target="_blank" rel="noreferrer noopener">{isPage(c.sourceUrl) ? "Pagina ufficiale ↗" : "Relazione ↗"}</a>
        {c.isin ? <><br /><a href="https://www.bgfml.lu/site/home/prodotti.html?pr=LUXIM" target="_blank" rel="noreferrer noopener"><small>Quota del giorno (sito ufficiale) ↗</small></a></> : null}</td>
    </tr>
  );
}

const isPage = (u: string) => /\/prodotti\/lux-im\//.test(u);
const num3 = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function Spark({ pts }: { pts: { date: string; nav: number }[] }) {
  if (pts.length < 2) return null;
  const w = 300, h = 56, t0 = Date.parse(pts[0]!.date), t1 = Date.parse(pts[pts.length - 1]!.date) || t0 + 1;
  const lo = Math.min(...pts.map((p) => p.nav)), hi = Math.max(...pts.map((p) => p.nav)), span = hi - lo || 1;
  const xy = pts.map((p) => `${(((Date.parse(p.date) - t0) / (t1 - t0 || 1)) * (w - 4) + 2).toFixed(1)},${(h - 4 - ((p.nav - lo) / span) * (h - 8)).toFixed(1)}`);
  const up = pts[pts.length - 1]!.nav >= pts[0]!.nav;
  return <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><polyline points={xy.join(" ")} fill="none" stroke={up ? "#1d6b35" : "#c21b17"} strokeWidth="2" /></svg>;
}

function FundCard({ f }: { f: ListinoFund }) {
  const c = mainClass(f), s = fundSnapshot(c.navs).value;
  const stat = (label: string, v: number | null, sub?: string) => <div><span>{label}</span><b className={cls(v)}>{pct(v)}</b>{sub ? <small className="muted"> {sub}</small> : null}</div>;
  return (
    <li className="fundCard">
      <div><h3>{short(f.fund)}</h3><div className="meta">{c.shareClass}{c.isin ? ` · ${c.isin}` : ""}</div></div>
      {s.last ? <div className="navLine"><b>{num3(s.last.nav)} {c.currency === "EUR" ? "€" : c.currency}</b><small>quota al {day(s.last.date)}</small></div> : null}
      <Spark pts={s.points} />
      <div className="fundStats">
        {stat("Da inizio anno", s.ytdPct)}
        {stat("Ultimi 3 anni", s.last3yPct, "l'anno")}
        {stat(s.bestYear ? `Anno migliore ${s.bestYear.year}` : "Anno migliore", s.bestYear?.pct ?? null)}
        {stat(s.worstYear ? `Anno peggiore ${s.worstYear.year}` : "Anno peggiore", s.worstYear?.pct ?? null)}
      </div>
      <div className="links">
        <a className="official" href={c.sourceUrl} target="_blank" rel="noreferrer noopener">{isPage(c.sourceUrl) ? "Pagina ufficiale del fondo ↗" : "Relazione ufficiale ↗"}</a>
        {c.isin ? <a href="https://www.bgfml.lu/site/home/prodotti.html?pr=LUXIM" target="_blank" rel="noreferrer noopener">Quota del giorno (sito ufficiale) ↗</a> : null}
      </div>
    </li>
  );
}

export default async function ListinoPage({ searchParams }: { searchParams: Promise<{ q?: string; vista?: string }> }) {
  const id = await requireIdentity();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().toLowerCase();
  const table = sp.vista === "tabella";
  const all = await withDb((db) => withTenant(db, id, (d) => fundList(d), { readOnly: true }));
  const funds = all.filter((f) => !q || f.fund.toLowerCase().includes(q) || f.classes.some((c) => c.isin?.toLowerCase() === q));
  const years = [...new Set(all.flatMap((f) => fundReturns(mainClass(f).navs).value.years.map((y) => y.year)))].sort().slice(-10);
  const lastDate = all.flatMap((f) => f.classes.flatMap((c) => c.navs.map((n) => n.date))).sort().pop();
  return (
    <main>
      <section className="hero compact art art-listino">
        <p className="eyebrow">LISTINO FONDI</p>
        <h1>I fondi che collochiamo, con i valori aggiornati</h1>
        <p>Ultimo valore della quota, rendimento da inizio anno, degli ultimi 3 anni e di ogni anno solare, presi dalle pagine e
          dalle relazioni ufficiali della società di gestione. Si aggiorna da solo ogni giorno{lastDate ? `; ultimo valore: ${day(lastDate)}` : ""}.</p>
      </section>
      {all.length === 0 ? (
        <section className="card"><p>Il listino si sta preparando: la prima lettura delle relazioni ufficiali richiede qualche minuto e parte con l&apos;aggiornamento automatico.</p></section>
      ) : (
        <>
          <form method="get" className="row" role="search">
            <label htmlFor="q" className="sr-only">Cerca un fondo</label>
            <input id="q" name="q" defaultValue={q} placeholder="Cerca per nome o ISIN" />
            {table ? <input type="hidden" name="vista" value="tabella" /> : null}
            <button className="ghost" type="submit">Cerca</button>
            <Link className={table ? "ghost" : "ghost active"} href={`/listino${q ? `?q=${encodeURIComponent(q)}` : ""}`}>Schede</Link>
            <Link className={table ? "ghost active" : "ghost"} href={`/listino?vista=tabella${q ? `&q=${encodeURIComponent(q)}` : ""}`}>Tabella anni</Link>
          </form>
          <div className="example">
            <h3>Come si legge</h3>
            <p>Esempio: se un fondo mostra +10,00% nel 2024 e −10,00% nel 2025, la <b>media annua</b> è 0,00%, ma chi era investito
              dall&apos;inizio ha perso lo 0,50% l&apos;anno: è il <b>rendimento annualizzato</b>, quello che conta davvero nel tempo.</p>
            <p>Per ogni fondo è mostrata la classe ad accumulo in euro per la clientela retail; apri &laquo;Altre classi&raquo; per vedere le
              altre. Le classi a distribuzione non hanno il rendimento calcolato, perché la quota scende quando paga la cedola.</p>
          </div>
          {!table ? <ul className="fundGrid">{funds.map((f) => <FundCard key={f.fund} f={f} />)}</ul> : null}
          {table ? <div className="tableWrap">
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
          </div> : null}
          <p className="fine">Fonte: pagine dei fondi e relazioni annuali e semestrali ufficiali della società di gestione. Rendimenti al netto dei costi della classe,
            senza commissioni di sottoscrizione e tasse. I rendimenti passati non sono indicativi di quelli futuri. Non è una
            raccomandazione né una valutazione di adeguatezza. Gli anni mostrati sono quelli pubblicati nelle relazioni disponibili: il
            listino si allunga di un anno a ogni nuova relazione annuale.</p>
        </>
      )}
    </main>
  );
}
