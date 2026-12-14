const LABEL: Record<string, string> = {
  categoria: "Categoria", cas: "Cassetto", tag: "In breve", serve: "A cosa serve", chi: "Per chi", come: "Come funziona",
  costi: "Costi", rischi: "Rischi", es: "Esempio", fatti: "Fatti chiave", dom: "Domande dei clienti (con risposta)", cards: "Domande di ripasso",
  n: "Nome", g: "Gruppo", st: "Stato", f: "Note", qs: "Domande", titolo: "Titolo", link: "Collegamento",
  cl: "Classi di quote", md: "Commissioni", di: "Diritti fissi iniziali (€)", dr: "Diritti per rata (€)", fr: "Frequenze ammesse",
  rm: "Rata minima", ini: "Versamento iniziale", du: "Durata", mp: "Rata minima mensile (€)", vr: "Variazioni rata", ant: "Commissioni anticipate (%)",
  sdd: "Addebito automatico", kb: "Fonte", nt: "Note", ix: "Indice", ob: "Obiettivo", ter: "Costo (TER)", r: "Rischio", min: "minimo", max: "massimo", eur: "importo (€)",
};
const SKIP = new Set(["id"]);
// JSONB does not keep key order: show the fields in the order a reader needs them.
const ORDER = ["tag", "serve", "chi", "come", "costi", "rischi", "es", "fatti", "dom", "cards", "n", "g", "st", "f", "qs", "titolo", "link"];
const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? 99 : i; };

function Value({ v }: { v: unknown }) {
  if (v == null || v === "") return <span className="muted">—</span>;
  if (typeof v !== "object") {
    const s = String(v);
    if (typeof v === "string" && /^[a-z][A-Za-z0-9]{1,13}$/.test(s)) return null; // internal source code of the old app
    return /^https?:\/\//.test(s) ? <a href={s} target="_blank" rel="noreferrer noopener">{s}</a> : <>{s}</>;
  }
  if (Array.isArray(v)) {
    if (v.every((x) => Array.isArray(x))) {
      const rows = (v as unknown[][]).map((row) => row.filter((c) => !(typeof c === "string" && /^[a-z][A-Za-z0-9]{1,13}$/.test(c))));
      return <div className="tableWrap"><table className="table"><tbody>{rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{j === 0 ? <b><Value v={c} /></b> : <Value v={c} />}</td>)}</tr>)}</tbody></table></div>;
    }
    return <ul className="list">{v.map((x, i) => <li key={i}><Value v={x} /></li>)}</ul>;
  }
  return <LegacyContent content={v as Record<string, unknown>} nested />;
}

/** Renders imported BG PRODOTTI content as it is: unverified, no source pages. */
export function LegacyContent({ content, nested = false, hide = [] }: { content: Record<string, unknown>; nested?: boolean; hide?: string[] }) {
  const entries = Object.entries(content).filter(([k]) => !SKIP.has(k) && !hide.includes(k)).sort(([a], [b]) => rank(a) - rank(b));
  return (
    <dl className={nested ? "legacy nested" : "legacy"}>
      {entries.map(([k, v]) => <div key={k} className={`f-${k}`}><dt>{LABEL[k] ?? k}</dt><dd>{isQaList(v) ? <QaList items={v} open={k === "dom"} /> : <Value v={v} />}</dd></div>)}
    </dl>
  );
}

interface Qa { q: string; a: string; spiegazione?: string; esempio?: string }
function isQaList(v: unknown): v is Qa[] {
  return Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && !Array.isArray(x) && "q" in x && "a" in x);
}
/** Client questions and study cards: question, then the answer (with explanation and example when present). */
function QaList({ items, open }: { items: Qa[]; open: boolean }) {
  return (
    <div className="qa">
      {items.map((x, i) => (
        <details key={i} open={open}>
          <summary>{x.q}</summary>
          {x.a ? <p className="answer">{x.a}</p> : <p className="muted">Risposta non ancora scritta.</p>}
          {x.spiegazione ? <p>{x.spiegazione}</p> : null}
          {x.esempio ? <p className="muted"><i>Esempio:</i> {x.esempio}</p> : null}
        </details>
      ))}
    </div>
  );
}
