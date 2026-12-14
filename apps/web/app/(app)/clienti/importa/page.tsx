import Link from "next/link";
import { requireIdentity } from "@/lib/auth";
import { ImportForm } from "./ImportForm";

export default async function ImportPage() {
  const id = await requireIdentity();
  return (
    <main>
      <p><Link href="/clienti">← Clienti</Link></p>
      <section className="hero compact">
        <p className="eyebrow">IMPORTA CLIENTI</p>
        <h1>Importa da un file CSV</h1>
        <p>Prima vedi l&apos;anteprima con gli errori riga per riga; non viene salvato nulla finché non confermi.</p>
      </section>
      <div className="card">
        <p><b>Colonne riconosciute</b> (separatore «;» o «,», prima riga = intestazioni): <code>nominativo</code> (obbligatoria), <code>nome</code>, <code>telefono</code>, <code>email</code>, <code>codice</code>, <code>data di nascita</code>.</p>
        <p className="muted small">I consensi WhatsApp non si importano: vanno registrati uno per uno con data e fonte. {id.role === "advisor" ? "I clienti importati saranno affidati a te." : ""}</p>
        <p className="error small">Finché la checklist di go-live non è completata, usa solo dati di prova, non clienti reali.</p>
      </div>
      <ImportForm />
    </main>
  );
}
