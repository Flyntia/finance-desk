"use client";
import { useEffect, useRef, useState } from "react";
import { planAction, type PlanReply } from "./actions";

interface Turn { role: "user" | "assistant"; text: string; meta?: string; error?: boolean }
const KEY = "fd_plan_chat";
const EXAMPLES = [
  "Coppia 42 e 40 anni, due figli di 8 e 11 anni, reddito 70.000 € l'anno, 80.000 € fermi sul conto, mutuo residuo 120.000 €. Vogliono studi dei figli e pensione.",
  "Pensionato 68 anni, 400.000 € tra conto e BTP, vuole un'entrata di 1.000 € al mese e lasciare il resto ai figli.",
  "Libera professionista 35 anni, partita IVA ordinaria, 30.000 € di risparmi, può mettere 500 € al mese.",
];
const TOOL = { cerca_gamma: "catalogo", scheda_prodotto: "schede prodotto", simula_pac: "simulatore PAC", simula_versamento_unico: "simulatore versamento unico", durata_capitale: "simulatore decumulo", risparmio_previdenza: "calcolo previdenza" } as Record<string, string>;

export function PlanChat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { try { setTurns(JSON.parse(sessionStorage.getItem(KEY) ?? "[]")); } catch { /* empty */ } }, []);
  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(turns)); end.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);

  async function send(msg: string) {
    if (!msg.trim() || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: msg.trim() }];
    setTurns(next); setText(""); setBusy(true);
    let r: PlanReply;
    try { r = await planAction(next.filter((t) => !t.error).map(({ role, text }) => ({ role, text }))); }
    catch { r = { ok: false, text: "Connessione non riuscita. Riprova." }; }
    const meta = r.tools?.length ? `Ha usato: ${[...new Set(r.tools.map((t) => TOOL[t] ?? t))].join(", ")}` : undefined;
    setTurns([...next, { role: "assistant", text: r.text, meta, error: !r.ok }]);
    setBusy(false);
  }

  return (
    <div className="chat">
      {turns.length === 0 ? (
        <div className="card"><p><b>Descrivi il cliente senza nome</b>: età, famiglia, lavoro, reddito, patrimonio, obiettivi, quanto può mettere da parte. L&apos;assistente propone un&apos;ipotesi di piano con i prodotti della gamma e i calcoli dei simulatori. Poi puoi fare domande e correggere.</p>
          <p className="muted">Esempi (tocca per usarli):</p>
          <div className="examples">{EXAMPLES.map((e) => <button key={e} type="button" className="ghost" onClick={() => send(e)}>{e}</button>)}</div></div>
      ) : null}
      {turns.map((t, i) => (
        <div key={i} className={`bubble ${t.role}${t.error ? " err" : ""}`}>
          <div className="btext">{t.text}</div>
          {t.meta ? <small className="muted">{t.meta}</small> : null}
        </div>
      ))}
      {busy ? <div className="bubble assistant"><div className="btext muted">Sto ragionando e facendo i calcoli… (fino a un minuto)</div></div> : null}
      <div ref={end} />
      <form className="chatbox" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <label className="sr" htmlFor="msg">Messaggio</label>
        <textarea id="msg" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={6000}
          placeholder="Scrivi qui… es. «e se invece mettesse 300 € al mese?»" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(text); }} />
        <div className="row">
          <button className="primary" type="submit" disabled={busy || !text.trim()}>{busy ? "Attendi…" : "Invia"}</button>
          {turns.length ? <button className="ghost" type="button" onClick={() => setTurns([])} disabled={busy}>Nuovo cliente</button> : null}
        </div>
      </form>
    </div>
  );
}
