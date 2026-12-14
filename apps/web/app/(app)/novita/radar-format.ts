export const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" }) : "mai";
export const STATUS = (s: string | null) =>
  !s ? "in attesa" : s === "ok" ? "ok" : s === "robots" ? "il sito non consente letture automatiche" : s.startsWith("http_") ? `non raggiungibile (${s.slice(5)})` : "errore di lettura";
