export const MESSAGES: Record<string, { ok: boolean; text: string }> = {
  created: { ok: true, text: "Cliente creato." },
  portfolio_deleted: { ok: true, text: "Portafoglio eliminato (registrato)." },
  saved: { ok: true, text: "Modifiche salvate." },
  consent: { ok: true, text: "Consenso registrato." },
  optout: { ok: true, text: "Revoca registrata: da ora non si possono preparare messaggi WhatsApp per questo cliente." },
  task: { ok: true, text: "Attività aggiunta." },
  task_done: { ok: true, text: "Attività aggiornata." },
  interaction: { ok: true, text: "Contatto registrato." },
  sent: { ok: true, text: "Esito registrato: messaggio inviato." },
  cancelled: { ok: true, text: "Esito registrato: messaggio non inviato." },
  invalid: { ok: false, text: "Dati non validi." },
  forbidden: { ok: false, text: "Operazione non consentita: il cliente non è affidato a te o il tuo ruolo non lo permette." },
  duplicate: { ok: false, text: "Esiste già un cliente con lo stesso telefono o codice." },
  no_consent: { ok: false, text: "Manca il consenso WhatsApp del cliente (o è stato revocato): registra prima il consenso, con data e fonte." },
  no_phone: { ok: false, text: "Il cliente non ha un numero di telefono." },
  no_template: { ok: false, text: "Scegli un modello approvato." },
};
export const CHANNEL_LABEL: Record<string, string> = { in_person: "Di persona", phone: "Telefono", whatsapp: "WhatsApp", email: "Email", video: "Videochiamata", other: "Altro" };
export const TASK_LABEL: Record<string, string> = { call: "Chiamata", meeting: "Appuntamento", review: "Revisione", document: "Documento", other: "Altro" };
export const STATUS_LABEL: Record<string, string> = { open: "Da fare", in_progress: "In corso", completed: "Fatta", dismissed: "Annullata" };
export const MSG_STATUS: Record<string, string> = { drafted: "Bozza", opened_in_app: "Aperto in WhatsApp, esito da registrare", sent: "Inviato", delivered: "Consegnato", failed: "Non riuscito", cancelled: "Non inviato" };
export const PURPOSE_LABEL: Record<string, string> = { birthday: "Compleanno", service: "Servizio", appointment: "Appuntamento", follow_up: "Ricontatto", marketing: "Promozionale", other: "Altro" };
export const fmtDate = (s: string | null) => s ? new Date(s).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" }) : "—";
export const fmtDateTime = (s: string | null) => s ? new Date(s).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" }) : "—";
/** Error codes from the database → fixed messages (never raw errors in the URL). */
export function codeFor(e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  if (e instanceof RangeError) return "invalid";
  if (/consent/.test(m)) return "no_consent";
  if (/no phone/.test(m)) return "no_phone";
  if (/duplicate|unique/.test(m)) return "duplicate";
  return "forbidden";
}
