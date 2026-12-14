import { requireIdentity } from "@/lib/auth";
import { serverConfigured } from "@/lib/assistant";
import { PlanChat } from "./PlanChat";

export default async function Pianifica() {
  await requireIdentity();
  return (
    <main>
      <section className="hero compact"><p className="eyebrow">PIANIFICA CON L&apos;AI</p><h1>Costruisci un piano per un cliente</h1>
        <p>Ipotesi di lavoro per te, non per il cliente: la scelta dei prodotti e la valutazione di adeguatezza restano tue. Non scrivere nomi o dati personali.</p></section>
      {serverConfigured() ? null : <p className="error" role="alert">L&apos;AI non è ancora collegata su questo server: serve la chiave del servizio (vedi istruzioni del titolare).</p>}
      <PlanChat />
    </main>
  );
}
