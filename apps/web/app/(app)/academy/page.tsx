import Link from "next/link";
import { academyCards, parseUuid, withTenant, type AcademyCard } from "@finance-desk/db";
import { ACADEMY_KEYS, buildQuestion, formatFactValue } from "@finance-desk/engine";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { answerAction } from "./actions";

type Q = { esito?: string; f?: string; scelta?: string; modo?: string };

export default async function AcademyPage({ searchParams }: { searchParams: Promise<Q> }) {
  const id = await requireIdentity();
  const q = await searchParams;
  const cards = await withDb((db) => withTenant(db, id, (d) => academyCards(d, ACADEMY_KEYS), { readOnly: true }));
  const now = Date.now();
  const due = cards.filter((c) => c.box !== null && c.dueAt !== null && Date.parse(c.dueAt) <= now)
    .sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const fresh = cards.filter((c) => c.box === null);
  const mastered = cards.filter((c) => (c.box ?? 0) >= 4).length;
  const lastId = parseUuid(q.f);
  const queue = [...due, ...fresh].filter((c) => c.factId !== lastId);
  const next: AcademyCard | undefined = queue[0];
  const question = next ? buildQuestion(next, cards, `${id.userId}:${next.answers}`) : null;
  const last = lastId ? cards.find((c) => c.factId === lastId) : undefined;

  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">ACADEMY</p>
        <h1>Allenati sui prodotti dello studio</h1>
        <p>Domande generate solo dai dati verificati dei KID, con la fonte sempre indicata. Ripasso a intervalli: 1, 3, 7, 14, 30 giorni.</p>
      </section>
      <div className="kpis">
        <div className="kpi"><b>{due.length}</b><span>da ripassare oggi</span></div>
        <div className="kpi"><b>{fresh.length}</b><span>nuove</span></div>
        <div className="kpi"><b>{mastered}</b><span>consolidate</span></div>
      </div>
      <nav className="tabs" aria-label="Modalità">
        <Link href="/academy" aria-current={q.modo !== "flash" ? "page" : undefined}>Quiz</Link>
        <Link href="/academy?modo=flash" aria-current={q.modo === "flash" ? "page" : undefined}>Flashcard</Link>
      </nav>

      {cards.length === 0 ? (
        <p className="muted">Nessuna domanda disponibile: servono prodotti con dati verificati. Carica e verifica un KID dalla sezione <Link href="/prodotti">Prodotti</Link>.</p>
      ) : q.modo === "flash" ? (
        <ul className="factList">
          {cards.map((c) => (
            <li key={c.factId} className="fact">
              <details><summary><b>{c.productName}</b>: {buildQuestion(c, cards, "flash")?.flashcard.front ?? c.key}</summary>
                <p className="factValue">{formatFactValue(c.value, c.unit)}</p>
                <p className="snippet">Fonte: {c.documentName}, pag. {c.page}</p>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <>
          {last && (q.esito === "ok" || q.esito === "ko") ? (
            <div className={q.esito === "ok" ? "okMsg" : "error"} role="status">
              {q.esito === "ok" ? "Esatto." : <>Non era «{q.scelta}».</>} Risposta: <b>{formatFactValue(last.value, last.unit)}</b>
              {" "}· fonte: {last.documentName}, pag. {last.page} · <Link href={`/prodotti/${last.productId}`}>scheda prodotto</Link>
            </div>
          ) : q.esito === "gone" ? <p className="muted">Il dato di quella domanda non è più verificato o è stato sostituito da una nuova versione.</p> : null}
          {next && question ? (
            <form action={answerAction} className="card quiz">
              <input type="hidden" name="fact" value={next.factId} />
              <fieldset>
                <legend><b>{question.prompt}</b></legend>
                {question.options.map((o, i) => (
                  <label key={o} className="option"><input type="radio" name="choice" value={o} required defaultChecked={false} id={`o${i}`} /> {o}</label>
                ))}
              </fieldset>
              <button className="primary" type="submit">Rispondi</button>
            </form>
          ) : (
            <p className="okMsg">Per oggi hai finito. Le prossime domande torneranno secondo il calendario di ripasso.</p>
          )}
        </>
      )}
    </main>
  );
}
