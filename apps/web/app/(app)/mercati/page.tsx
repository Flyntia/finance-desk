import Link from "next/link";
import type { SeriesId, SeriesValue } from "@finance-desk/db";
import { spreadBps, yearlyInterest } from "@finance-desk/engine";
import { requireIdentity } from "@/lib/auth";
import { marketSnapshot } from "@/lib/markets";

const CAFFE = "https://www.ilcaffedellafinanza.it";
const num = (n: number, d = 2) => n.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });
const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const when = (p: string) => (p.length === 7 ? `${MONTHS[Number(p.slice(5)) - 1]} ${p.slice(0, 4)}` : new Date(`${p}T12:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }));

function Tile({ v, digits = 2 }: { v?: SeriesValue; digits?: number }) {
  if (!v) return <div className="tile"><small>Dato non disponibile ora</small><b>—</b></div>;
  const d = v.previous ? v.last.value - v.previous.value : 0;
  return (
    <div className="tile">
      <small>{v.label}</small>
      <b>{num(v.last.value, digits)}{v.unit}</b>
      <span className={d > 0 ? "up" : d < 0 ? "down" : "muted"}>{v.previous ? `${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${num(Math.abs(d), digits)} dal dato precedente` : ""}</span>
      <small className="muted">{v.last.period > new Date().toISOString().slice(0, 10) ? "in vigore dal " : ""}{when(v.last.period)} · <a href={v.source} target="_blank" rel="noreferrer noopener">BCE ↗</a></small>
    </div>
  );
}

const out = (href: string, text: string) => <li><a href={href} target="_blank" rel="noreferrer noopener">{text} ↗</a></li>;

export const dynamic = "force-dynamic";

export default async function MercatiPage() {
  await requireIdentity();
  const { values: v, loading } = await marketSnapshot();
  const get = (id: SeriesId) => v[id];
  const spread = v.btp10 && v.bund10 ? spreadBps(v.btp10.last.value, v.bund10.last.value).value : null;
  return (
    <main>
      <section className="hero compact art art-mercati">
        <p className="eyebrow">MERCATI</p>
        <h1>Tassi, titoli di Stato, cambi e borse</h1>
        <p>I dati ufficiali della Banca Centrale Europea si aggiornano da soli. Per indici, azioni ed ETF trovi i collegamenti alle
          quotazioni e al <a href={CAFFE} target="_blank" rel="noreferrer noopener">Caffè della Finanza</a>, con le notizie del giorno spiegate semplici.</p>
      </section>

      {loading && Object.keys(v).length < 7 ? <p className="notice">Sto aggiornando i dati dalla BCE: ricarica la pagina tra un minuto.</p> : null}
      <section className="block">
        <div className="sectionHead"><h2>Tassi e BCE</h2><a href={`${CAFFE}/#live`} target="_blank" rel="noreferrer noopener">Le notizie di oggi sul Caffè ↗</a></div>
        <div className="tiles"><Tile v={get("dfr")} /><Tile v={get("y1")} /></div>
        {v.dfr ? <div className="example"><h3>Esempio</h3><p>Con il tasso sui depositi BCE al {num(v.dfr.last.value)}%, 10.000 € su un conto deposito che
          paga lo stesso tasso renderebbero circa {eur(yearlyInterest(10000, v.dfr.last.value).value)} lordi in un anno. Quando la BCE taglia i tassi,
          conti deposito e BOT di nuova emissione rendono meno; le obbligazioni già in portafoglio, invece, si apprezzano.</p></div> : null}
      </section>

      <section className="block">
        <div className="sectionHead"><h2>Titoli di Stato: BTP, BOT e spread</h2></div>
        <div className="tiles">
          <Tile v={get("btp10")} /><Tile v={get("bund10")} />
          <div className="tile"><small>Spread BTP – Bund 10 anni</small><b>{spread === null ? "—" : `${spread} punti`}</b>
            <small className="muted">calcolato dai due rendimenti BCE</small></div>
        </div>
        {spread !== null ? <div className="example"><h3>Esempio</h3><p>Spread di {spread} punti significa che il BTP a 10 anni rende {num(spread / 100)}% in più
          del Bund tedesco: su 10.000 € sono circa {eur(yearlyInterest(10000, spread / 100).value)} di interessi lordi in più all&apos;anno, il
          compenso per un rischio maggiore. Se lo spread sale, i BTP già comprati perdono valore.</p></div> : null}
        <ul className="links">
          {out("https://www.dt.mef.gov.it/it/debito_pubblico/emissioni_titoli_di_stato_interni/", "Aste e nuove emissioni BOT e BTP (MEF)")}
          {out("https://www.borsaitaliana.it/borsa/obbligazioni/mot/btp/lista.html", "Quotazioni dei BTP sul MOT (Borsa Italiana)")}
          {out("https://www.borsaitaliana.it/borsa/obbligazioni/mot/bot/lista.html", "Quotazioni dei BOT sul MOT (Borsa Italiana)")}
        </ul>
      </section>

      <section className="block">
        <div className="sectionHead"><h2>Cambi e inflazione</h2></div>
        <div className="tiles"><Tile v={get("eurusd")} digits={4} /><Tile v={get("hicpIt")} digits={1} /><Tile v={get("hicpEa")} digits={1} /></div>
        {v.hicpIt ? <div className="example"><h3>Esempio</h3><p>Con inflazione al {num(v.hicpIt.last.value, 1)}%, ciò che oggi costa 100 € tra un anno costa circa
          {" "}{num(100 + yearlyInterest(100, v.hicpIt.last.value).value, 2)} €: un investimento che rende meno dell&apos;inflazione fa perdere potere d&apos;acquisto.</p></div> : null}
      </section>

      <section className="block">
        <div className="sectionHead"><h2>Indici, azioni, ETF e fondi</h2><a href={`${CAFFE}/#live`} target="_blank" rel="noreferrer noopener">I numeri del giorno sul Caffè ↗</a></div>
        <div className="mktCats">
          <div><h3>Indici</h3><ul className="links">
            {out("https://www.borsaitaliana.it/borsa/indici/indici-in-continua/dettaglio.html?indexCode=FTSEMIB", "FTSE MIB (Borsa Italiana)")}
            {out("https://it.tradingview.com/markets/indices/quotes-major/", "Principali indici mondiali (TradingView)")}</ul></div>
          <div><h3>Azioni</h3><ul className="links">
            {out("https://www.borsaitaliana.it/borsa/azioni/listino-a-z.html", "Azioni italiane dalla A alla Z (Borsa Italiana)")}
            {out("https://it.tradingview.com/markets/stocks-italy/market-movers-large-cap/", "Le maggiori società italiane (TradingView)")}</ul></div>
          <div><h3>ETF</h3><ul className="links">
            {out("https://www.borsaitaliana.it/borsa/etf.html", "ETF quotati in Italia (Borsa Italiana)")}</ul></div>
          <div><h3>Fondi</h3><ul className="links">
            <li><Link href="/listino">Listino dei nostri fondi, con i rendimenti</Link></li></ul></div>
        </div>
        <div className="example"><h3>Esempio</h3><p>Un ETF sul FTSE MIB replica le 40 maggiori società italiane: se l&apos;indice sale del 10% in un anno, l&apos;ETF
          sale di circa il 10% meno i suoi costi (spesso sotto lo 0,5% annuo). Un fondo attivo, invece, prova a fare meglio dell&apos;indice
          con costi più alti.</p></div>
      </section>

      <section className="block caffe">
        <h2>Il Caffè della Finanza</h2>
        <p>Le notizie di economia dall&apos;Italia e dal mondo, spiegate semplici, con la modalità consulenti.</p>
        <ul className="links">
          {out(`${CAFFE}/#live`, "In diretta e numeri del giorno")}
          {out(`${CAFFE}/#mondo`, "Dal mondo")}
          {out(`${CAFFE}/#impara`, "Impara")}
          {out(`${CAFFE}/#calcolatori`, "Calcolatori")}
          {out(`${CAFFE}/#archivio`, "Archivio")}
        </ul>
      </section>
      <p className="fine">Dati: Banca Centrale Europea (data.ecb.europa.eu), riutilizzo consentito con citazione della fonte. I rendimenti a 10 anni sono
        medie mensili; l&apos;inflazione è il dato mensile più recente pubblicato. Informazioni generali, non raccomandazioni.</p>
    </main>
  );
}
