/** What a product document is and what it is for, from its file name (deterministic, no AI). */
export interface DocKind { kind: string; purpose: string; official: boolean; order: number }

const RULES: [RegExp, DocKind][] = [
  [/note[_ ]?personali|appunti|note pratiche/i, { kind: "Appunti personali", purpose: "Tue note di studio sul prodotto: utili per prepararti, non vanno consegnate né citate al cliente.", official: false, order: 9 }],
  [/\bkid\b/i, { kind: "KID – Documento contenente le informazioni chiave", purpose: "Il documento obbligatorio da consegnare al cliente prima della sottoscrizione: indicatore di rischio (1-7), costi totali e scenari di rendimento.", official: true, order: 1 }],
  [/(^|[^a-z])dip[_ ]/i, { kind: "DIP – Documento informativo precontrattuale", purpose: "Riassume in poche pagine coperture, esclusioni e costi della polizza: va consegnato al cliente prima della firma.", official: true, order: 2 }],
  [/condizioni[_ ]?(di[_ ]?)?assicurazione|condizioni_\d/i, { kind: "Condizioni di assicurazione", purpose: "Il contratto completo della polizza: diritti, obblighi, esclusioni, riscatto. È il riferimento vincolante in caso di dubbio.", official: true, order: 3 }],
  [/scheda[_ ]?i[_ ]?costi|scheda costi/i, { kind: "Scheda dei costi", purpose: "Tutti i costi del piano pensionistico e l'indicatore sintetico dei costi: serve per confrontarlo con altre forme previdenziali.", official: true, order: 2 }],
  [/(^|[^a-z])ds[_ +]|documento di sintesi/i, { kind: "Documento di sintesi", purpose: "Riassume tutte le condizioni economiche del conto (canone, carte, bonifici, tassi): va consegnato al cliente all'apertura e ogni anno.", official: true, order: 2 }],
  [/(^|[^a-z])fi[_ +]|foglio informativo|folgio informativo/i, { kind: "Foglio informativo", purpose: "Descrive il servizio, i rischi e tutte le condizioni economiche massime: documento di trasparenza obbligatorio.", official: true, order: 2 }],
  [/informativo sulle spese|\bfid\b/i, { kind: "Documento informativo sulle spese", purpose: "Elenca, con la terminologia standard UE, le spese dei servizi collegati al conto: serve per confrontare conti di banche diverse.", official: true, order: 3 }],
  [/regolamento/i, { kind: "Regolamento", purpose: "Le regole del fondo o del prodotto (funzionamento, costi, diritti dell'aderente): è il riferimento in caso di dubbio.", official: true, order: 3 }],
  [/specifiche di prodotto|caratteristiche|termini/i, { kind: "Caratteristiche del prodotto", purpose: "Scheda tecnica con importi minimi, opzioni e regole operative: utile per compilare correttamente la proposta.", official: true, order: 4 }],
  [/manuale|operativ/i, { kind: "Manuale operativo", purpose: "Istruzioni pratiche per aprire, modificare o chiudere il prodotto in banca: passi e moduli da usare.", official: true, order: 5 }],
  [/performance|monthly|focus|report/i, { kind: "Rendiconto periodico", purpose: "Andamento recente delle linee o dei portafogli: utile per aggiornare il cliente, non è una promessa di rendimento futuro.", official: true, order: 6 }],
  [/acquistabili|listino|elenco/i, { kind: "Elenco strumenti disponibili", purpose: "Gli strumenti che si possono comprare con questo servizio: da controllare prima di proporre un titolo.", official: true, order: 5 }],
  [/informativa|nota informativa|dip/i, { kind: "Set informativo", purpose: "Condizioni contrattuali e informazioni precontrattuali della polizza: vanno consegnate al cliente con il KID.", official: true, order: 2 }],
  [/investment case|sintesi|presentazione|brochure/i, { kind: "Presentazione commerciale", purpose: "Spiega in modo semplice idea e vantaggi del prodotto: utile in colloquio, ma i dati vincolanti sono nel KID.", official: true, order: 7 }],
];
const DEFAULT: DocKind = { kind: "Documento di prodotto", purpose: "Materiale ufficiale sul prodotto: aprilo per leggere condizioni e caratteristiche.", official: true, order: 8 };

const KID = RULES[1]![1];
const SPECS: DocKind = { kind: "Specifiche di prodotto", purpose: "Presentazione tecnica per il consulente (caratteristiche, opzioni, costi, target market). Non è il KID: al cliente va consegnato il KID ufficiale.", official: true, order: 4 };

/**
 * What a document is. The first page, when known, wins over the file name: many files called "KID" are in fact
 * product presentations, and a real KID always declares itself on its first page.
 */
export function docKind(filename: string, firstPage?: string | null): DocKind {
  const n = filename.replace(/\.pdf$/i, "").replace(/\+/g, " ");
  const head = firstPage ? firstPage.split(/\s+/).join(" ").slice(0, 1500).toLowerCase() : "";
  const at = head.indexOf("documento contenente le informazioni chiave");
  if (at >= 0 && at < 300) return KID; // the title opens a KID; other documents (a DIP) only mention it further on
  if (head.includes("specifiche di prodotto")) return SPECS;
  for (const [re, k] of RULES) {
    if (k === KID && head) continue; // named "KID" but the text says otherwise
    if (re.test(n)) return k;
  }
  return DEFAULT;
}
