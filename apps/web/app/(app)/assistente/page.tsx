import type { AnswerPart } from "@finance-desk/assistant";
import { getAiSettings, parseUuid, recentAiActivity, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { serverConfigured } from "@/lib/assistant";
import { aiSettingsAction, askAction } from "./actions";

const MSG: Record<string, { ok: boolean; text: string }> = {
  invalid: { ok: false, text: "Scrivi una domanda tra 5 e 2000 caratteri." },
  forbidden: { ok: false, text: "Operazione non consentita al tuo ruolo." },
  blocked_disabled: { ok: false, text: "L'assistente non è attivo." },
  no_sources: { ok: false, text: "Nessun documento di prodotto dello studio corrisponde alla domanda: non è stato inviato nulla. Indica il nome del prodotto o il tema (costi, rischio, periodo di detenzione…)." },
  settings_saved: { ok: true, text: "Impostazioni salvate e registrate." },
  invalid_budget: { ok: false, text: "Budget non valido: tra 0 e 10.000 dollari al mese." },
};
const STATUS: Record<string, string> = { answered: "Risposta", refused: "Rifiutata dal servizio", blocked_budget: "Bloccata: budget", blocked_personal_data: "Bloccata: dati personali", error: "Errore del servizio" };

function Answer({ parts, fallback }: { parts: AnswerPart[]; fallback: string | null }) {
  if (!parts.length) return <p>{fallback}</p>;
  const cites = parts.flatMap((p) => p.citations);
  const key = (c: AnswerPart["citations"][number]) => `${c.documentId}:${c.page ?? "v"}`;
  const uniq = [...new Map(cites.map((c) => [key(c), c])).values()];
  const n = new Map(uniq.map((c, i) => [key(c), i + 1]));
  return (
    <>
      <p className="answer">{parts.map((p, i) => (
        <span key={i}>{p.text}{[...new Set(p.citations.map((c) => n.get(key(c))))].map((k) => <sup key={k}>[{k}]</sup>)}</span>))}</p>
      {uniq.length ? (
        <ol className="list small">{uniq.map((c) => (
          <li key={key(c)}><strong>{c.productName}</strong> — {c.filename}{c.documentDate ? ` del ${c.documentDate}` : ""}, {c.verified ? "dati verificati dall'analista" : `pag. ${c.page}`}{c.verified ? null : <span className="muted"> (testo estratto, non revisionato)</span>}
            <br /><span className="muted">«{c.quoted}»</span></li>))}</ol>
      ) : <p className="error">Nessuna citazione: non usare questa risposta come fonte.</p>}
    </>
  );
}

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ r?: string; a?: string }> }) {
  const id = await requireIdentity();
  const sp = await searchParams;
  const admin = id.role === "owner" || id.role === "admin";
  const { settings, mine, all } = await withDb((db) => withTenant(db, id, async (d) => ({
    settings: await getAiSettings(d), mine: await recentAiActivity(d, true, 20), all: admin ? await recentAiActivity(d, false, 50) : [],
  }), { readOnly: true }));
  const configured = serverConfigured();
  const active = configured && settings.enabled;
  const canAsk = id.role !== "viewer";
  const shown = parseUuid(sp.a ?? null);
  const current = shown ? mine.find((x) => x.id === shown) : undefined;
  const msg = sp.r ? MSG[sp.r] : undefined;
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">ASSISTENTE DOCUMENTALE · AI</p>
        <h1>Domande sui documenti di prodotto</h1>
        <p>Risponde solo con i documenti di prodotto caricati dallo studio, citando file, data e pagina. Non riceve dati dei clienti, non dà raccomandazioni e non valuta l&apos;adeguatezza. Ogni domanda è registrata con fonti, modello e costo.</p>
      </section>
      {msg ? <p className={msg.ok ? "okMsg" : "error"} role="status">{msg.text}</p> : null}
      <section className="card">
        <h2>Stato</h2>
        <ul className="list">
          <li>Servizio configurato sul server: <strong>{configured ? "sì (Anthropic, Claude Opus 5.5)" : "no"}</strong></li>
          <li>Attivato dallo studio: <strong>{settings.enabled ? "sì" : "no"}</strong></li>
          <li>Spesa del mese: <strong>{settings.spentThisMonthUsd.toFixed(2)} $</strong> su un budget di {settings.monthlyBudgetUsd.toFixed(2)} $</li>
        </ul>
        {!configured ? <p className="muted small">Per attivarlo serve una scelta del titolare: un account a pagamento presso il fornitore AI, poi <code>AI_PROVIDER=anthropic</code> e la chiave in <code>.env.local</code> sul server. Finance Desk non crea account e non inserisce chiavi.</p> : null}
        {admin ? (
          <form action={aiSettingsAction} className="form narrow">
            <label className="check"><input type="checkbox" name="enabled" defaultChecked={settings.enabled} /> Assistente attivo per lo studio</label>
            <label htmlFor="budget">Budget mensile (dollari)</label>
            <input id="budget" name="budget" inputMode="decimal" defaultValue={settings.monthlyBudgetUsd.toFixed(2)} required />
            <button className="ghost" type="submit">Salva impostazioni</button>
          </form>) : null}
      </section>
      {active && canAsk ? (
        <section className="card">
          <h2>Nuova domanda</h2>
          <form action={askAction} className="form">
            <label htmlFor="question">Domanda (non scrivere nomi o dati dei clienti: la domanda verrebbe bloccata)</label>
            <textarea id="question" name="question" rows={3} minLength={5} maxLength={2000} required placeholder="Es. Quali costi di uscita prevede la Polizza Demo Rivalutabile?" />
            <button className="primary" type="submit">Chiedi</button>
          </form>
        </section>) : (
        <section className="card"><p className="muted">{!canAsk ? "Il tuo ruolo può solo consultare." : "L'assistente non è attivo: le domande non sono disponibili."}</p></section>)}
      {current ? (
        <section className="card">
          <h2>{current.question}</h2>
          <p className="muted small">{STATUS[current.status] ?? current.status} · {current.model} · {current.costUsd.toFixed(4)} $</p>
          <Answer parts={current.citations as AnswerPart[]} fallback={current.answer} />
          <p className="muted small">Testo generato da un modello AI: verifica sempre sulle fonti citate prima di usarlo.</p>
        </section>) : null}
      {mine.length ? (
        <section className="card"><h2>Le mie ultime domande</h2>
          <ul className="list">{mine.map((x) => (
            <li key={x.id}><a href={`/assistente?a=${x.id}`}>{x.question}</a> <span className="muted small">· {STATUS[x.status] ?? x.status} · {x.createdAt.slice(0, 16)}</span></li>))}</ul>
        </section>) : null}
      {admin && all.length ? (
        <section className="card"><h2>Registro dello studio</h2>
          <table><thead><tr><th>Quando</th><th>Chi</th><th>Esito</th><th>Modello</th><th>Costo</th></tr></thead>
            <tbody>{all.map((x) => <tr key={x.id}><td>{x.createdAt.slice(0, 16)}</td><td>{x.who}</td><td>{STATUS[x.status] ?? x.status}</td><td>{x.model}</td><td>{x.costUsd.toFixed(4)} $</td></tr>)}</tbody></table>
        </section>) : null}
    </main>
  );
}
