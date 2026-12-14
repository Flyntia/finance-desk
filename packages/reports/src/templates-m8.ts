/** Report templates added in M8: portfolio. (Pension and appointment dossier follow in the same file.) */
import { ASSET_CLASS_LABEL, type AssetClass, type PortfolioAnalysis } from "@finance-desk/engine";
import type { ReportDoc } from "./render.ts";
import { BASE_DISCLAIMERS, TEMPLATE_VERSION } from "./templates.ts";

const eur = (v: number) => `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const pc = (v: number) => `${v.toLocaleString("it-IT")}%`;

export interface PortfolioReportData {
  orgName: string; preparedBy: string; clientName: string; name: string; asOf: string; filename: string | null;
  holdings: { name: string; isin: string | null; assetClass: AssetClass | null; marketValue: number; cost: string | null }[];
  analysis: PortfolioAnalysis; formula: string; assumptions: string[]; limits: string[];
}

export function portfolioDoc(p: PortfolioReportData, audience: "client" | "internal", reference: string, createdAt: string): ReportDoc {
  const a = p.analysis;
  return {
    title: `Analisi del portafoglio · ${p.clientName}`, subtitle: `${p.name} · dati al ${p.asOf}`,
    audience, orgName: p.orgName, preparedBy: p.preparedBy, createdAt, templateVersion: TEMPLATE_VERSION, reference,
    blocks: [
      { kind: "kv", rows: [["Controvalore", eur(a.total)], ["Posizioni", String(a.positions)], ["Peso delle prime 5", pc(a.top5Pct)],
        ["Posizioni equivalenti (concentrazione)", a.effectivePositions.toLocaleString("it-IT")],
        ["Costo corrente medio documentato", a.cost.weightedPct === null ? "non disponibile" : `${pc(a.cost.weightedPct)} su ${pc(a.cost.coveredPct)} del controvalore`]] },
      ...(a.alerts.length ? [{ kind: "heading" as const, text: "Da guardare" }, { kind: "list" as const, items: a.alerts }] : []),
      { kind: "heading", text: "Ripartizione per classe di attività" },
      { kind: "table", head: ["Classe", "Controvalore", "Peso"], widths: [3, 2, 1], rows: a.byAssetClass.map((s) => [s.label, eur(s.value), pc(s.pct)]) },
      { kind: "heading", text: "Ripartizione per valuta" },
      { kind: "table", head: ["Valuta", "Controvalore", "Peso"], widths: [3, 2, 1], rows: a.byCurrency.map((s) => [s.label, eur(s.value), pc(s.pct)]) },
      { kind: "heading", text: "Posizioni" },
      { kind: "table", head: ["Strumento", "ISIN", "Classe", "Controvalore", "Costo corrente"], widths: [4, 2.2, 1.8, 2, 1.6],
        rows: p.holdings.map((h) => [h.name, h.isin ?? "-", h.assetClass ? ASSET_CLASS_LABEL[h.assetClass] : "-", eur(h.marketValue), h.cost ?? "non verificato"]) },
      ...(a.maturities.length ? [{ kind: "heading" as const, text: "Scadenze nei prossimi 12 mesi" }, { kind: "list" as const, items: a.maturities.map((m) => `${m.date} · ${m.name} · ${eur(m.value)}`) }] : []),
      { kind: "heading", text: "Dati mancanti" },
      { kind: "list", items: a.missing },
    ],
    sources: [`File importato${p.filename ? ` «${p.filename}»` : ""}, controvalori al ${p.asOf}`, ...a.cost.sources],
    assumptions: [...p.assumptions, `Formula: ${p.formula}`, ...p.limits],
    disclaimers: ["Descrizione del portafoglio alla data indicata: non è una raccomandazione né una valutazione di adeguatezza. Finance Desk non esegue ordini e non modifica il portafoglio.", ...BASE_DISCLAIMERS],
  };
}

export interface PensionReportData {
  orgName: string; preparedBy: string; clientName: string;
  input: import("@finance-desk/engine").PensionInput;
  result: import("@finance-desk/engine").PensionResult;
  formula: string; assumptions: string[]; limits: string[]; notes: string | null;
}

export function pensionDoc(p: PensionReportData, audience: "client" | "internal", reference: string, createdAt: string): ReportDoc {
  const { input: x, result: r } = p;
  return {
    title: `Stima del divario previdenziale · ${p.clientName}`, subtitle: `Dai ${x.currentAge} ai ${x.retirementAge} anni · importi in euro di oggi`,
    audience, orgName: p.orgName, preparedBy: p.preparedBy, createdAt, templateVersion: TEMPLATE_VERSION, reference,
    blocks: [
      { kind: "kv", rows: [
        ["Reddito netto mensile attuale", eur(x.netMonthlyIncome)], ["Reddito desiderato in pensione", `${pc(x.targetReplacementPct)} = ${eur(r.targetMonthly)} al mese`],
        ["Pensione pubblica attesa", `${eur(x.publicPensionMonthly)} al mese`], ["Divario mensile", eur(r.gapMonthly)],
        ["Capitale necessario al pensionamento", `${eur(r.capitalNeeded)} (erogato in ${x.payoutYears} anni)`],
        ["Capitale integrativo attuale", eur(x.existingCapital)], ["Versamento mensile attuale", eur(x.monthlyContribution)]] },
      { kind: "heading", text: "Scenari ipotetici di accumulo" },
      { kind: "table", head: ["Scenario", "Rendimento netto", "Reale", "Capitale stimato", "Scopertura", "Versamento in più al mese"], widths: [2, 1.4, 1, 2, 2, 2],
        rows: r.scenarios.map((s) => [s.name, pc(s.returnPct), pc(s.realReturnPct), eur(s.projectedCapital), eur(s.shortfall), eur(s.extraMonthlySaving)]) },
      ...(audience === "internal" && p.notes ? [{ kind: "heading" as const, text: "Note interne" }, { kind: "para" as const, text: p.notes }] : []),
    ],
    sources: [`Pensione pubblica attesa: ${x.publicPensionSource}`, "Altri importi dichiarati dal cliente al consulente"],
    assumptions: [...p.assumptions, `Formula: ${p.formula}`, ...p.limits],
    disclaimers: ["Stima ipotetica a scopo di discussione: non è una previsione, né una raccomandazione, né una valutazione di adeguatezza.", BASE_DISCLAIMERS[0]!],
  };
}

export interface DossierData {
  orgName: string; preparedBy: string;
  appointment: { title: string; when: string; location: string | null; owner: string; notes: string | null };
  client: { name: string; phone: string | null; email: string | null; birthday: string | null; consent: string };
  sessions: { title: string; status: string; date: string | null }[];
  portfolios: { name: string; asOf: string; total: number; positions: number }[];
  tasks: { title: string; due: string | null; status: string }[];
  interactions: { date: string; channel: string; summary: string | null }[];
}

/** Internal preparation sheet for an appointment: a summary of what Finance Desk already holds. */
export function dossierDoc(x: DossierData, reference: string, createdAt: string): ReportDoc {
  return {
    title: `Dossier appuntamento · ${x.client.name}`, subtitle: `${x.appointment.title} · ${x.appointment.when}${x.appointment.location ? ` · ${x.appointment.location}` : ""}`,
    audience: "internal", orgName: x.orgName, preparedBy: x.preparedBy, createdAt, templateVersion: TEMPLATE_VERSION, reference,
    blocks: [
      { kind: "kv", rows: [["Consulente", x.appointment.owner], ["Telefono", x.client.phone ?? "-"], ["Email", x.client.email ?? "-"],
        ["Compleanno", x.client.birthday ?? "-"], ["Consenso WhatsApp", x.client.consent]] },
      ...(x.appointment.notes ? [{ kind: "heading" as const, text: "Note dell'appuntamento" }, { kind: "para" as const, text: x.appointment.notes }] : []),
      { kind: "heading", text: "Attività aperte" },
      x.tasks.length ? { kind: "table", head: ["Attività", "Scadenza", "Stato"], widths: [4, 2, 1.5], rows: x.tasks.map((t) => [t.title, t.due ?? "-", t.status]) } : { kind: "note", text: "Nessuna attività aperta." },
      { kind: "heading", text: "Consulenze" },
      x.sessions.length ? { kind: "table", head: ["Titolo", "Stato", "Data"], widths: [4, 1.5, 2], rows: x.sessions.map((s) => [s.title, s.status, s.date ?? "-"]) } : { kind: "note", text: "Nessuna consulenza." },
      { kind: "heading", text: "Portafogli importati" },
      x.portfolios.length ? { kind: "table", head: ["Portafoglio", "Dati al", "Controvalore", "Posizioni"], widths: [4, 1.6, 2, 1.2], rows: x.portfolios.map((p) => [p.name, p.asOf, eur(p.total), String(p.positions)]) } : { kind: "note", text: "Nessun portafoglio importato." },
      { kind: "heading", text: "Ultimi contatti" },
      x.interactions.length ? { kind: "table", head: ["Data", "Canale", "Sintesi"], widths: [1.6, 1.4, 5], rows: x.interactions.map((i) => [i.date, i.channel, i.summary ?? "-"]) } : { kind: "note", text: "Nessun contatto registrato." },
    ],
    sources: ["Dati registrati in Finance Desk alla data di creazione del documento"],
    assumptions: [],
    disclaimers: ["Documento interno di preparazione: contiene dati personali, non consegnarlo e non inoltrarlo.", "Non contiene raccomandazioni né valutazioni di adeguatezza."],
  };
}
