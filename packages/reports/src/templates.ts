/**
 * Report templates. Each takes frozen data (never queries anything) and returns a ReportDoc.
 * Versioned: change TEMPLATE_VERSION when the wording or layout of any template changes.
 */
import type { AlternativeResult, AdvisoryInput } from "@finance-desk/engine";
import type { Block, ReportDoc } from "./render.ts";

export const TEMPLATE_VERSION = "report-tpl-1.1";

const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const pct = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`;
export const fmtFact = (v: number | string, unit: string) =>
  typeof v !== "number" ? (unit === "data" ? new Date(v + "T00:00:00Z").toLocaleDateString("it-IT", { timeZone: "UTC" }) : v)
  : unit === "%" ? pct(v) : unit === "1-7" ? `${v} su 7` : unit === "anni" ? `${v} ${v === 1 ? "anno" : "anni"}` : v.toLocaleString("it-IT");

const GOAL_LABEL: Record<string, string> = { pensione: "Integrazione pensionistica", casa: "Acquisto casa", studi: "Studi dei figli", riserva: "Riserva di liquidità", capitale: "Crescita del capitale", altro: "Altro" };

export const BASE_DISCLAIMERS = [
  "Documento non revisionato dalla funzione compliance: non va considerato conforme finché non è stato revisionato.",
  "I dati di prodotto provengono dai documenti ufficiali indicati nelle fonti, nella versione citata, e sono stati verificati da una persona dello studio. Prima di qualsiasi decisione leggere il KID e la documentazione d'offerta aggiornati.",
];
const PROJECTION_DISCLAIMERS = [
  "Le proiezioni usano rendimenti ipotetici costanti, indicati nel documento: non sono previsioni né garanzie. I rendimenti passati non sono indicativi di quelli futuri. Il capitale investito può diminuire.",
  "Documento illustrativo: non costituisce raccomandazione personalizzata né valutazione di adeguatezza, che richiedono le informazioni e la procedura previste dalla normativa e restano responsabilità del consulente.",
];

/* ------------------------------------------------------------------ proposal */

export interface ProposalSnapshot {
  version: 1;
  createdAt: string;
  orgName: string;
  advisorName: string;
  clientName: string;
  sessionTitle: string;
  input: AdvisoryInput;
  alternatives: AlternativeResult[];
  products: { name: string; issuer: string | null; facts: { label: string; value: number | string; unit: string; source: string }[] }[];
  formula: string;
  assumptions: string[];
  limits: string[];
  assumptionSet: { id: string; version: string };
  hasUnverifiedAssumptions: boolean;
  notes: string | null;
  /** Products discussed but left out of the projection, with the reason (e.g. costs not verified). */
  excluded: string[];
}

export function proposalDoc(s: ProposalSnapshot, audience: "client" | "internal", reference: string, createdAt: string): ReportDoc {
  const i = s.input;
  const blocks: Block[] = [
    { kind: "heading", text: "Obiettivo e dati considerati" },
    { kind: "kv", rows: [
      ["Obiettivo", GOAL_LABEL[i.goal] + (i.goalNote ? ` - ${i.goalNote}` : "")],
      ["Orizzonte", `${i.horizonYears} anni`],
      ["Importo", i.mode === "lump" ? `${eur(i.amount)} in un'unica soluzione` : `${eur(i.amount)} al mese`],
      ["Ripartizione ipotizzata", `azionario ${pct(i.mix.equity * 100)}, obbligazionario ${pct(i.mix.bonds * 100)}, gestione separata ${pct(i.mix.guaranteed * 100)}`],
      ["Contenitore", i.wrapper === "pension" ? "previdenza complementare" : "investimento tassato"],
    ] },
    { kind: "para", text: "Dati indicati dal cliente e dal consulente durante l'incontro." },
    { kind: "heading", text: "Scenari ipotetici" },
    { kind: "table", head: ["Scenario", "Azionario", "Obbligazionario", "Gest. separata"],
      rows: i.scenarios.map((sc) => [sc.name, pct(sc.equity), pct(sc.bonds), pct(sc.guaranteed)]) },
    { kind: "para", text: "Rendimenti annui ipotizzati per ciascuna classe, usati uguali per tutte le alternative." },
    { kind: "heading", text: "Effetto dei costi sulle alternative discusse" },
    { kind: "table", head: ["Alternativa", "Costi", ...i.scenarios.map((sc) => `${sc.name}: valore netto`)], widths: [3, 2, ...i.scenarios.map(() => 2)],
      rows: s.alternatives.map((a) => [a.label, `correnti ${pct(a.ongoingPercent)}/anno, ingresso ${pct(a.entryPercent)}`, ...a.scenarios.map((r) => eur(r.netValue))]) },
    { kind: "table", head: ["Alternativa", "Scenario", "Versato", "Costi stimati", "Imposte stimate", "Valore netto"], widths: [3, 2, 2, 2, 2, 2],
      rows: s.alternatives.flatMap((a) => a.scenarios.map((r) => [a.label, r.name, eur(r.totalPaid), eur(r.costs), eur(r.tax), eur(r.netValue)])) },
    { kind: "para", text: "Le alternative sono presentate nell'ordine scelto dal consulente, senza classifica. Le differenze dipendono solo dai costi documentati." },
  ];
  if (s.excluded.length) blocks.push({ kind: "note", text: `Non inclusi nel calcolo: ${s.excluded.join("; ")}.` });
  if (s.products.length) {
    blocks.push({ kind: "heading", text: "Caratteristiche documentate dei prodotti" });
    for (const p of s.products) {
      blocks.push({ kind: "table", head: [`${p.name}${p.issuer ? ` (${p.issuer})` : ""}`, "Valore", "Fonte"], widths: [3, 2, 3],
        rows: p.facts.map((f) => [f.label, fmtFact(f.value, f.unit), f.source]) });
    }
  }
  if (audience === "internal" && s.notes) blocks.push({ kind: "heading", text: "Note interne del consulente" }, { kind: "para", text: s.notes });
  if (s.hasUnverifiedAssumptions) blocks.push({ kind: "note", text: "Attenzione: alcuni parametri fiscali usati nel calcolo sono contrassegnati DA VERIFICARE nel registro delle ipotesi." });
  return {
    title: s.sessionTitle, subtitle: `Documento illustrativo per ${s.clientName}`, audience, orgName: s.orgName, preparedBy: s.advisorName,
    createdAt, templateVersion: TEMPLATE_VERSION, reference, blocks,
    sources: [...new Set([...s.alternatives.map((a) => `${a.label}: ${a.source}`), ...s.products.flatMap((p) => p.facts.map((f) => `${p.name} - ${f.label}: ${f.source}`))])],
    assumptions: [`Formula: ${s.formula}`, ...s.assumptions, ...s.limits, `Registro ipotesi: ${s.assumptionSet.id} versione ${s.assumptionSet.version}`, `Consulenza congelata il ${new Date(s.createdAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}`],
    disclaimers: [...PROJECTION_DISCLAIMERS, ...BASE_DISCLAIMERS],
  };
}

/* ------------------------------------------------------------------ comparison and product sheet */

export interface ComparisonData {
  orgName: string;
  preparedBy: string;
  clientName: string | null;
  products: { name: string; issuer: string | null }[];
  rows: { label: string; cells: ({ value: number | string; unit: string; source: string } | null)[] }[];
}

export function comparisonDoc(c: ComparisonData, audience: "client" | "internal", reference: string, createdAt: string): ReportDoc {
  return {
    title: "Confronto prodotti", subtitle: c.clientName ? `Preparato per ${c.clientName}` : `${c.products.length} prodotti a confronto`,
    audience, orgName: c.orgName, preparedBy: c.preparedBy, createdAt, templateVersion: TEMPLATE_VERSION, reference,
    blocks: [
      { kind: "table", head: ["Dato", ...c.products.map((p) => p.name + (p.issuer ? ` (${p.issuer})` : ""))], widths: [2, ...c.products.map(() => 2)],
        rows: c.rows.map((r) => [r.label, ...r.cells.map((x) => (x ? fmtFact(x.value, x.unit) : "non verificato"))]) },
      { kind: "para", text: "Solo dati verificati dal documento in vigore di ciascun prodotto. \"Non verificato\" indica un dato non ancora controllato: non è stato stimato. L'ordine dei prodotti non è una classifica." },
    ],
    sources: [...new Set(c.rows.flatMap((r) => r.cells.map((x, i) => (x ? `${c.products[i]!.name} - ${r.label}: ${x.source}` : null)).filter((s): s is string => !!s)))],
    assumptions: [],
    disclaimers: ["Confronto di dati documentali: non è una raccomandazione né una valutazione di adeguatezza.", ...BASE_DISCLAIMERS],
  };
}

export interface ProductSheetData {
  orgName: string; preparedBy: string;
  product: { name: string; issuer: string | null; category: string };
  facts: { label: string; value: number | string; unit: string; source: string }[];
}

export function productSheetDoc(p: ProductSheetData, audience: "client" | "internal", reference: string, createdAt: string): ReportDoc {
  return {
    title: p.product.name, subtitle: `Scheda prodotto · ${p.product.issuer ?? "emittente non indicato"} · ${p.product.category}`,
    audience, orgName: p.orgName, preparedBy: p.preparedBy, createdAt, templateVersion: TEMPLATE_VERSION, reference,
    blocks: p.facts.length
      ? [{ kind: "table", head: ["Dato", "Valore", "Fonte"], widths: [3, 2, 3], rows: p.facts.map((f) => [f.label, fmtFact(f.value, f.unit), f.source]) }]
      : [{ kind: "note", text: "Nessun dato verificato per questo prodotto." }],
    sources: [...new Set(p.facts.map((f) => f.source))],
    assumptions: [],
    disclaimers: ["Scheda informativa di dati documentali: non è una raccomandazione.", ...BASE_DISCLAIMERS],
  };
}
