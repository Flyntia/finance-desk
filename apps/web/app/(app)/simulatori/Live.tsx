"use client";
import { useMemo, useState } from "react";
import { pensionDeduction, scenarioBand, simulateLumpSum, simulatePacPlan, simulateWithdrawals, type Explained, type GrowthResult } from "@finance-desk/engine";

export type LiveTab = "pac" | "unico" | "confronto" | "decumulo" | "previdenza";
const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const pc = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`;

// Long-run assumptions offered as a starting point (editable): mean yearly return and yearly swing of the asset mix.
const PROFILES = {
  prudente: { label: "Prudente", mean: 3, sd: 5 },
  bilanciato: { label: "Bilanciato", mean: 4.75, sd: 9 },
  azionario: { label: "Azionario", mean: 6.5, sd: 15 },
} as const;
type Profile = keyof typeof PROFILES;

function Slider({ label, value, set, min, max, step, fmt }: { label: string; value: number; set: (v: number) => void; min: number; max: number; step: number; fmt: (v: number) => string }) {
  return (
    <label><span className="v"><span>{label}</span><output>{fmt(value)}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} aria-label={label} />
    </label>
  );
}

function safe<T>(f: () => T): T | string { try { return f(); } catch (e) { return (e as Error).message; } }

function Chart({ series }: { series: { name: string; color: string; pts: { year: number; value: number }[] }[] }) {
  const all = series.flatMap((s) => s.pts);
  if (!all.length) return null;
  const w = 640, h = 240, maxY = Math.max(...all.map((p) => p.value), 1), maxX = Math.max(...all.map((p) => p.year), 1);
  const x = (v: number) => 40 + (v / maxX) * (w - 56), y = (v: number) => h - 26 - (v / maxY) * (h - 46);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxY);
  return (
    <svg className="chartLive" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Andamento nel tempo">
      {ticks.map((t) => <g key={t}><line x1={40} x2={w - 12} y1={y(t)} y2={y(t)} stroke="#eee" /><text x={36} y={y(t) + 4} fontSize="10" textAnchor="end" fill="#777">{t >= 1000 ? `${Math.round(t / 1000)}k` : Math.round(t)}</text></g>)}
      {series.map((s) => <polyline key={s.name} fill="none" stroke={s.color} strokeWidth={s.name === "Versato" ? 1.5 : 2.5} strokeDasharray={s.name === "Versato" ? "5 4" : undefined}
        points={[{ year: 0, value: 0 }, ...s.pts].map((p) => `${x(p.year).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} />)}
      <text x={w - 12} y={h - 8} fontSize="10" textAnchor="end" fill="#777">anni</text>
      {series.map((s, i) => <g key={s.name} transform={`translate(${48 + i * 120},14)`}><line x1={0} x2={18} y1={0} y2={0} stroke={s.color} strokeWidth={2.5} /><text x={22} y={4} fontSize="11" fill="#333">{s.name}</text></g>)}
    </svg>
  );
}

function Explain({ r }: { r: Explained<unknown> }) {
  return (
    <details className="explain"><summary>Come è calcolato</summary>
      <p><code>{r.formula}</code></p>
      <ul>{r.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
      <ul className="muted">{r.limits.map((a) => <li key={a}>{a}</li>)}</ul>
    </details>
  );
}

/** PAC and lump sum with three scenarios, computed while the sliders move. */
function Growth({ mode }: { mode: "pac" | "unico" }) {
  const [amount, setAmount] = useState(mode === "pac" ? 200 : 50000);
  const [initial, setInitial] = useState(0);
  const [years, setYears] = useState(mode === "pac" ? 15 : 10);
  const [profile, setProfile] = useState<Profile>("bilanciato");
  const [mean, setMean] = useState<number>(PROFILES.bilanciato.mean);
  const [sd, setSd] = useState<number>(PROFILES.bilanciato.sd);
  const [fee, setFee] = useState(mode === "pac" ? 3 : 0);
  const [cost, setCost] = useState(2);
  const pick = (p: Profile) => { setProfile(p); setMean(PROFILES[p].mean); setSd(PROFILES[p].sd); };
  const res = useMemo(() => safe(() => {
    const band = scenarioBand({ meanPct: mean, sdPct: sd, years, gradual: mode === "pac" });
    const run = (rate: number) => mode === "pac"
      ? simulatePacPlan({ monthly: amount, years, ratePct: rate, initial, entryFeePct: fee, annualCostPct: cost })
      : simulateLumpSum({ capital: amount, years, ratePct: rate, entryFeePct: fee, annualCostPct: cost });
    return { band, pru: run(band.value.prudentPct), med: run(band.value.meanPct), fav: run(band.value.favourablePct) };
  }), [mode, amount, initial, years, mean, sd, fee, cost]);
  const v = typeof res === "string" ? null : res;
  const card = (name: string, r: Explained<GrowthResult>, rate: number, mid = false) => (
    <div className={mid ? "mid" : ""}><span>{name}</span><b>{eur(r.value.net)}</b><small>{pc(rate)} l&apos;anno lordo · netto tasse</small></div>
  );
  return (
    <div className="simLive">
      <div className="ctrls">
        {mode === "pac"
          ? <Slider label="Rata mensile" value={amount} set={setAmount} min={50} max={3000} step={10} fmt={eur} />
          : <Slider label="Capitale" value={amount} set={setAmount} min={5000} max={1000000} step={5000} fmt={eur} />}
        {mode === "pac" ? <Slider label="Versamento iniziale" value={initial} set={setInitial} min={0} max={100000} step={500} fmt={eur} /> : null}
        <Slider label="Durata" value={years} set={setYears} min={1} max={40} step={1} fmt={(n) => `${n} anni`} />
        <div><b>Tipo di investimento</b>
          <div className="seg" role="group">{(Object.keys(PROFILES) as Profile[]).map((p) => <button key={p} type="button" aria-pressed={profile === p} onClick={() => pick(p)}>{PROFILES[p].label}</button>)}</div></div>
        <Slider label="Rendimento medio annuo" value={mean} set={setMean} min={-2} max={12} step={0.25} fmt={(n) => `${n.toLocaleString("it-IT")}%`} />
        <Slider label="Oscillazione annua" value={sd} set={setSd} min={0} max={30} step={0.5} fmt={(n) => `${n.toLocaleString("it-IT")}%`} />
        <Slider label="Commissione d'ingresso" value={fee} set={setFee} min={0} max={5} step={0.25} fmt={(n) => `${n.toLocaleString("it-IT")}%`} />
        <Slider label="Costi annui (dal KID)" value={cost} set={setCost} min={0} max={4} step={0.05} fmt={(n) => `${n.toLocaleString("it-IT")}%`} />
      </div>
      <section className="card">
        {v ? <>
          <h2>{mode === "pac" ? `${eur(amount)} al mese per ${years} anni` : `${eur(amount)} investiti per ${years} anni`}</h2>
          <div className="scen3">{card("Prudente", v.pru, v.band.value.prudentPct)}{card("Medio", v.med, v.band.value.meanPct, true)}{card("Favorevole", v.fav, v.band.value.favourablePct)}</div>
          <div className="kpis"><div><small>Versato</small><b>{eur(v.med.value.paid)}</b></div><div><small>Guadagno (medio)</small><b>{eur(v.med.value.gain)}</b></div><div><small>Tasse 26% (medio)</small><b>{eur(v.med.value.tax)}</b></div></div>
          <Chart series={[
            { name: "Favorevole", color: "#1d6b35", pts: v.fav.value.rows },
            { name: "Medio", color: "#000", pts: v.med.value.rows },
            { name: "Prudente", color: "#c21b17", pts: v.pru.value.rows },
            { name: "Versato", color: "#999", pts: v.med.value.rows.map((r) => ({ year: r.year, value: r.paid })) },
          ]} />
          <p className="muted small">Prudente: solo 1 caso su 10 va peggio; favorevole: solo 1 su 10 va meglio. In un singolo anno il valore può scendere anche molto.</p>
          <Explain r={v.band} /><Explain r={v.med} />
        </> : <p className="error" role="alert">Controlla i dati: {String(res)}.</p>}
      </section>
    </div>
  );
}

function Confronto() {
  const [cap, setCap] = useState(60000), [mesi, setMesi] = useState(24), [anni, setAnni] = useState(10), [rend, setRend] = useState(4);
  const r = useMemo(() => safe(() => {
    const a = simulateLumpSum({ capital: cap, years: anni, ratePct: rend });
    const b = simulatePacPlan({ monthly: cap / mesi, years: Math.ceil(mesi / 12), ratePct: rend });
    return { a, gradual: b.value.gross * Math.pow(1 + rend / 100, Math.max(0, anni - Math.ceil(mesi / 12))) };
  }), [cap, mesi, anni, rend]);
  return (
    <div className="simLive">
      <div className="ctrls">
        <Slider label="Capitale disponibile" value={cap} set={setCap} min={5000} max={1000000} step={5000} fmt={eur} />
        <Slider label="Ingresso graduale in" value={mesi} set={setMesi} min={3} max={48} step={1} fmt={(n) => `${n} mesi`} />
        <Slider label="Orizzonte totale" value={anni} set={setAnni} min={4} max={30} step={1} fmt={(n) => `${n} anni`} />
        <Slider label="Rendimento annuo ipotizzato" value={rend} set={setRend} min={-2} max={10} step={0.25} fmt={(n) => `${n.toLocaleString("it-IT")}%`} />
      </div>
      <section className="card">{typeof r === "string" ? <p className="error">Controlla i dati: {r}.</p> : <>
        <h2>Tutto subito o un po&apos; alla volta?</h2>
        <div className="scen3"><div><span>Tutto subito</span><b>{eur(r.a.value.gross)}</b><small>dopo {anni} anni</small></div><div className="mid"><span>Differenza</span><b>{eur(r.a.value.gross - r.gradual)}</b><small>a favore di «subito» se i mercati salgono sempre</small></div><div><span>In {mesi} mesi</span><b>{eur(r.gradual)}</b><small>dopo {anni} anni</small></div></div>
        <p className="muted">Con un rendimento sempre positivo entrare subito rende di più. L&apos;ingresso graduale (PAC dal conto o Twin Mix) serve a ridurre il rischio di investire tutto il giorno prima di un ribasso: è una scelta sul rischio, non sul rendimento.</p>
        <Explain r={r.a} /></>}</section>
    </div>
  );
}

function Decumulo() {
  const [cap, setCap] = useState(200000), [prel, setPrel] = useState(12000), [rend, setRend] = useState(2);
  const r = useMemo(() => safe(() => simulateWithdrawals({ capital: cap, yearlyWithdrawal: prel, ratePct: rend })), [cap, prel, rend]);
  return (
    <div className="simLive">
      <div className="ctrls">
        <Slider label="Capitale" value={cap} set={setCap} min={10000} max={2000000} step={10000} fmt={eur} />
        <Slider label="Prelievo annuo" value={prel} set={setPrel} min={1000} max={150000} step={500} fmt={eur} />
        <Slider label="Rendimento annuo ipotizzato" value={rend} set={setRend} min={-2} max={8} step={0.25} fmt={(n) => `${n.toLocaleString("it-IT")}%`} />
      </div>
      <section className="card">{typeof r === "string" ? <p className="error">Controlla i dati: {r}.</p> : <>
        <h2>{r.value.years ? `Il capitale dura circa ${r.value.years} anni` : "Con queste ipotesi il capitale dura oltre 60 anni"}</h2>
        <p className="muted">{eur(prel / 12)} al mese. Utile per spiegare un decumulo o una rendita da un capitale.</p>
        <Chart series={[{ name: "Capitale residuo", color: "#000", pts: r.value.rows.map((x) => ({ year: x.year, value: x.left })) }]} />
        <Explain r={r} /></>}</section>
    </div>
  );
}

function Previdenza() {
  const [vers, setVers] = useState(5300), [aliq, setAliq] = useState(33);
  const r = useMemo(() => safe(() => pensionDeduction({ yearlyContribution: vers, marginalRatePct: aliq })), [vers, aliq]);
  return (
    <div className="simLive">
      <div className="ctrls">
        <Slider label="Versamento annuo" value={vers} set={setVers} min={0} max={10000} step={100} fmt={eur} />
        <div><b>Aliquota IRPEF più alta del cliente</b><div className="seg" role="group">{[23, 33, 43].map((a) => <button key={a} type="button" aria-pressed={aliq === a} onClick={() => setAliq(a)}>{a}%</button>)}</div>
          <small className="muted">23% fino a 28.000 €, 33% fino a 50.000 €, 43% oltre (2026)</small></div>
      </div>
      <section className="card">{typeof r === "string" ? <p className="error">Controlla i dati: {r}.</p> : <>
        <h2>Tasse risparmiate: {eur(r.value.saving)} l&apos;anno</h2>
        <div className="scen3"><div><span>Deducibile</span><b>{eur(r.value.deductible)}</b></div><div className="mid"><span>Tasse risparmiate</span><b>{eur(r.value.saving)}</b></div><div><span>Costo reale</span><b>{eur(r.value.netCost)}</b></div></div>
        <p className="muted">Su ogni 100 € versati, lo Stato ne restituisce {aliq} con la dichiarazione dei redditi.</p>
        <Explain r={r} /></>}</section>
    </div>
  );
}

export function LiveSimulator({ tab }: { tab: LiveTab }) {
  if (tab === "pac" || tab === "unico") return <Growth key={tab} mode={tab} />;
  if (tab === "confronto") return <Confronto />;
  if (tab === "decumulo") return <Decumulo />;
  return <Previdenza />;
}
