import type { SqlClient } from "./index.ts";

/** A rule-based prompt for the advisor: never a product recommendation, never sent to clients. */
export interface Insight {
  rule: "kid_changed" | "maturity" | "appointment" | "no_contact" | "overdue" | "cash" | "sync_stalled";
  title: string; detail: string; source: string; href: string; count: number;
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "Europe/Rome" });
const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const LATEST = `SELECT DISTINCT ON (p.client_id) p.id, p.client_id, p.as_of FROM portfolios p ORDER BY p.client_id, p.as_of DESC, p.created_at DESC`;

/**
 * Fixed rules over the advisor's own data (RLS: only clients the user can see). `ecbRate` is the ECB deposit rate in %,
 * when known, to put idle cash in context. `now` is injectable for tests.
 */
export async function advisorInsights(d: SqlClient, opts: { ecbRate?: number | null; now?: Date; lastSyncAt?: string | null } = {}): Promise<Insight[]> {
  const now = (opts.now ?? new Date()).toISOString();
  const out: Insight[] = [];

  // 0. Online: the daily automatic update has not run for 3 days (data may be stale).
  if (opts.lastSyncAt !== undefined && (!opts.lastSyncAt || Date.parse(now) - Date.parse(opts.lastSyncAt) > 3 * 86400_000)) out.push({
    rule: "sync_stalled", count: 1, href: "/novita",
    title: opts.lastSyncAt ? `Aggiornamento automatico fermo dal ${fmtDate(opts.lastSyncAt)}` : "Aggiornamento automatico non ancora eseguito",
    detail: "Novità, KID, listino e mercati potrebbero non essere aggiornati. Avvisa chi gestisce l'app (il titolare tramite Claude).",
    source: "Stato dell'aggiornamento giornaliero",
  });

  // 1. Official documents changed in the last 30 days for products held by the user's clients.
  const kid = (await d.query<{ title: string; changed: string; clients: number }>(
    `SELECT w.title, w.last_changed_at::text AS changed, count(DISTINCT l.client_id)::int AS clients
       FROM source_watch w JOIN products pr ON pr.id = ANY (w.product_ids) AND pr.isin IS NOT NULL
       JOIN portfolio_holdings h ON h.isin = pr.isin JOIN (${LATEST}) l ON l.id = h.portfolio_id
      WHERE w.last_changed_at >= $1::timestamptz - interval '30 days'
      GROUP BY w.title, w.last_changed_at ORDER BY w.last_changed_at DESC LIMIT 5`, [now])).rows;
  for (const k of kid) out.push({
    rule: "kid_changed", count: k.clients, href: "/novita",
    title: `${k.title}: documento aggiornato il ${fmtDate(k.changed)}`,
    detail: `${k.clients === 1 ? "1 tuo cliente ha" : `${k.clients} tuoi clienti hanno`} il prodotto in portafoglio. Leggi cosa è cambiato prima del prossimo incontro.`,
    source: "Novità dalle fonti ufficiali + portafogli caricati",
  });

  // 2. Holdings maturing in the next 60 days.
  const mat = (await d.query<{ n: number; clients: number; amount: string; first: string }>(
    `SELECT count(*)::int AS n, count(DISTINCT l.client_id)::int AS clients, coalesce(sum(h.market_value), 0)::text AS amount, min(h.maturity)::text AS first
       FROM portfolio_holdings h JOIN (${LATEST}) l ON l.id = h.portfolio_id
      WHERE h.maturity BETWEEN $1::date AND $1::date + 60`, [now.slice(0, 10)])).rows[0]!;
  if (mat.n) out.push({
    rule: "maturity", count: mat.n, href: "/clienti",
    title: `${mat.n} ${mat.n === 1 ? "titolo scade" : "titoli scadono"} entro 60 giorni (dal ${fmtDate(mat.first)})`,
    detail: `${mat.clients} ${mat.clients === 1 ? "cliente" : "clienti"}, ${eur(Number(mat.amount))} in tutto. Organizza per tempo il colloquio sul reinvestimento.`,
    source: "Portafogli caricati (data di scadenza dei titoli)",
  });

  // 3. The user's appointments in the next 7 days.
  const app = (await d.query<{ n: number; first: string | null }>(
    `SELECT count(*)::int AS n, min(starts_at)::text AS first FROM appointments
      WHERE owner_user_id = app_current_user_id() AND status = 'scheduled' AND starts_at BETWEEN $1::timestamptz AND $1::timestamptz + interval '7 days'`, [now])).rows[0]!;
  if (app.n) out.push({
    rule: "appointment", count: app.n, href: "/calendario",
    title: `${app.n} ${app.n === 1 ? "appuntamento" : "appuntamenti"} nei prossimi 7 giorni (il primo ${fmtDate(app.first!)})`,
    detail: "Prepara il dossier dal calendario: portafoglio, ultime note e documenti aggiornati in un PDF.",
    source: "Il tuo calendario",
  });

  // 4. Active clients with no recorded contact in the last 12 months.
  const nc = (await d.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM clients c
      WHERE c.status = 'active' AND NOT EXISTS (SELECT 1 FROM client_interactions i WHERE i.client_id = c.id AND i.occurred_at >= $1::timestamptz - interval '12 months')`, [now])).rows[0]!;
  if (nc.n) out.push({
    rule: "no_contact", count: nc.n, href: "/clienti",
    title: `${nc.n} ${nc.n === 1 ? "cliente senza contatti" : "clienti senza contatti"} registrati da oltre 12 mesi`,
    detail: "Valuta una telefonata di revisione periodica. Il contatto lo decidi e lo fai tu.",
    source: "Storico contatti nelle schede clienti",
  });

  // 5. Overdue tasks.
  const od = (await d.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM client_tasks WHERE status IN ('open','in_progress') AND due_at < $1::timestamptz
        AND (assigned_to = app_current_user_id() OR assigned_to IS NULL)`, [now])).rows[0]!;
  if (od.n) out.push({
    rule: "overdue", count: od.n, href: "/",
    title: `${od.n} ${od.n === 1 ? "attività scaduta" : "attività scadute"}`,
    detail: "Chiudile o sposta la scadenza, così l'agenda resta affidabile.",
    source: "Le tue attività",
  });

  // 6. Portfolios with a large share in cash or money market.
  const cash = (await d.query<{ n: number; amount: string }>(
    `SELECT count(*)::int AS n, coalesce(sum(c), 0)::text AS amount FROM (
       SELECT l.client_id, sum(h.market_value) FILTER (WHERE h.asset_class IN ('cash','money_market')) AS c, sum(h.market_value) AS t
         FROM portfolio_holdings h JOIN (${LATEST}) l ON l.id = h.portfolio_id GROUP BY l.client_id) s
      WHERE t > 0 AND c / t >= 0.3`)).rows[0]!;
  if (cash.n) out.push({
    rule: "cash", count: cash.n, href: "/clienti",
    title: `${cash.n} ${cash.n === 1 ? "portafoglio" : "portafogli"} con almeno il 30% in liquidità o monetario`,
    detail: `${eur(Number(cash.amount))} in tutto${opts.ecbRate != null ? `, mentre il tasso BCE sui depositi è ${opts.ecbRate.toLocaleString("it-IT")}%` : ""}. Verifica con il cliente se è una scelta voluta (riserva, spese previste) nella prossima consulenza.`,
    source: opts.ecbRate != null ? "Portafogli caricati + BCE (tasso sui depositi)" : "Portafogli caricati",
  });
  return out;
}
