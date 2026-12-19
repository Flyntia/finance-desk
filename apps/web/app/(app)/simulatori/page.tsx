import Link from "next/link";
import { requireIdentity } from "@/lib/auth";
import { LiveSimulator, type LiveTab } from "./Live";

const TABS: Record<LiveTab, string> = { pac: "PAC", unico: "Versamento unico", confronto: "PAC o unico?", decumulo: "Quanto dura il capitale", previdenza: "Previdenza: tasse risparmiate" };

export default async function Simulatori({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  await requireIdentity();
  const t = (await searchParams).t;
  const tab: LiveTab = (t && t in TABS ? t : "pac") as LiveTab;
  return (
    <main>
      <section className="hero compact"><p className="eyebrow">SIMULATORI</p><h1>Fai due conti, dal vivo</h1>
        <p>Sposta i cursori: i risultati cambiano subito, con tre scenari (prudente, medio, favorevole). Per i costi usa quelli del KID del
          prodotto. Non sono previsioni né promesse di rendimento.</p></section>
      <nav className="chips">{(Object.keys(TABS) as LiveTab[]).map((k) => <Link key={k} href={`/simulatori?t=${k}`} className={k === tab ? "on" : ""}>{TABS[k]}</Link>)}</nav>
      <LiveSimulator tab={tab} />
    </main>
  );
}
