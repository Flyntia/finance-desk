import { openInvitation } from "@finance-desk/db";
import { withDb } from "@/lib/db";
import { SignupForm } from "./signup-form";

export const dynamic = "force-dynamic";

/** Public page reached only with a one-time invitation link created by the owner. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await withDb((db) => openInvitation(db, token));
  return (
    <main className="authShell">
      <section className="authCard wide" aria-labelledby="inv-title">
        <div className="mark" aria-hidden="true">FD</div>
        {inv ? (
          <>
            <h1 id="inv-title">Benvenuto in Finance Desk</h1>
            <p className="muted">{inv.name}, sei stato invitato nello studio <b>{inv.orgName}</b>. Completa i tuoi dati: compariranno in alto
              nei report che prepari. Potrai cambiarli in seguito solo chiedendolo al titolare.</p>
            <SignupForm token={token} name={inv.name} email={inv.email} />
          </>
        ) : (
          <>
            <h1 id="inv-title">Invito non valido</h1>
            <p className="muted">Il link è scaduto, è già stato usato oppure è stato sostituito da un invito più recente. Chiedi al titolare un nuovo invito.</p>
          </>
        )}
      </section>
    </main>
  );
}
