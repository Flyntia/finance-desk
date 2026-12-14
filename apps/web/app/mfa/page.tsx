import { MfaForm } from "./mfa-form";

export default function MfaPage() {
  return (
    <main className="authShell">
      <section className="authCard" aria-labelledby="mfa-title">
        <div className="mark" aria-hidden="true">FD</div>
        <h1 id="mfa-title">Conferma con impronta</h1>
        <p className="muted">Dopo la password serve la conferma con impronta o Face ID: obbligatoria per tutti gli account.</p>
        <MfaForm />
      </section>
    </main>
  );
}
