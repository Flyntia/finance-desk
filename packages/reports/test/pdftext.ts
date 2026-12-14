import { inflateSync } from "node:zlib";
/** Minimal text extraction for our own PDFs: inflate content streams, decode the hex strings drawn with Tj. */
export function pdfText(bytes: Uint8Array): string[] {
  const buf = Buffer.from(bytes);
  const out: string[] = [];
  let i = 0;
  for (;;) {
    const s = buf.indexOf("stream\n", i);
    if (s < 0) break;
    const e = buf.indexOf("\nendstream", s);
    const raw = buf.subarray(s + 7, e);
    let txt: string;
    try { txt = inflateSync(raw).toString("latin1"); } catch { txt = raw.toString("latin1"); }
    for (const m of txt.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) out.push(Buffer.from(m[1]!, "hex").toString("latin1").replace(/\x80/g, "€").replace(/\x95/g, "•").replace(/\x96/g, "–")); // WinAnsi specials
    i = e + 10;
  }
  return out;
}
