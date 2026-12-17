export const MESSAGES: Record<string, { ok: boolean; text: string }> = {
  created: { ok: true, text: "Prodotto creato. Ora carica il suo KID." },
  uploaded: { ok: true, text: "Documento caricato. I dati letti automaticamente vanno verificati uno per uno." },
  duplicate: { ok: true, text: "Questo file era già stato caricato: ecco il documento esistente." },
  reviewed: { ok: true, text: "Dato verificato." },
  rejected: { ok: true, text: "Dato segnato come non corretto." },
  invalid: { ok: false, text: "Dati non validi." },
  invalid_value: { ok: false, text: "Valore non valido per questo dato (es. SRI da 1 a 7, percentuali come 1,85, date come 15/03/2027)." },
  note_required: { ok: false, text: "Per segnare un dato come non corretto scrivi una nota." },
  forbidden: { ok: false, text: "Il catalogo prodotti e le fonti si aggiornano solo dal titolare, non dall'app." },
  no_file: { ok: false, text: "Scegli un file PDF." },
  too_large: { ok: false, text: "Il file supera 10 MB." },
  not_pdf: { ok: false, text: "Il file non è un PDF." },
  no_text: { ok: false, text: "Nel PDF non c'è testo leggibile (forse è una scansione): la lettura delle scansioni non è ancora disponibile." },
  worker_not_configured: { ok: false, text: "Il servizio di lettura documenti non è configurato (WORKER_TOKEN). Vedi README." },
  worker_unreachable: { ok: false, text: "Il servizio di lettura documenti non è avviato (npm run worker)." },
  worker_rejected: { ok: false, text: "Il servizio di lettura ha rifiutato il file (PDF danneggiato, cifrato o troppo lungo)." },
};
/** The product catalog (products, documents, facts, sources) is managed only by the owner through Claude
 * (command-line scripts): nobody edits it from the web app. */
export function isWriter(role: string): boolean { void role; return false; }
export const fmtValue = (v: unknown, unit: string) =>
  v === null || v === undefined ? "—"
  : typeof v === "number" ? `${v.toLocaleString("it-IT", { maximumFractionDigits: 3 })}${unit === "%" ? "%" : unit === "anni" ? " anni" : unit === "1-7" ? " su 7" : ""}`
  : unit === "data" && typeof v === "string" ? new Date(v + "T00:00:00Z").toLocaleDateString("it-IT", { timeZone: "UTC" })
  : typeof v === "string" && /^[\d.,]+ – [\d.,]+$/.test(v) && (unit === "%" || unit === "1-7" || unit === "anni")
    ? `${unit === "1-7" ? "da " + v.replace(" – ", " a ") + " su 7" : unit === "anni" ? "da " + v.replace(" – ", " a ") + " anni" : v + "%"} (secondo l'opzione scelta)`
  : String(v);
export const STATUS_LABEL: Record<string, string> = {
  machine_extracted: "Da verificare", unverified: "Da verificare", human_verified: "Verificato", disputed: "Non corretto", superseded: "Sostituito",
};
