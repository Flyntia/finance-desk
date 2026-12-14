"""Minimal PDF writer for synthetic test documents (no dependencies). Synthetic data only.

Usage: python -m tests.pdfgen OUT.pdf v1|v2   (writes a demo KID for a fictitious product)
"""

from __future__ import annotations

import sys


def _esc(s: str) -> bytes:
    return s.encode("cp1252").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def make_pdf(pages: list[list[str]]) -> bytes:
    objs: list[bytes] = []
    n_pages = len(pages)
    font_id = 3 + 2 * n_pages
    kids = " ".join(f"{3 + 2 * i} 0 R" for i in range(n_pages))
    objs.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objs.append(f"<< /Type /Pages /Kids [{kids}] /Count {n_pages} >>".encode())
    for i, lines in enumerate(pages):
        content = b"BT /F1 10 Tf 50 800 Td 14 TL " + b" ".join(b"(" + _esc(l) + b") Tj T*" for l in lines) + b" ET"
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {4 + 2 * i} 0 R >>".encode())
        objs.append(b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream")
    objs.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, o in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{off:010d} 00000 n \n".encode() for off in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


# Fictitious ISIN with a valid check digit (XS prefix, invented body) — not a real security.
DEMO_ISIN = "XS0000000009"


def demo_kid(version: str = "v1") -> bytes:
    v2 = version == "v2"
    return make_pdf([
        [
            "Documento contenente le informazioni chiave (DEMO SINTETICO)",
            "Nome del prodotto: Fondo Demo Azionario Globale - Classe A",
            f"Codice ISIN: {DEMO_ISIN}",
            "Ideatore del PRIIP: Emittente Fittizio Spa",
            f"Data di produzione: {'15/03/2027' if v2 else '10/01/2026'}",
            "Cos'è questo prodotto? Fondo comune di investimento (esempio inventato).",
        ],
        [
            "Quali sono i rischi e qual è il potenziale rendimento?",
            f"Abbiamo classificato questo prodotto nella classe {'5' if v2 else '4'} su 7.",
            "Periodo di detenzione raccomandato: 5 anni",
        ],
        [
            "Quali sono i costi?",
            f"Costi di ingresso: {'2,50' if v2 else '3,00'}% dell'importo pagato al momento della sottoscrizione.",
            "Costi di uscita: 0,00% non addebitiamo costi di uscita.",
            "Commissioni di gestione e altri costi amministrativi o di esercizio: 1,85% del valore dell'investimento all'anno.",
            "Costi di transazione: 0,12% del valore dell'investimento all'anno.",
        ],
    ])


if __name__ == "__main__":
    with open(sys.argv[1], "wb") as f:
        f.write(demo_kid(sys.argv[2] if len(sys.argv) > 2 else "v1"))
