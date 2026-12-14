"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Second step of the login: a passkey (fingerprint, Face ID, Windows Hello). The authenticator-app code (TOTP) is kept
// only to move an existing account over: it is asked once, the passkey is registered and the TOTP factor is removed.
type State =
  | { step: "loading" }
  | { step: "register" } // no second factor yet: create the passkey
  | { step: "bio"; factorId: string } // passkey ready: use it
  | { step: "migrate"; totpId: string } // old authenticator: one last code, then passkey
  | { step: "error"; message: string };

let inflight: Promise<State | "login"> | null = null;

async function prepare(): Promise<State | "login"> {
  const supabase = createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return "login";
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return { step: "error", message: "Impossibile leggere i metodi di verifica. Ricarica la pagina." };
  const bio = data.all.find((f) => f.factor_type === "webauthn" && f.status === "verified");
  if (bio) return { step: "bio", factorId: bio.id };
  for (const f of data.all.filter((f) => f.status === "unverified")) await supabase.auth.mfa.unenroll({ factorId: f.id });
  const totp = data.all.find((f) => f.factor_type === "totp" && f.status === "verified");
  if (totp) return { step: "migrate", totpId: totp.id };
  return { step: "register" };
}

const bioMessage = (code?: string, msg?: string) =>
  code?.includes("not_enabled") || /not enabled|disabled/i.test(msg ?? "")
    ? "La verifica con impronta non è ancora attiva sul servizio di accesso: va accesa una volta dal pannello Supabase (Authentication → Multi-Factor → WebAuthn)."
    : /abort|cancel|NotAllowed/i.test(`${code} ${msg}`)
      ? "Verifica annullata o scaduta. Riprova e conferma con impronta o Face ID."
      : "Verifica con impronta non riuscita. Usa un browser recente (Safari, Chrome) su un dispositivo con impronta o Face ID.";

export function MfaForm() {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    inflight ??= prepare().finally(() => { inflight = null; });
    inflight.then((s) => {
      if (cancelled) return;
      if (s === "login") return router.replace("/login");
      setState(s);
    });
    return () => { cancelled = true; };
  }, [router]);

  async function finish() {
    const res = await fetch("/auth/session", { method: "POST" });
    if (!res.ok) {
      await createClient().auth.signOut();
      return router.replace("/login?r=denied");
    }
    router.replace("/");
    router.refresh();
  }

  async function registerPasskey(): Promise<boolean> {
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.webauthn.register({ friendlyName: `Finance Desk ${new Date().toLocaleDateString("it-IT")}` });
    if (error) { setError(bioMessage((error as { code?: string }).code, error.message)); return false; }
    return true;
  }

  async function onBio() {
    if (state.step !== "bio" && state.step !== "register") return;
    setBusy(true); setError(null);
    const supabase = createClient();
    if (state.step === "bio") {
      const { error } = await supabase.auth.mfa.webauthn.authenticate({ factorId: state.factorId });
      if (error) { setBusy(false); return setError(bioMessage((error as { code?: string }).code, error.message)); }
    } else if (!(await registerPasskey())) return setBusy(false);
    await finish();
  }

  async function onMigrate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state.step !== "migrate") return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    setBusy(true); setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: state.totpId, code });
    if (error) { setBusy(false); return setError("Codice non valido o scaduto. Usa il codice attuale dell'app."); }
    if (await registerPasskey()) await supabase.auth.mfa.unenroll({ factorId: state.totpId }); // authenticator off for good
    await finish();
  }

  if (state.step === "loading") return <p className="muted">Caricamento…</p>;
  if (state.step === "error") return <p className="error" role="alert">{state.message}</p>;
  if (state.step === "migrate") return (
    <form onSubmit={onMigrate} className="form">
      <p><b>Ultima volta con l&apos;app di autenticazione.</b> Scrivi il codice di 6 cifre: subito dopo il telefono o il computer ti chiederà impronta o Face ID, e da quel momento userai solo quella.</p>
      <label htmlFor="code">Codice</label>
      <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required />
      {error ? <p className="error" role="alert">{error}</p> : null}
      <button className="primary" type="submit" disabled={busy}>{busy ? "Attendi…" : "Continua"}</button>
    </form>
  );
  return (
    <div className="form">
      <p>{state.step === "bio"
        ? "Conferma che sei tu con impronta, Face ID o il blocco schermo del dispositivo."
        : "Prima volta su questo account: registra l'impronta o il Face ID di questo dispositivo. Dalla prossima volta basterà toccare il sensore."}</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <button className="primary big" type="button" onClick={onBio} disabled={busy}>
        {busy ? "In attesa del sensore…" : state.step === "bio" ? "👆 Accedi con impronta o Face ID" : "👆 Registra impronta o Face ID"}
      </button>
    </div>
  );
}
