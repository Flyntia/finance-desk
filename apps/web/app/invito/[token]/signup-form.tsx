"use client";
import { useActionState } from "react";
import { signupAction, type SignupState } from "./actions";

export function SignupForm({ token, name, email }: { token: string; name: string; email: string }) {
  const [state, action, busy] = useActionState<SignupState, FormData>(signupAction.bind(null, token), { error: null });
  return (
    <form action={action} className="form">
      <fieldset>
        <legend>I tuoi dati nei report</legend>
        <label htmlFor="name">Nome e cognome</label>
        <input id="name" name="name" defaultValue={name} required maxLength={120} autoComplete="name" />
        <label htmlFor="title">Qualifica</label>
        <input id="title" name="title" required maxLength={120} placeholder="Consulente finanziario" />
        <label htmlFor="office">Sede o ufficio</label>
        <input id="office" name="office" required maxLength={200} placeholder="Via…, città" autoComplete="street-address" />
        <label htmlFor="phone">Telefono</label>
        <input id="phone" name="phone" type="tel" required maxLength={25} autoComplete="tel" />
        <label htmlFor="email">Email da mostrare nei report</label>
        <input id="email" name="email" type="email" defaultValue={email} required maxLength={200} />
        <label htmlFor="website">Sito (facoltativo)</label>
        <input id="website" name="website" type="url" maxLength={200} placeholder="https://" />
        <label htmlFor="logo">Logo (facoltativo, PNG o JPEG fino a 2 MB)</label>
        <input id="logo" name="logo" type="file" accept="image/png,image/jpeg" />
      </fieldset>
      <fieldset>
        <legend>Accesso</legend>
        <p className="fine">Email di accesso: <b>{email}</b>. Dopo la password ti verrà chiesto di registrare l&apos;impronta o il Face ID.</p>
        <label htmlFor="password">Password (almeno 12 caratteri)</label>
        <input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" />
        <label htmlFor="password2">Ripeti la password</label>
        <input id="password2" name="password2" type="password" required minLength={12} autoComplete="new-password" />
      </fieldset>
      {state.error ? <p className="error" role="alert">{state.error}</p> : null}
      <button className="primary" type="submit" disabled={busy}>{busy ? "Registrazione…" : "Completa la registrazione"}</button>
    </form>
  );
}
