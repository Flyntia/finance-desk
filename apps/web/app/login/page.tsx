import { LoginForm } from "./login-form";

const MESSAGES: Record<string, string> = {
  session: "Sessione scaduta o revocata: accedi di nuovo.",
  denied: "Questo account non è abilitato in Finance Desk. Chiedi a un amministratore dello studio.",
  choose_org: "Il tuo account appartiene a più studi: la scelta dello studio arriva nel prossimo aggiornamento.",
  logout: "Sei uscito da Finance Desk.",
  benvenuto: "Registrazione completata: accedi con la tua email e la password, poi registra l'impronta o il Face ID.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  const m = r ? MESSAGES[r] : undefined;
  return (
    <main className="authShell">
      <section className="authCard" aria-labelledby="login-title">
        <div className="mark" aria-hidden="true">FD</div>
        <h1 id="login-title">Accedi a Finance Desk</h1>
        <p className="muted">Account personale. Dopo la password ti verrà chiesta la conferma con impronta o Face ID.</p>
        {m ? <p className="notice" role="status">{m}</p> : null}
        <LoginForm />
        <p className="fine">Non esiste la registrazione libera: si entra solo con l'invito del titolare.</p>
      </section>
    </main>
  );
}
