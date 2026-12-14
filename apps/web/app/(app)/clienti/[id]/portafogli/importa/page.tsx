import Link from "next/link";
import { getClient, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { PortfolioImportForm } from "./PortfolioImportForm";

export default async function PortfolioImportPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await requireIdentity();
  const clientId = parseUuid((await params).id);
  const c = clientId ? await withDb((db) => withTenant(db, id, (d) => getClient(d, clientId), { readOnly: true })) : null;
  if (!c || !c.canWrite) return <main><p className="error">Cliente non trovato o non modificabile.</p></main>;
  return (
    <main>
      <p><Link href={`/clienti/${c.id}`}>← {c.displayName}</Link></p>
      <section className="hero compact">
        <p className="eyebrow">IMPORTA PORTAFOGLIO</p>
        <h1>{c.displayName}</h1>
        <p>Carica l&apos;estratto in CSV: servono almeno strumento e controvalore. ISIN, classe di attività, valuta e scadenza rendono l&apos;analisi più completa. Nulla viene salvato prima della conferma; l&apos;app non modifica né negozia il portafoglio.</p>
      </section>
      <PortfolioImportForm clientId={c.id} />
    </main>
  );
}
