// End-to-end check of the KID chain without the browser: real worker over HTTP → database with RLS.
// Run by scripts/e2e_kid.sh (which starts the worker with a throwaway token). Synthetic documents only.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  academyCards, recordAcademyAnswer, createSession, finalizeSession, getReport, productsForSession, recordReport, saveSessionDraft,
  createProduct, compareDocuments, getDocument, ingestProductDocument, migrate, productSheet, seedDemo, withTenant,
  type ExtractionResult, type SqlClient, type TenantIdentity,
} from "../packages/db/src/index.ts";
import { ACADEMY_KEYS, IT_TAX_2026, advisoryProjection, buildQuestion, nextReview, type AdvisoryInput } from "../packages/engine/src/index.ts";
import { TEMPLATE_VERSION, proposalDoc, renderPdf, type ProposalSnapshot } from "../packages/reports/src/index.ts";
import { createHash } from "node:crypto";

const [, , v1Path, v2Path] = process.argv;
const url = process.env.WORKER_URL!;
const token = process.env.WORKER_TOKEN!;
const analyst: TenantIdentity = { userId: "0b000000-0000-4000-8000-000000000005", organizationId: "0a000000-0000-4000-8000-000000000001", role: "analyst" };
const advisor: TenantIdentity = { userId: "0b000000-0000-4000-8000-000000000003", organizationId: "0a000000-0000-4000-8000-000000000001", role: "advisor" };

function check(cond: unknown, what: string) {
  if (!cond) { console.error("✖ " + what); process.exit(1); }
  console.log("✓ " + what);
}
async function extract(path: string): Promise<ExtractionResult> {
  const res = await fetch(`${url}/extract`, { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: readFileSync(path) });
  check(res.ok, `worker accepts ${path.split("/").pop()} (HTTP ${res.status})`);
  return (await res.json()) as ExtractionResult;
}

const db = new PGlite() as unknown as SqlClient;
await migrate(db);
await seedDemo(db);

const noToken = await fetch(`${url}/extract`, { method: "POST", headers: { "content-type": "application/pdf" }, body: readFileSync(v1Path!) });
check(noToken.status === 401, "worker refuses requests without token");

const x1 = await extract(v1Path!);
const x2 = await extract(v2Path!);
check(x1.facts.length >= 9, `v1: ${x1.facts.length} facts read`);

const product = await withTenant(db, analyst, (d) => createProduct(d, "Fondo Demo Azionario Globale", "Emittente Fittizio Spa", "fondi"));
const d1 = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "kid-v1.pdf", storageKey: "e2e/1", extraction: x1 }));
const d2 = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "kid-v2.pdf", storageKey: "e2e/2", extraction: x2 }));
check(d2.supersededId === d1.documentId, "v2 supersedes v1");

const doc = (await withTenant(db, advisor, (d) => getDocument(d, d2.documentId), { readOnly: true }))!;
const sri = doc.facts.find((f) => f.key === "sri")!;
check(sri.value === 5 && sri.page === 2 && sri.status === "machine_extracted", "SRI 5 read from page 2, waiting for review");

const before = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
check(before.verifiedFacts.length === 0, "product sheet shows nothing before human review");
await withTenant(db, analyst, (d) => d.query("SELECT app_review_fact($1, 'verify', NULL, 'controllato su PDF')", [sri.id]));
const after = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
check(after.verifiedFacts.length === 1 && after.verifiedFacts[0]!.key === "sri", "after review the sheet shows the verified SRI");

const diff = await withTenant(db, advisor, (d) => compareDocuments(d, d1.documentId, d2.documentId), { readOnly: true });
const changed = diff.filter((x) => x.change === "changed").map((x) => x.key).sort();
check(JSON.stringify(changed) === JSON.stringify(["document_date", "entry_costs_pct", "sri"]), `comparison finds the 3 changes (${changed.join(", ")})`);
// Academy on the freshly verified fact: question from verified data only, server-side check, review scheduled.
const cards = await withTenant(db, advisor, (d) => academyCards(d, ACADEMY_KEYS), { readOnly: true });
check(cards.length === 1 && cards[0]!.key === "sri", "Academy uses only the verified fact (1 card)");
const q = buildQuestion(cards[0]!, cards, "e2e")!;
check(q.answer === "5 su 7" && q.options.length === 4 && q.source === "kid-v2.pdf, pag. 2", "question built with 4 options and source");
const nr = nextReview(0, q.options[q.correctIndex] === q.answer, new Date());
await withTenant(db, advisor, (d) => recordAcademyAnswer(d, cards[0]!.factId, true, nr.box, nr.dueAt));
const after2 = (await withTenant(db, advisor, (d) => academyCards(d, ACADEMY_KEYS), { readOnly: true }))[0]!;
check(after2.box === 1 && after2.answers === 1, "correct answer schedules the next review in 1 day");
// M6: consultation on the verified KID → frozen snapshot → PDF → read back by the real worker.
await withTenant(db, analyst, async (d) => {
  for (const k of ["ongoing_costs_pct", "entry_costs_pct"]) await d.query("SELECT app_review_fact($1, 'verify', NULL, NULL)", [doc.facts.find((f) => f.key === k)!.id]);
});
const CLIENT = "0c000000-0000-4000-8000-000000000001";
const sid = await withTenant(db, advisor, (d) => createSession(d, CLIENT, "Piano di accumulo (demo e2e)"));
const input: AdvisoryInput = { goal: "capitale", horizonYears: 10, mode: "monthly", amount: 200, wrapper: "taxable",
  mix: { equity: 0.6, bonds: 0.4, guaranteed: 0 }, scenarios: [{ name: "Base", equity: 5, bonds: 2, guaranteed: 0 }] };
await withTenant(db, advisor, (d) => saveSessionDraft(d, sid, { inputs: { advisory: input, manual: null }, productIds: [product], notes: "nota interna e2e" }));
const [pc] = await withTenant(db, advisor, (d) => productsForSession(d, [product]), { readOnly: true });
check(pc!.ongoing?.value === 1.85 && pc!.entry?.value === 2.5 && /kid-v2\.pdf.*pag\. \d/.test(pc!.ongoing.source), "consultation uses verified costs of the current KID (1,85% / 2,5%) with source");
const proj = advisoryProjection(input, [{ label: pc!.name, productId: product, ongoingPercent: pc!.ongoing!.value, entryPercent: pc!.entry!.value, source: pc!.ongoing!.source }], IT_TAX_2026);
const snap: ProposalSnapshot = { version: 1, createdAt: new Date().toISOString(), orgName: "Studio Demo", advisorName: "Consulente demo", clientName: "Cliente Demo Rossi",
  sessionTitle: "Piano di accumulo (demo e2e)", input, alternatives: proj.value, products: [{ name: pc!.name, issuer: pc!.issuer, facts: pc!.facts }],
  formula: proj.formula, assumptions: proj.assumptions, limits: proj.limits, assumptionSet: { id: IT_TAX_2026.id, version: IT_TAX_2026.version },
  hasUnverifiedAssumptions: true, notes: "nota interna e2e", excluded: [] };
check(await withTenant(db, advisor, (d) => finalizeSession(d, sid, snap as unknown as Record<string, unknown>)), "consultation finalized and frozen");
const pdf = await renderPdf(proposalDoc(snap, "client", "E2E00001", new Date().toISOString()));
const sha = createHash("sha256").update(pdf).digest("hex");
const rid = await withTenant(db, advisor, (d) => recordReport(d, { clientId: CLIENT, sessionId: sid, kind: "proposal", audience: "client", templateVersion: TEMPLATE_VERSION,
  title: snap.sessionTitle, content: { snapshot: snap }, sha256: sha, storageKey: `e2e/${sha}.pdf`, byteSize: pdf.byteLength }));
check((await withTenant(db, advisor, (d) => getReport(d, rid), { readOnly: true }))?.sha256 === sha, "report recorded with its SHA-256");
const back = await fetch(`${url}/extract`, { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: pdf });
const text = ((await back.json()) as ExtractionResult).pages.map((p) => p.text).join("\n");
const net = proj.value[0]!.scenarios[0]!.netValue.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
check(back.ok && text.includes("kid-v2.pdf") && text.replace(/\s/g, " ").includes(net.replace(/\s/g, " ")), `PDF read back by the worker: source and net value (${net}) present`);
check(!text.includes("nota interna e2e") && /non revisionato dalla compliance/.test(text) && text.includes(TEMPLATE_VERSION), "client PDF: no internal notes, compliance notice and template version present");
console.log("KID end-to-end: OK");
