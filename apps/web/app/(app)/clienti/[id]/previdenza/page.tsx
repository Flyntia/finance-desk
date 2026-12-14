import Link from "next/link";
import { getClient, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { PensionForm } from "./PensionForm";

export default async function PensionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string }> }) {
  const id = await requireIdentity();
  const clientId = parseUuid((await params).id);
  const r = (await searchParams).r;
  const c = clientId ? await withDb((db) => withTenant(db, id, (d) => getClient(d, clientId), { readOnly: true })) : null;
  if (!c) return <main><p className="error">Cliente non trovato.</p></main>;
  return (
    <main>
      <p><Link href={`/clienti/${c.id}`}>← {c.displayName}</Link></p>
      <section className="hero compact">
        <p className="eyebrow">PREVIDENZA</p>
        <h1>Divario previdenziale · {c.displayName}</h1>
        <p>Stima in euro di oggi di quanto manca tra il reddito desiderato e la pensione pubblica attesa. La pensione pubblica non la calcola l&apos;app: inseriscila dalla simulazione ufficiale e indica la fonte. Rendimenti, inflazione e durata dell&apos;erogazione sono ipotesi tue, mostrate nel risultato e nel PDF.</p>
      </section>
      {r === "invalid" ? <p className="error">Dati non validi: ricalcola.</p> : r === "forbidden" ? <p className="error">Operazione non consentita.</p> : null}
      <PensionForm clientId={c.id} canWrite={c.canWrite} />
    </main>
  );
}
