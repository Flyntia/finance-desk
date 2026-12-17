/**
 * Deterministic PDF renderer (pdf-lib, standard fonts, no network). The same document gives the same bytes,
 * so the SHA-256 stored with each report proves which file was handed over.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "kv"; rows: [string, string][] }
  | { kind: "table"; head: string[]; rows: string[][]; widths?: number[] }
  | { kind: "list"; items: string[] }
  | { kind: "note"; text: string };

export interface ReportDoc {
  title: string;
  subtitle?: string;
  audience: "client" | "internal";
  orgName: string;
  preparedBy: string;
  createdAt: string; // ISO
  templateVersion: string;
  reference: string;
  blocks: Block[];
  sources: string[];
  assumptions: string[];
  disclaimers: string[];
  /** Firm logo, PNG or JPEG, drawn at the top of the first page. */
  logo?: { bytes: Uint8Array; mime: "image/png" | "image/jpeg" } | null;
  /** The signed-in advisor who prepares the document: shown at the top of the first page and in every footer. */
  advisor?: AdvisorCard | null;
}
export interface AdvisorCard { name: string; title?: string | null; phone?: string | null; email?: string | null; office?: string | null; website?: string | null }

const A4: [number, number] = [595.28, 841.89];
const M = 50;
const INK = rgb(0, 0, 0), MUTED = rgb(0.4, 0.4, 0.4), LINE = rgb(0.85, 0.85, 0.85), BAND = rgb(0.965, 0.965, 0.965), WARN = rgb(0.6, 0.25, 0.05), RED = rgb(0.76, 0.106, 0.09);

/** Helvetica only encodes WinAnsi: map common symbols, drop the rest visibly. */
function makeSafe(font: PDFFont) {
  const cache = new Map<string, string>();
  const MAP: Record<string, string> = { "≥": ">=", "≤": "<=", "→": "->", "←": "<-", "Σ": "somma", "×": "x", "−": "-", " ": " ", " ": " ", "\t": " " };
  return (s: string) => [...s].map((ch) => {
    if (MAP[ch] !== undefined) return MAP[ch];
    let ok = cache.get(ch);
    if (ok === undefined) {
      try { font.encodeText(ch); ok = ch; } catch { ok = "?"; }
      cache.set(ch, ok);
    }
    return ok;
  }).join("");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(tryLine, size) <= width) { line = tryLine; continue; }
      if (line) out.push(line);
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) { // very long tokens (hashes, URLs)
        let n = w.length;
        while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > width) n--;
        out.push(w.slice(0, n)); w = w.slice(n);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

export async function renderPdf(doc: ReportDoc): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const when = new Date(doc.createdAt);
  pdf.setTitle(doc.title); pdf.setAuthor(doc.orgName); pdf.setCreator(`Finance Desk · ${doc.templateVersion}`);
  pdf.setProducer("Finance Desk"); pdf.setCreationDate(when); pdf.setModificationDate(when); pdf.setSubject(doc.reference);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const safe = makeSafe(reg);
  const W = A4[0] - 2 * M;
  let page!: PDFPage;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage(A4);
    y = A4[1] - M;
    page.drawText(safe(doc.orgName.toUpperCase()), { x: M, y, size: 8, font: bold, color: MUTED });
    const tag = doc.audience === "client" ? "DOCUMENTO PER IL CLIENTE" : "DOCUMENTO INTERNO - NON CONSEGNARE AL CLIENTE";
    page.drawText(tag, { x: A4[0] - M - bold.widthOfTextAtSize(tag, 8), y, size: 8, font: bold, color: doc.audience === "client" ? MUTED : WARN });
    y -= 10;
    page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.5, color: LINE });
    y -= 18;
  };
  const ensure = (h: number) => { if (y - h < M + 30) newPage(); };
  const text = (s: string, size: number, font: PDFFont, color = INK, indent = 0, gap = 3) => {
    for (const line of wrap(safe(s), font, size, W - indent)) {
      ensure(size + gap);
      page.drawText(line, { x: M + indent, y: y - size, size, font, color });
      y -= size + gap;
    }
  };

  newPage();
  const top = y;
  let leftH = 0;
  if (doc.logo) {
    const img = doc.logo.mime === "image/png" ? await pdf.embedPng(doc.logo.bytes) : await pdf.embedJpg(doc.logo.bytes);
    const k = Math.min(140 / img.width, 42 / img.height, 1);
    const w = img.width * k, h = img.height * k;
    page.drawImage(img, { x: M, y: top - h, width: w, height: h });
    leftH = h;
  }
  let rightH = 0;
  if (doc.advisor) {
    const a = doc.advisor;
    const lines: [string, PDFFont, number][] = [[a.name, bold, 10], ...[a.title, a.office, a.phone, a.email, a.website]
      .filter((x): x is string => !!x && !!x.trim()).map((x) => [x, reg, 8] as [string, PDFFont, number])];
    let yy = top;
    for (const [s, f, size] of lines) {
      const t = safe(s);
      page.drawText(t, { x: M + W - Math.min(f.widthOfTextAtSize(t, size), W / 2), y: yy - size, size, font: f, color: f === bold ? INK : MUTED, maxWidth: W / 2 });
      yy -= size + 3;
    }
    rightH = top - yy;
  }
  if (leftH || rightH) {
    y = top - Math.max(leftH, rightH) - 8;
    page.drawRectangle({ x: M, y: y - 2, width: W, height: 2, color: RED });
    y -= 16;
  }
  text(doc.title, 18, bold, INK, 0, 6);
  if (doc.subtitle) text(doc.subtitle, 11, reg, MUTED, 0, 4);
  y -= 4;
  text(`Preparato da ${doc.preparedBy} il ${when.toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })} · rif. ${doc.reference}`, 8.5, reg, MUTED);
  y -= 10;

  const heading = (s: string) => { y -= 8; ensure(40); text(s, 12.5, bold, INK, 0, 5); y -= 2; };
  const table = (head: string[], rows: string[][], widths?: number[]) => {
    const n = head.length;
    const ws = (widths && widths.length === n ? widths : Array(n).fill(1)) as number[];
    const tot = ws.reduce((a, b) => a + b, 0);
    const colW = ws.map((w) => (w / tot) * W);
    const size = 8.5, pad = 4;
    const drawRow = (cells: string[], isHead: boolean) => {
      const font = isHead ? bold : reg;
      const lines = cells.map((c, i) => wrap(safe(c ?? ""), font, size, colW[i]! - 2 * pad));
      const h = Math.max(...lines.map((l) => l.length)) * (size + 2.5) + 2 * pad;
      ensure(h);
      if (isHead) page.drawRectangle({ x: M, y: y - h, width: W, height: h, color: BAND });
      let x = M;
      lines.forEach((ls, i) => {
        ls.forEach((ln, j) => page.drawText(ln, { x: x + pad, y: y - pad - size - j * (size + 2.5) + 1, size, font, color: INK }));
        x += colW[i]!;
      });
      y -= h;
      page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.4, color: LINE });
    };
    drawRow(head, true);
    for (const r of rows) drawRow(r, false);
    y -= 6;
  };

  for (const b of doc.blocks) {
    if (b.kind === "heading") heading(b.text);
    else if (b.kind === "para") { text(b.text, 10, reg); y -= 4; }
    else if (b.kind === "kv") table(["", ""], b.rows.map(([k, v]) => [k, v]), [1, 2]);
    else if (b.kind === "table") table(b.head, b.rows, b.widths);
    else if (b.kind === "list") { for (const it of b.items) text(`•  ${it}`, 9.5, reg, INK, 6); y -= 4; }
    else if (b.kind === "note") { text(b.text, 9, reg, WARN); y -= 4; }
  }
  if (doc.sources.length) { heading("Fonti"); for (const s of doc.sources) text(`•  ${s}`, 8.5, reg, INK, 6); }
  if (doc.assumptions.length) { heading("Ipotesi, formula e limiti"); for (const s of doc.assumptions) text(`•  ${s}`, 8.5, reg, INK, 6); }
  heading("Avvertenze");
  for (const s of doc.disclaimers) text(s, 8.5, reg, MUTED, 0, 3);

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const by = doc.advisor ? `${[doc.advisor.name, doc.advisor.phone, doc.advisor.email].filter(Boolean).join(" · ")} · ` : "";
    const foot = safe(`${by}${doc.orgName} · Finance Desk ${doc.templateVersion} · rif. ${doc.reference} · Documento non revisionato dalla compliance · Pagina ${i + 1} di ${pages.length}`);
    p.drawText(foot, { x: M, y: M - 20, size: 7, font: reg, color: MUTED, maxWidth: W });
  });
  return pdf.save({ useObjectStreams: false });
}

/** Checks that a logo is a real PNG/JPEG that the PDF library can embed, within size limits. */
export async function validateLogo(bytes: Uint8Array): Promise<"image/png" | "image/jpeg" | null> {
  if (bytes.byteLength < 8 || bytes.byteLength > 300 * 1024) return null;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpg) return null;
  try {
    const pdf = await PDFDocument.create();
    const img = png ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    if (img.width < 16 || img.height < 16 || img.width > 4000 || img.height > 4000) return null;
  } catch {
    return null;
  }
  return png ? "image/png" : "image/jpeg";
}
