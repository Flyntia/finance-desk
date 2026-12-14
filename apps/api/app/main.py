"""Finance Desk document worker.

Financial calculations live in packages/engine (TypeScript, D-02). This worker reads product documents (D-04):
POST /extract receives a PDF and returns its text page by page and the KID facts it could read, each with the
page it comes from. It stores nothing and calls no external service.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import os

from fastapi import FastAPI, HTTPException, Request
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from .kid import METHOD, extract_facts, is_kid

MAX_BYTES = 10 * 1024 * 1024
MAX_PAGES = 80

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


@app.post("/extract")
async def extract(request: Request) -> dict:
    _check_token(request)
    if request.headers.get("content-type", "").split(";")[0].strip() != "application/pdf":
        raise HTTPException(415, "only application/pdf is accepted")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_BYTES:
        raise HTTPException(413, "file too large")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > MAX_BYTES:
            raise HTTPException(413, "file too large")
    data = bytes(body)
    if not data.startswith(b"%PDF-"):
        raise HTTPException(415, "not a PDF file")
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise HTTPException(422, "encrypted PDFs are not supported")
        if len(reader.pages) > MAX_PAGES:
            raise HTTPException(422, f"too many pages (max {MAX_PAGES})")
        pages = [(p.extract_text() or "") for p in reader.pages]
    except HTTPException:
        raise
    except (PdfReadError, ValueError, KeyError, TypeError) as e:
        raise HTTPException(422, f"unreadable PDF: {type(e).__name__}") from None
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
