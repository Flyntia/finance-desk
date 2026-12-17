import io

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter

from app.kid import is_kid, extract_facts, isin_is_valid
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
    assert all(f["method"] == "kid-regex-v2" for f in body["facts"])
    assert body["is_kid"] is True


def test_second_version_differs():
    facts = {f["key"]: f["value"] for f in post(demo_kid("v2")).json()["facts"]}
    assert facts["sri"] == 5 and facts["entry_costs_pct"] == 2.5 and facts["document_date"] == "2027-03-15"


def test_no_fact_from_invalid_values():
    pages = ["Documento contenente le informazioni chiave\nCodice ISIN: XS0000000008\nData di produzione: 31/02/2026\nclasse 9 su 7"]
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


# Synthetic text with the layout of a multi-option insurance KID (labels and values split over lines, ranges).
MULTI_OPTION_KID = [
    "Pagina 1 di 3\nDocumento contenente le informazioni chiave\nProdotto\nNome del prodotto: Polizza Demo Multiopzione\n"
    "Compagnia: Compagnia Inventata S.p.A.\nData del documento: 03/06/2026\nIndicatore di rischio\n"
    "Abbiamo classificato questo prodotto al livello 3 su 7, che corrisponde alla classe di rischio medio-bassa.",
    "Quali sono i costi?\nIncidenza annuale dei costi (*) 3,92% - 4,15% 3,18% - 3,43% ogni anno\nComposizione dei costi\n"
    "Costi una tantum di ingresso o di uscita Incidenza annuale dei costi in caso di uscita dopo 5 anni\n"
    "Costi di ingresso Costi percentuali per l'acquisizione del contratto, inclusi nel premio. 0,21%\n"
    "Costi di uscita Non addebitiamo una commissione di uscita per questo prodotto. N/A\nCosti correnti registrati ogni anno\n"
    "Commissioni di gestione e altri \ncosti amministrativi o di \nesercizio\nCosto percentuale sul valore di ciascun fondo interno.\n2,26% - 2,29%\n"
    "Costi di transazione\ndal 0,85% al 1,33% del valore dell'investimento all'anno, stima.\n0,71% - 0,95%\n"
    "Oneri accessori sostenuti in determinate condizioni\nCommissioni di performance Per questo prodotto non si applicano le commissioni di performance. 0,00%\n"
    "Per quanto tempo devo detenerlo?\nPeriodo di detenzione raccomandato: 5 anni",
]


def test_multi_option_insurance_kid():
    facts = {f.key: f for f in extract_facts(MULTI_OPTION_KID)}
    assert facts["product_name"].value == "Polizza Demo Multiopzione"
    assert facts["manufacturer"].value == "Compagnia Inventata S.p.A."
    assert facts["document_date"].value == "2026-06-03"
    assert facts["sri"].value == 3 and facts["sri"].page == 1
    assert facts["recommended_holding_years"].value == 5
    assert facts["entry_costs_pct"].value == 0.21 and facts["entry_costs_pct"].page == 2
    assert facts["exit_costs_pct"].value == 0.0
    assert facts["ongoing_costs_pct"].value == "2,26 – 2,29"  # range across options, not a single invented number
    assert facts["transaction_costs_pct"].value == "0,71 – 0,95"  # the column value, not the explanation's 0,85%-1,33%
    assert facts["performance_fees_pct"].value == 0.0


def test_brochure_named_kid_gives_no_facts():
    deck = ["Specifiche di prodotto\nProdotto: DEMO1 - ed. 07/2026\nCodice ISIN: XS0000000009",
            "Costi di ingresso 1,00%\nclasse 3 su 7"]
    assert extract_facts(deck) == []
    body = post(make_pdf([deck[0].split("\n"), deck[1].split("\n")])).json()
    assert body["is_kid"] is False and body["facts"] == []


def test_ranges_for_multi_option_products():
    pages = ["Documento contenente le informazioni chiave\nNome del prodotto: Polizza Demo Percorsi\n"
             "Abbiamo classificato questo prodotto dal livello 1 al livello 5 su 7, che corrisponde alla classe di rischio da più bassa a medio-alta.",
             "Per quanto tempo devo detenerlo?\nPeriodo di detenzione raccomandato: da 2 anni a 6 anni\nPeriodo di detenzione minimo richiesto: 1 anno"]
    facts = {f.key: f.value for f in extract_facts(pages)}
    assert facts["sri"] == "1 – 5"  # not 5: the level depends on the option chosen
    assert facts["recommended_holding_years"] == "2 – 6"


def test_exit_costs_only_before_the_recommended_period_are_not_zero():
    pages = ["Documento contenente le informazioni chiave\nNome del prodotto: Polizza Demo Tradizionale",
             "Composizione dei costi\nCosti di ingresso Non addebitiamo una commissione di ingresso. 0,00%\n"
             "Costi di uscita Si applicano costi di uscita solo se voi disinvestite nei primi 3 anni (il costo è una percentuale "
             "del capitale assicurato). I costi di uscita sono indicati come 'N/A' nella colonna successiva. N/A\n"
             "Costi correnti registrati ogni anno Commissioni di gestione e altri costi amministrativi o di esercizio 1,04%"]
    facts = {f.key: f.value for f in extract_facts(pages)}
    assert facts["entry_costs_pct"] == 0.0
    assert facts["exit_costs_pct"] == "nessuno al periodo consigliato; si pagano uscendo nei primi 3 anni"
    assert facts["ongoing_costs_pct"] == 1.04


def test_a_dip_that_mentions_the_kid_is_not_a_kid():
    dip = ["Assicurazione rivalutabile a vita intera Documento informativo precontrattuale aggiuntivo per i prodotti "
           "d'investimento assicurativi (DIP aggiuntivo IBIP) Prodotto: Polizza Demo Data di realizzazione: 07/07/2026 "
           + "Testo introduttivo del documento. " * 8 +
           "Il presente documento contiene informazioni aggiuntive rispetto a quelle presenti nel documento contenente le "
           "informazioni chiave per i prodotti di investimento assicurativi (KID)."]
    assert not is_kid(dip)
    assert extract_facts(dip) == []
    assert is_kid(["Pagina 1 di 3\nDocumento contenente le informazioni chiave\nScopo\nIl presente documento"])
