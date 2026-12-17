export const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" }) : "mai";
export const STATUS = (s: string | null) =>
  !s ? "in attesa" : s === "ok" ? "ok" : s === "robots" ? "il sito non consente letture automatiche" : s.startsWith("http_") ? "non raggiungibile" : "non letta";

/** "17 dicembre 2026": no times or seconds on screen. */
export const fmtDay = (s: string | null) =>
  s ? new Date(s).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long", year: "numeric" }) : "mai";

type Op = { t: "=" | "-" | "+"; s: string };
type Hunk = { before: string; parts: Op[]; after: string };
const FIGURE = /^[\s\d.,:;%€$£+\-–()/]*(eur|usd|chf|gbp)?[\s\d.,:;%€$£+\-–()/]*$/i;
const ISIN = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/;
const DATE = /\b(lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|\d{1,2} (gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)( \d{4})?)\b/gi;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** A passage a person would read: real sentences, not menus, name lists, codes or the date of the day. */
function readable(s: string): boolean {
  if (!s || ISIN.test(s)) return false;
  const words = s.replace(DATE, " ").split(/\s+/).filter((w) => /[a-zà-ù]{2,}/i.test(w));
  if (words.length < 8) return false;
  const caps = words.filter((w) => /^[A-ZÀ-Ù]/.test(w)).length;
  return caps / words.length < 0.45;
}

/**
 * The changes told in plain words. Only new passages that read as text are shown ("Prima" / "Ora"); figures updated
 * every day and page furniture (menus, lists of funds or companies, codes, dates) are only counted.
 */
export function readableChanges(hunks: Hunk[], decode: (s: string) => string, max = 5) {
  const texts: { before: string | null; after: string }[] = [];
  let figures = 0, minor = 0;
  for (const h of hunks) {
    const changed = (t: "-" | "+") => clean(decode(h.parts.filter((p) => p.t === t).map((p) => p.s).join(" ")));
    const removed = changed("-"), added = changed("+");
    if (FIGURE.test(`${removed} ${added}`)) { figures++; continue; }
    if (readable(added)) texts.push({ before: readable(removed) ? removed : null, after: added });
    else if (readable(removed)) texts.push({ before: removed, after: "" });
    else minor++;
  }
  return { texts: texts.slice(0, max), more: Math.max(0, texts.length - max), figures, minor };
}
