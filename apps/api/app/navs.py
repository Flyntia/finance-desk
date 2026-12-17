"""Year-end NAV per share of every share class, read from a LUX IM-style annual or semi-annual report.

The "Dati principali" pages list, for each sub-fund, the NAV per share at up to three closing dates; the
"Commissioni di gestione" note gives the ISIN of each class. Nothing is estimated: a value printed as 0,00 means the
class had no shares on that date and is left out.
"""
from __future__ import annotations

import re
from datetime import date

_DATES = re.compile(r"^((?:\d{2}/\d{2}/\d{2}\s*){1,4})$")
_CLASS = re.compile(r"^([A-Z][A-Za-z0-9]{0,4}) - ([A-Z]{3})( - Hedged)? - (Capitalizzazione|Distribuzione)\s*$")
_NAV = re.compile(r"^Valore patrimoniale netto per azione ([A-Z]{3}) (.+)$")
_ISIN_ROW = re.compile(r"([A-Z][A-Za-z0-9]{0,4} - [A-Z]{3}(?: - Hedged)? - (?:Capitalizzazione|Distribuzione)) (LU\d{10})\b")


def _day(s: str) -> str:
    d, m, y = s.split("/")
    return date(2000 + int(y), int(m), int(d)).isoformat()


def _num(tok: str) -> float | None:
    if re.fullmatch(r"0+[,.]0+", tok):
        return None
    if not re.fullmatch(r"[\d,]+\.\d+|\d+", tok):
        return None
    return float(tok.replace(",", ""))


def parse_report(pages: list[str]) -> dict:
    classes: dict[tuple[str, str], dict] = {}
    funds: list[str] = []
    for text in pages:
        lines = [ln.strip() for ln in text.splitlines()]
        if len(lines) < 4 or "Dati principali" not in lines[:4]:
            continue
        fund = lines[0]
        if not fund.startswith("LUX IM"):
            continue
        if fund not in funds:
            funds.append(fund)
        dates: list[str] = []
        current: tuple[str, str] | None = None
        for ln in lines:
            m = _DATES.match(ln)
            if m and not dates:
                dates = [_day(x) for x in m.group(1).split()]
                continue
            m = _CLASS.match(ln)
            if m:
                label = ln
                current = (fund, label)
                classes.setdefault(current, {
                    "fund": fund, "share_class": label, "currency": m.group(2), "hedged": bool(m.group(3)),
                    "accumulating": m.group(4) == "Capitalizzazione", "isin": None, "navs": {}})
                continue
            m = _NAV.match(ln)
            if m and current and dates:
                vals = [_num(t) for t in m.group(2).split()]
                for d, v in zip(dates, vals):
                    if v is not None:
                        classes[current]["navs"][d] = v
                current = None
    # ISINs: rows "<fund> <class> <ISIN> <fee>" or "<class> <ISIN> <fee>" under the last named fund.
    by_len = sorted(funds, key=len, reverse=True)
    for text in pages:
        if "ISIN" not in text:
            continue
        fund = None
        for ln in (x.strip() for x in text.splitlines()):
            named = next((f for f in by_len if ln.startswith(f + " ")), None)
            if named:
                fund = named
            m = _ISIN_ROW.search(ln)
            if m and fund and (fund, m.group(1)) in classes:
                classes[(fund, m.group(1))]["isin"] = classes[(fund, m.group(1))]["isin"] or m.group(2)
    out = [c | {"navs": [{"date": d, "nav": v} for d, v in sorted(c["navs"].items())]} for c in classes.values() if c["navs"]]
    return {"funds": len(funds), "classes": out}
