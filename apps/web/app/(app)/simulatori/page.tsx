import Link from "next/link";
import { parseDecimal, pensionDeduction, simulateLumpSum, simulatePacPlan, simulateWithdrawals, type Explained, type GrowthResult } from "@finance-desk/engine";
import { requireIdentity } from "@/lib/auth";

const TABS = { pac: "PAC", unico: "Versamento unico", confronto: "PAC o unico?", decumulo: "Quanto dura il capitale", previdenza: "Previdenza: tasse risparmiate" } as const;
type Tab = keyof typeof TABS;
const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
type SP = Record<string, string | undefined>;
const num = (sp: SP, k: string, d: number) => { const v = sp[k] !== undefined ? parseDecimal(sp[k]!) : d; return Number.isFinite(v) ? v : NaN; };

function Field({ name, label, value, suffix }: { name: string; label: string; value: number; suffix: string }) {
  return <label>{label}<span className="row"><input name={name} defaultValue={Number.isFinite(value) ? String(value).replace(".", ",") : ""} inputMode="decimal" required /> {suffix}</span></label>;
}

function Growth({ r, title }: { r: Explained<GrowthResult>; title: string }) {
  const v = r.value, max = Math.max(...v.rows.map((x) => x.value), 1);
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="kpis">
        <div><small>Versato</small><b>{eur(v.paid)}</b></div>
        <div><small>Valore stimato</small><b>{eur(v.gross)}</b></div>
        <div><small>Guadagno</small><b>{eur(v.gain)}</b></div>
        <div><small>Netto dopo il 26%</small><b>{eur(v.net)}</b></div>
      </div>
      <div className="bars" aria-label="Andamento anno per anno">
        {v.rows.map((x) => <div key={x.year} title={`Anno ${x.year}: ${eur(x.value)} (versato ${eur(x.paid)})`}><span style={{ height: `${(x.value / max) * 100}%` }} /><i style={{ height: `${(x.paid / max) * 100}%` }} /></div>)}
      </div>
      <p className="muted small">Barra blu: valore stimato · barra grigia: versato. Passa sopra una barra per il dettaglio.</p>
      <Explain r={r} />
    </section>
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

function safe<T>(f: () => T): T | string { try { return f(); } catch (e) { return (e as Error).message; } }
const Err = ({ m }: { m: string }) => <p className="error" role="alert">Controlla i dati: {m}.</p>;

export default async function Simulatori({ searchParams }: { searchParams: Promise<SP> }) {
  await requireIdentity();
  const sp = await searchParams;
  const tab: Tab = (sp.t && sp.t in TABS ? sp.t : "pac") as Tab;
  const costs = <><Field name="ing" label="Commissione d'ingresso" value={num(sp, "ing", 0)} suffix="%" /><Field name="cos" label="Costi annui (dal KID)" value={num(sp, "cos", 0)} suffix="% l'anno" /></>;
  let body: React.ReactNode;
  if (tab === "pac") {
    const r = safe(() => simulatePacPlan({ monthly: num(sp, "rata", 200), years: num(sp, "anni", 15), ratePct: num(sp, "rend", 4), initial: num(sp, "ini", 0), entryFeePct: num(sp, "ing", 0), annualCostPct: num(sp, "cos", 0) }));
    body = <><form className="simform"><input type="hidden" name="t" value="pac" />
      <Field name="rata" label="Rata mensile" value={num(sp, "rata", 200)} suffix="€" /><Field name="anni" label="Durata" value={num(sp, "anni", 15)} suffix="anni" />
      <Field name="ini" label="Versamento iniziale" value={num(sp, "ini", 0)} suffix="€" /><Field name="rend" label="Rendimento annuo ipotizzato" value={num(sp, "rend", 4)} suffix="%" />{costs}
      <button className="primary">Calcola</button></form>
      {typeof r === "string" ? <Err m={r} /> : <Growth r={r} title="Risultato del PAC" />}</>;
  } else if (tab === "unico") {
    const r = safe(() => simulateLumpSum({ capital: num(sp, "cap", 50000), years: num(sp, "anni", 10), ratePct: num(sp, "rend", 4), entryFeePct: num(sp, "ing", 0), annualCostPct: num(sp, "cos", 0) }));
    body = <><form className="simform"><input type="hidden" name="t" value="unico" />
      <Field name="cap" label="Capitale" value={num(sp, "cap", 50000)} suffix="€" /><Field name="anni" label="Durata" value={num(sp, "anni", 10)} suffix="anni" />
      <Field name="rend" label="Rendimento annuo ipotizzato" value={num(sp, "rend", 4)} suffix="%" />{costs}
      <button className="primary">Calcola</button></form>
      {typeof r === "string" ? <Err m={r} /> : <Growth r={r} title="Risultato del versamento unico" />}</>;
  } else if (tab === "confronto") {
    const cap = num(sp, "cap", 60000), mesi = num(sp, "mesi", 24), anni = num(sp, "anni", 10), rend = num(sp, "rend", 4);
    const a = safe(() => simulateLumpSum({ capital: cap, years: anni, ratePct: rend }));
    const b = safe(() => simulatePacPlan({ monthly: cap / mesi, years: Math.ceil(mesi / 12), ratePct: rend }));
    body = <><form className="simform"><input type="hidden" name="t" value="confronto" />
      <Field name="cap" label="Capitale disponibile" value={cap} suffix="€" /><Field name="mesi" label="Ingresso graduale in" value={mesi} suffix="mesi" />
      <Field name="anni" label="Orizzonte totale" value={anni} suffix="anni" /><Field name="rend" label="Rendimento annuo ipotizzato" value={rend} suffix="%" />
      <button className="primary">Confronta</button></form>
      {typeof a === "string" || typeof b === "string" ? <Err m={String(typeof a === "string" ? a : b)} /> : (
        <section className="card"><h2>Con rendimento costante</h2>
          <p>Tutto subito: <b>{eur(a.value.gross)}</b> dopo {anni} anni. Ingresso graduale in {mesi} mesi: circa <b>{eur(b.value.gross * Math.pow(1 + rend / 100, Math.max(0, anni - Math.ceil(mesi / 12))))}</b>.</p>
          <p className="muted">Con un rendimento sempre positivo entrare subito rende di più. L&apos;ingresso graduale (PAC dal conto o Twin Mix) non serve a guadagnare di più ma a ridurre il rischio di investire tutto il giorno prima di un ribasso: è una scelta sul rischio, non sul rendimento.</p>
          <Explain r={a} /></section>)}</>;
  } else if (tab === "decumulo") {
    const r = safe(() => simulateWithdrawals({ capital: num(sp, "cap", 200000), yearlyWithdrawal: num(sp, "prel", 12000), ratePct: num(sp, "rend", 2) }));
    body = <><form className="simform"><input type="hidden" name="t" value="decumulo" />
      <Field name="cap" label="Capitale" value={num(sp, "cap", 200000)} suffix="€" /><Field name="prel" label="Prelievo annuo" value={num(sp, "prel", 12000)} suffix="€" />
      <Field name="rend" label="Rendimento annuo ipotizzato" value={num(sp, "rend", 2)} suffix="%" /><button className="primary">Calcola</button></form>
      {typeof r === "string" ? <Err m={r} /> : (
        <section className="card"><h2>{r.value.years ? `Il capitale dura circa ${r.value.years} anni` : "Con queste ipotesi il capitale dura oltre 60 anni"}</h2>
          <p className="muted">Utile per spiegare un decumulo (es. servizio Decumulo delle polizze BG o rendita da un capitale).</p>
          <Explain r={r} /></section>)}</>;
  } else {
    const r = safe(() => pensionDeduction({ yearlyContribution: num(sp, "vers", 5300), marginalRatePct: num(sp, "aliq", 35) }));
    body = <><form className="simform"><input type="hidden" name="t" value="previdenza" />
      <Field name="vers" label="Versamento annuo" value={num(sp, "vers", 5300)} suffix="€" />
      <label>Aliquota IRPEF più alta del cliente<select name="aliq" defaultValue={String(num(sp, "aliq", 35))}><option value="23">23% (fino a 28.000 €)</option><option value="35">35% (28.000–50.000 €)</option><option value="43">43% (oltre 50.000 €)</option></select></label>
      <button className="primary">Calcola</button></form>
      {typeof r === "string" ? <Err m={r} /> : (
        <section className="card"><h2>Risparmio fiscale: {eur(r.value.saving)} l&apos;anno</h2>
          <div className="kpis"><div><small>Deducibile</small><b>{eur(r.value.deductible)}</b></div><div><small>Tasse risparmiate</small><b>{eur(r.value.saving)}</b></div><div><small>Costo reale del versamento</small><b>{eur(r.value.netCost)}</b></div></div>
          <Explain r={r} /></section>)}</>;
  }
  return (
    <main>
      <section className="hero compact"><p className="eyebrow">SIMULATORI</p><h1>Fai due conti</h1>
        <p>Calcoli trasparenti da mostrare in colloquio. Per i costi usa i dati del KID del prodotto. Non sono previsioni né promesse di rendimento.</p></section>
      <nav className="chips">{(Object.keys(TABS) as Tab[]).map((k) => <Link key={k} href={`/simulatori?t=${k}`} className={k === tab ? "on" : ""}>{TABS[k]}</Link>)}</nav>
      {body}
    </main>
  );
}
