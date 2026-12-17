"""Deterministic extraction of key facts from a PRIIPs KID (Italian labels, EU Reg. 2017/653 layout).

Rules: no AI, no guessing. A fact is returned only when a pattern matches, with the page number and the
text it was read from; every fact is stored as "machine_extracted" and must be verified by a person.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, asdict
from datetime import date

METHOD = "kid-regex-v2"


@dataclass(frozen=True)
class Fact:
    key: str
    value: float | int | str
    unit: str
    page: int
    snippet: str
    method: str = METHOD

    def as_dict(self) -> dict:
        return asdict(self)


def isin_is_valid(code: str) -> bool:
    """ISO 6166 check digit (Luhn on the letters converted to numbers)."""
    if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", code):
        return False
    digits = "".join(str(int(c, 36)) for c in code[:-1])
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch)
        if i % 2 == 0:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return (10 - total % 10) % 10 == int(code[-1])


def _num(s: str) -> float:
    return float(s.replace(".", "").replace(",", ".")) if "," in s else float(s)


def _line(text: str, start: int, end: int) -> str:
    a = text.rfind("\n", 0, start) + 1
    b = text.find("\n", end)
    return " ".join(text[a : b if b != -1 else len(text)].split())[:240]


_PCT = r"(\d{1,2}(?:[.,]\d{1,3})?)\s*%"
# Single-line fields, read line by line. "Prodotto:" alone is NOT a product name (commercial decks use it for codes).
_LINE_PATTERNS: list[tuple[str, str, str, re.Pattern[str]]] = [
    ("product_name", "text", "text", re.compile(r"Nome del prodotto\s*:\s*(.+)", re.I)),
    ("manufacturer", "text", "text", re.compile(r"(?:Ideatore(?: del PRIIP)?|Nome dell'ideatore|Compagnia|Societ[aà] di gestione)\s*:\s*(.+)", re.I)),
    ("document_date", "date", "data", re.compile(r"(?:Data (?:del documento|di (?:produzione|redazione|realizzazione|validit[aà]))|aggiornato al)\s*:?\s*(\d{1,2})/(\d{1,2})/(\d{4})", re.I)),
]
# Fields read on text with line breaks removed (labels and values are often split over several lines).
_FLAT_PATTERNS: list[tuple[str, str, str, re.Pattern[str]]] = [
    ("sri", "int", "1-7", re.compile(r"(?:livello|classe|indicatore[^.]{0,60}?)\D{0,40}?\b([1-7]) su 7\b", re.I)),
    ("recommended_holding_years", "num", "anni", re.compile(r"Periodo di detenzione raccomandato\s*:?\s*(\d{1,2}(?:[.,]\d)?)\s*anni", re.I)),
]
# Multi-option products state a range ("dal livello 1 al livello 5 su 7", "da 2 anni a 6 anni"): kept as a range,
# never reduced to one of its ends.
_FLAT_RANGES: list[tuple[str, str, re.Pattern[str]]] = [
    ("sri", "1-7", re.compile(r"dal livello ([1-7]) al livello ([1-7]) su 7", re.I)),
    ("recommended_holding_years", "anni", re.compile(r"Periodo di detenzione raccomandato\s*:?\s*da (\d{1,2}) anni a (\d{1,2}) anni", re.I)),
]
# Cost rows of the "Composizione dei costi" table, in their usual order. A row runs until the next label.
_COST_LABELS: list[tuple[str | None, str]] = [
    ("entry_costs_pct", r"Costi di ingresso"),
    ("exit_costs_pct", r"Costi di uscita"),
    ("ongoing_costs_pct", r"Commissioni di gestione e altri costi amministrativi o di esercizio"),
    ("transaction_costs_pct", r"Costi di transazione"),
    ("performance_fees_pct", r"Commissioni di performance"),
    (None, r"Costi correnti registrati ogni anno|Oneri accessori|Commissioni di overperformance|Carried interest|Per quanto tempo devo detenerlo"),
]
_VALUE = re.compile(r"(\d{1,2}(?:[.,]\d{1,3})?)\s*%(?:\s*[-–]\s*(\d{1,2}(?:[.,]\d{1,3})?)\s*%)?")
_NONE = re.compile(r"\bN/?A\b|Non addebitiamo|non si applica", re.I)


def is_kid(pages: list[str]) -> bool:
    """A PRIIPs KID opens with its title. Brochures and decks named "KID" do not, and a DIP only mentions the KID further on."""
    first = next((p for p in pages[:2] if p.strip()), "")
    head = " ".join(first.split()).lower()
    i = head.find("documento contenente le informazioni chiave")
    return 0 <= i < 300


class _Flat:
    """All pages joined without line breaks, remembering on which page each character was."""

    def __init__(self, pages: list[str]):
        parts, self.starts = [], []
        pos = 0
        for t in pages:
            flat = " ".join(t.split())
            self.starts.append(pos)
            parts.append(flat)
            pos += len(flat) + 1
        self.text = " ".join(parts)

    def page(self, offset: int) -> int:
        n = 1
        for i, s in enumerate(self.starts, start=1):
            if s <= offset:
                n = i
        return n

    def snippet(self, a: int, b: int) -> str:
        return self.text[max(0, a - 60) : b + 60].strip()[:240]


def _pct_value(m: re.Match[str]) -> float | str:
    lo = _num(m.group(1))
    if m.group(2) is None:
        return lo
    hi = _num(m.group(2))
    return lo if lo == hi else f"{m.group(1)} – {m.group(2)}"  # range: depends on the investment option chosen


_EARLY_EXIT = re.compile(r"si applicano (?:costi|commissioni|penali)[^.]{0,40}?solo (?:se|in caso)[^.]{0,80}?(?:(?:nei primi|entro i primi|entro) (\d{1,2}) ann|anticipat)", re.I)


def _costs(flat: _Flat) -> list[Fact]:
    text = flat.text
    sec = re.search(r"Composizione dei costi|Quali sono i costi\?", text, re.I)
    base = sec.start() if sec else 0
    found: list[tuple[int, int, str | None]] = []
    for key, label in _COST_LABELS:
        m = re.compile(label, re.I).search(text, base)
        if m:
            found.append((m.start(), m.end(), key))
    found.sort()
    out: list[Fact] = []
    for i, (a, b, key) in enumerate(found):
        if key is None:
            continue
        end = found[i + 1][0] if i + 1 < len(found) else min(len(text), b + 600)
        segment = text[b:end]
        values = list(_VALUE.finditer(segment))
        early = _EARLY_EXIT.search(segment) if key == "exit_costs_pct" else None
        if early and not values:
            # "N/A" in the table only means "none if held to the recommended period": never shown as 0%.
            years = early.group(1)
            out.append(Fact(key, f"nessuno al periodo consigliato; si pagano uscendo nei primi {years} anni" if years
                            else "nessuno al periodo consigliato; si pagano uscendo prima", "%", flat.page(a), flat.snippet(a, b + early.end())))
            continue
        if values:
            v = values[-1]  # the table's own column comes last; earlier figures are explanations
            out.append(Fact(key, _pct_value(v), "%", flat.page(b + v.start()), flat.snippet(a, b + v.end())))
        elif _NONE.search(segment):
            out.append(Fact(key, 0.0, "%", flat.page(a), flat.snippet(a, b + 80)))
    return out


def extract_facts(pages: list[str]) -> list[Fact]:
    if not is_kid(pages):
        return []  # not a KID: better no fact than a fact read from a brochure
    facts: list[Fact] = []
    seen: set[str] = set()

    for page_no, text in enumerate(pages, start=1):
        for m in re.finditer(r"\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b", text):
            if "isin" not in seen and isin_is_valid(m.group(1)):
                facts.append(Fact("isin", m.group(1), "codice", page_no, _line(text, m.start(), m.end())))
                seen.add("isin")
        for key, kind, unit, rx in _LINE_PATTERNS:
            if key in seen:
                continue
            m = rx.search(text)
            if not m:
                continue
            value: float | int | str
            try:
                if kind == "date":
                    d, mo, y = (int(x) for x in m.groups())
                    value = date(y, mo, d).isoformat()
                else:
                    value = " ".join(m.group(1).split())[:200]
                    if not value:
                        continue
            except ValueError:
                continue  # e.g. an impossible date: better no fact than a wrong one
            facts.append(Fact(key, value, unit, page_no, _line(text, m.start(), m.end())))
            seen.add(key)

    flat = _Flat(pages)
    for key, unit, rx in _FLAT_RANGES:
        m = rx.search(flat.text)
        if m:
            lo, hi = m.group(1), m.group(2)
            facts.append(Fact(key, int(lo) if lo == hi else f"{lo} – {hi}", unit, flat.page(m.start(1)), flat.snippet(m.start(), m.end())))
    done = {f.key for f in facts}
    for key, kind, unit, rx in _FLAT_PATTERNS:
        if key in done:
            continue
        m = rx.search(flat.text)
        if m:
            value = int(m.group(1)) if kind == "int" else _num(m.group(1))
            facts.append(Fact(key, value, unit, flat.page(m.start(1)), flat.snippet(m.start(), m.end())))
    facts.extend(_costs(flat))
    return facts
