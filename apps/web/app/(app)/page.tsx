import Link from "next/link";
import { advisorInsights, birthdaysOn, listWatch, myAgenda, productCards, withTenant } from "@finance-desk/db";
import { BigSearch } from "@/components/BigSearch";
import { Insights } from "@/components/Insights";
import { lastSyncAt, marketSnapshot } from "@/lib/markets";
import { getMode } from "@/lib/mode";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { taskStatusAction } from "./clienti/actions";
import { TASK_LABEL, fmtDate } from "./clienti/messages";

/** Today's date in Italy (the server may run in another time zone). */
function todayRome(): { iso: string; end: Date; label: string } {
  const now = new Date();
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now);
  return { iso, end: new Date(`${iso}T23:59:59+01:00`), label: now.toLocaleDateString("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long" }) };
}

export default async function Home() {
  const id = await requireIdentity();
  const t = todayRome();
  const mode = await getMode();
  const ecbRate = (await marketSnapshot()).values.dfr?.last.value ?? null;
  const syncAt = await lastSyncAt();
  const { agenda, birthdays, cards, news, insights } = await withDb((db) => withTenant(db, id, async (d) => ({
    agenda: await myAgenda(d, t.end), birthdays: await birthdaysOn(d, t.iso), cards: await productCards(d),
    news: (await listWatch(d)).filter((w) => w.lastChangedAt).slice(0, 3), insights: await advisorInsights(d, { ecbRate, lastSyncAt: syncAt }),
  }), { readOnly: true }));
  const cats = [...cards.reduce((m, c) => m.set(c.category, (m.get(c.category) ?? 0) + 1), new Map<string, number>())];
  return (
    <main>
      <section className="hero compact art art-home">
        <p className="eyebrow">OGGI · {t.label.toUpperCase()}</p>
        <h1>Cosa ti serve?</h1>
        <p>{agenda.length ? `${agenda.length} attività da fare` : "Nessuna attività in scadenza"}{birthdays.length ? ` · ${birthdays.length} compleanni` : ""} · {cards.length} prodotti in catalogo.</p>
        <BigSearch />
      </section>
      <Insights items={insights} />
      <ul className="features" aria-label="Strumenti">
        {([["/prodotti", "prodotti", "Prodotti", "Schede in breve, KID ufficiali e confronti"],
          ["/listino", "listino", "Listino fondi", "Rendimenti anno per anno e medie"],
          ["/mercati", "mercati", "Mercati", "Tassi BCE, BTP, spread, cambi, borse"],
          ["/novita", "novita", "Novità", "Cosa è cambiato nei prodotti, spiegato semplice"]] as const).map(([href, img, t, d]) => (
          <li key={href}><Link href={href}>
            <img src={`/img/${img}.svg`} alt="" />
            <div><b>{t}</b><span>{d}</span></div></Link></li>))}
      </ul>
      <section aria-labelledby="cat-title">
        <div className="sectionHead"><h2 id="cat-title">Prodotti per area</h2><Link href="/prodotti">Tutti i prodotti →</Link></div>
        <ul className="cats">{cats.map(([c, n]) => <li key={c}><Link href={`/prodotti?categoria=${encodeURIComponent(c)}`}><b>{c}</b><span>{n}</span></Link></li>)}</ul>
      </section>
      {news.length ? (
        <section className="card" aria-labelledby="news-title"><h2 id="news-title">Novità dalle fonti</h2>
          <ul className="list">{news.map((n) => <li key={n.id}><span>{n.title}</span><Link href="/novita">Dettagli</Link></li>)}</ul></section>) : null}
      <div className={mode === "pro" ? "agenda" : "agenda simple"}>
        <section className="card" aria-labelledby="todo">
          <h2 id="todo">Da fare</h2>
          {agenda.length === 0 ? <p className="muted">Niente in scadenza.</p> : (
            <ul className="list">{agenda.map((a) => (
              <li key={a.id}>
                <span><b>{a.title}</b> · {TASK_LABEL[a.type] ?? a.type}{a.clientId ? <> · <Link href={`/clienti/${a.clientId}`}>{a.clientName}</Link></> : null}
                  <br /><small className={a.dueAt && a.dueAt < t.iso ? "error inline" : "muted"}>{a.dueAt ? `scadenza ${fmtDate(a.dueAt)}` : "senza scadenza"}</small></span>
                <form action={taskStatusAction}><input type="hidden" name="task" value={a.id} /><input type="hidden" name="back" value="home" />
                  <button className="ghost" name="status" value="completed" type="submit">Fatta</button></form>
              </li>))}
            </ul>)}
        </section>
        <section className="card" aria-labelledby="bday">
          <h2 id="bday">Compleanni di oggi</h2>
          {birthdays.length === 0 ? <p className="muted">Nessuno.</p> : (
            <ul className="list">{birthdays.map((b) => (
              <li key={b.clientId}><span><b>{b.displayName}</b>{b.age ? ` · ${b.age} anni` : ""}</span>
                <Link href={`/clienti/${b.clientId}#whatsapp`}>Prepara gli auguri</Link></li>))}
            </ul>)}
          <p className="fine">Gli auguri non partono da soli: prepari il messaggio e lo invii tu da WhatsApp, solo a chi ha dato il consenso.</p>
        </section>
      </div>
      <footer>Finance Desk · ambiente di sviluppo. Non inserire dati di clienti reali: la checklist di go-live non è ancora superata.</footer>
    </main>
  );
}
