"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.signInWithPassword({
      email: String(form.get("email") ?? "").trim(),
      password: String(form.get("password") ?? ""),
    });
    setBusy(false);
    if (error) {
      // Same message for unknown email and wrong password: do not reveal which accounts exist.
      setError("Email o password non corrette.");
      return;
    }
    const res = await fetch("/auth/session", { method: "POST" });
    if (!res.ok) {
      await createClient().auth.signOut();
      setError(res.status === 403 ? "Account non abilitato in Finance Desk." : "Accesso non riuscito. Riprova.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="form" noValidate>
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="username" required />
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required />
      {error ? <p className="error" role="alert">{error}</p> : null}
      <button className="primary" type="submit" disabled={busy}>{busy ? "Accesso…" : "Continua"}</button>
    </form>
  );
}
