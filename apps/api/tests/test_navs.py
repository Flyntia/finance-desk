from app.navs import parse_report

NAV_PAGE = """LUX IM – Fondo Esempio
25
Dati principali
31/12/25 31/12/24 31/12/23
Valore netto d'inventario EUR 1,156,170.02 96,362.03 118,108.77
A - EUR - Capitalizzazione
Numero di azioni 5,154.000 0,00 87,324.000
Valore patrimoniale netto per azione EUR 148.93 0,00 123.68
Dl - EUR - Distribuzione
Numero di azioni 10.000 10.000 10.000
Valore patrimoniale netto per azione EUR 1,017.53 1,002.13 96.63
"""
FEE_PAGE = """LUX IM
1046
Altre note ai prospetti finanziari
Comparti Classe di azioni ISIN Commissioni di gestione (Tasso effettivo)
LUX IM – Fondo Esempio A - EUR - Capitalizzazione LU0000000001 0.90
Dl - EUR - Distribuzione LU0000000002 1.55
"""


def test_reads_navs_and_isins():
    r = parse_report(["copertina", NAV_PAGE, FEE_PAGE])
    a, dl = r["classes"]
    assert r["funds"] == 1
    assert a["isin"] == "LU0000000001" and a["accumulating"] is True
    # 0,00 = no shares on that date: left out, never read as a value
    assert a["navs"] == [{"date": "2023-12-31", "nav": 123.68}, {"date": "2025-12-31", "nav": 148.93}]
    assert dl["accumulating"] is False and dl["navs"][-1] == {"date": "2025-12-31", "nav": 1017.53}


def test_ignores_other_pages():
    assert parse_report(["Dati principali di altro documento", "testo"])["classes"] == []
