"""Deterministic extraction of key facts from a PRIIPs KID (Italian labels, EU Reg. 2017/653 layout).

Rules: no AI, no guessing. A fact is returned only when a pattern matches, with the page number and the
text it was read from; every fact is stored as "machine_extracted" and must be verified by a person.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, asdict
from datetime import date

METHOD = "kid-regex-v1"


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
_PATTERNS: list[tuple[str, str, str, re.Pattern[str]]] = [
    ("product_name", "text", "text", re.compile(r"(?:Nome del prodotto|Prodotto)\s*:\s*(.+)", re.I)),
    ("manufacturer", "text", "text", re.compile(r"(?:Ideatore(?: del PRIIP)?|Nome dell'ideatore)\s*:\s*(.+)", re.I)),
    ("sri", "int", "1-7", re.compile(r"(?:classe|indicatore[^\n]{0,60}?)\D{0,40}?\b([1-7])\s+su\s+7\b", re.I)),
    ("recommended_holding_years", "num", "anni", re.compile(r"Periodo di detenzione raccomandato\s*:?\s*(\d{1,2}(?:[.,]\d)?)\s*anni", re.I)),
    ("entry_costs_pct", "num", "%", re.compile(r"Costi di ingresso[^\n%]{0,160}?" + _PCT, re.I)),
    ("exit_costs_pct", "num", "%", re.compile(r"Costi di uscita[^\n%]{0,160}?" + _PCT, re.I)),
    ("ongoing_costs_pct", "num", "%", re.compile(r"Commissioni di gestione e altri costi amministrativi o di esercizio[^\n%]{0,200}?" + _PCT, re.I)),
    ("transaction_costs_pct", "num", "%", re.compile(r"Costi di transazione[^\n%]{0,200}?" + _PCT, re.I)),
    ("performance_fees_pct", "num", "%", re.compile(r"Commissioni di performance[^\n%]{0,200}?" + _PCT, re.I)),
    ("document_date", "date", "data", re.compile(r"(?:Data di (?:produzione|redazione|validit[aà])|aggiornato al)\s*:?\s*(\d{1,2})/(\d{1,2})/(\d{4})", re.I)),
]


def extract_facts(pages: list[str]) -> list[Fact]:
    facts: list[Fact] = []
    seen: set[str] = set()

    for page_no, text in enumerate(pages, start=1):
        for m in re.finditer(r"\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b", text):
            if "isin" not in seen and isin_is_valid(m.group(1)):
                facts.append(Fact("isin", m.group(1), "codice", page_no, _line(text, m.start(), m.end())))
                seen.add("isin")

        for key, kind, unit, rx in _PATTERNS:
            if key in seen:
                continue
            m = rx.search(text)
            if not m:
                continue
            value: float | int | str
            try:
                if kind == "int":
                    value = int(m.group(1))
                elif kind == "num":
                    value = _num(m.group(1))
                elif kind == "date":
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
    return facts
