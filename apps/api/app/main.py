"""Finance Desk document worker.

Financial calculations live in packages/engine (TypeScript, D-02). This worker reads product documents (D-04):
POST /extract receives a PDF and returns its text page by page and the KID facts it could read, each with the
page it comes from. POST /fund-report reads the NAV tables of an official fund report. It stores nothing and calls no external service.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from .kid import METHOD, extract_facts, is_kid
from .navs import parse_report

MAX_BYTES = 10 * 1024 * 1024
MAX_PAGES = 80
REPORT_MAX_BYTES = 80 * 1024 * 1024
REPORT_MAX_PAGES = 3000

app = FastAPI(title="Finance Desk document worker", version="0.7.0", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "finance-desk-worker"}


def _check_token(request: Request) -> None:
    expected = os.environ.get("WORKER_TOKEN", "")
    if len(expected) < 32:
        raise HTTPException(503, "worker not configured: WORKER_TOKEN missing or too short")
    given = request.headers.get("x-worker-token", "")
    if not hmac.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(401, "invalid worker token")


async def _read_pdf(request: Request, max_bytes: int, max_pages: int) -> tuple[bytes, list[str]]:
    _check_token(request)
    if request.headers.get("content-type", "").split(";")[0].strip() != "application/pdf":
        raise HTTPException(415, "only application/pdf is accepted")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > max_bytes:
        raise HTTPException(413, "file too large")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > max_bytes:
            raise HTTPException(413, "file too large")
    data = bytes(body)
    if not data.startswith(b"%PDF-"):
        raise HTTPException(415, "not a PDF file")

    def read() -> list[str]:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise HTTPException(422, "encrypted PDFs are not supported")
        if len(reader.pages) > max_pages:
            raise HTTPException(422, f"too many pages (max {max_pages})")
        return [(p.extract_text() or "") for p in reader.pages]

    try:
        pages = await run_in_threadpool(read)
    except HTTPException:
        raise
    except (PdfReadError, ValueError, KeyError, TypeError) as e:
        raise HTTPException(422, f"unreadable PDF: {type(e).__name__}") from None
    return data, pages


@app.post("/fund-report")
async def fund_report(request: Request) -> dict:
    """Year-end NAV per share of every class in an official fund report (annual or semi-annual)."""
    data, pages = await _read_pdf(request, REPORT_MAX_BYTES, REPORT_MAX_PAGES)
    return {"sha256": hashlib.sha256(data).hexdigest(), "page_count": len(pages)} | parse_report(pages)


@app.post("/extract")
async def extract(request: Request) -> dict:
    data, pages = await _read_pdf(request, MAX_BYTES, MAX_PAGES)
    facts = extract_facts(pages)
    return {
        "sha256": hashlib.sha256(data).hexdigest(),
        "size": len(data),
        "page_count": len(pages),
        "pages": [{"page": i + 1, "text": t} for i, t in enumerate(pages)],
        "facts": [f.as_dict() for f in facts],
        "method": METHOD,
        "text_found": any(t.strip() for t in pages),
        "is_kid": is_kid(pages),
    }
