from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "service": "finance-desk-worker"}


def test_api_docs_not_exposed() -> None:
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404  # M3: schema not exposed either


def test_no_calculation_endpoint() -> None:
    # Calculations moved to packages/engine (D-02); the old endpoint must be gone.
    assert client.post("/calculations/monthly-savings", json={}).status_code == 404
