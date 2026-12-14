import io

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter

from app.kid import extract_facts, isin_is_valid
from app.main import app
from tests.pdfgen import DEMO_ISIN, demo_kid, make_pdf

TOKEN = "t" * 40
client = TestClient(app)


@pytest.fixture(autouse=True)
def token(monkeypatch):
    monkeypatch.setenv("WORKER_TOKEN", TOKEN)


def post(data: bytes, ctype: str = "application/pdf", token: str | None = TOKEN):
    headers = {"content-type": ctype}
    if token is not None:
        headers["x-worker-token"] = token
    return client.post("/extract", content=data, headers=headers)


def test_isin_check_digit():
    assert isin_is_valid(DEMO_ISIN)
    assert isin_is_valid("US0378331005")  # textbook example of the ISO 6166 algorithm
    assert not isin_is_valid("US0378331006")
    assert not isin_is_valid("XS000000000")


def test_extracts_kid_facts_with_pages():
    r = post(demo_kid("v1"))
    assert r.status_code == 200
    body = r.json()
    assert body["page_count"] == 3 and body["text_found"]
    facts = {f["key"]: f for f in body["facts"]}
    assert facts["isin"]["value"] == DEMO_ISIN and facts["isin"]["page"] == 1
    assert facts["product_name"]["value"] == "Fondo Demo Azionario Globale - Classe A"
    assert facts["manufacturer"]["value"] == "Emittente Fittizio Spa"
    assert facts["document_date"]["value"] == "2026-01-10"
    assert facts["sri"]["value"] == 4 and facts["sri"]["page"] == 2
    assert facts["recommended_holding_years"]["value"] == 5
    assert facts["entry_costs_pct"]["value"] == 3.0 and facts["entry_costs_pct"]["page"] == 3
    assert facts["exit_costs_pct"]["value"] == 0.0
    assert facts["ongoing_costs_pct"]["value"] == 1.85
    assert facts["transaction_costs_pct"]["value"] == 0.12
    assert "performance_fees_pct" not in facts  # absent in the document: no invented value
    assert "1,85%" in facts["ongoing_costs_pct"]["snippet"]
    assert all(f["method"] == "kid-regex-v1" for f in body["facts"])


def test_second_version_differs():
    facts = {f["key"]: f["value"] for f in post(demo_kid("v2")).json()["facts"]}
    assert facts["sri"] == 5 and facts["entry_costs_pct"] == 2.5 and facts["document_date"] == "2027-03-15"


def test_no_fact_from_invalid_values():
    pages = ["Codice ISIN: XS0000000008\nData di produzione: 31/02/2026\nclasse 9 su 7"]
    assert extract_facts(pages) == []


def test_rejects_wrong_type_and_fake_pdf():
    assert post(b"hello", ctype="text/plain").status_code == 415
    assert post(b"MZ\x90\x00 not a pdf").status_code == 415
    assert post(b"%PDF-1.4\n garbage").status_code == 422


def test_rejects_encrypted_pdf():
    w = PdfWriter()
    w.append(PdfReader(io.BytesIO(demo_kid())))
    w.encrypt("secret")
    buf = io.BytesIO()
    w.write(buf)
    assert post(buf.getvalue()).status_code == 422


def test_rejects_too_large():
    assert post(b"%PDF-" + b"0" * (10 * 1024 * 1024)).status_code == 413


def test_token_required(monkeypatch):
    assert post(demo_kid(), token=None).status_code == 401
    assert post(demo_kid(), token="x" * 40).status_code == 401
    monkeypatch.setenv("WORKER_TOKEN", "short")
    assert post(demo_kid()).status_code == 503


def test_scanned_pdf_reports_no_text():
    body = post(make_pdf([[]])).json()
    assert body["text_found"] is False and body["facts"] == []
