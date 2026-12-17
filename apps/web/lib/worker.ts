import "server-only";
import type { ExtractionResult } from "@finance-desk/db";

export class WorkerError extends Error {
  readonly code: "not_configured" | "unreachable" | "rejected";
  constructor(code: WorkerError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** Sends a PDF to the local document worker (apps/api). The token is a local secret in .env.local. */
export async function extractPdf(data: Uint8Array): Promise<ExtractionResult & { text_found: boolean }> {
  const token = process.env.WORKER_TOKEN ?? "";
  if (token.length < 32) throw new WorkerError("not_configured", "WORKER_TOKEN mancante");
  const url = `${process.env.WORKER_URL ?? "http://127.0.0.1:8765"}/extract`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/pdf", "x-worker-token": token },
      body: Buffer.from(data),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new WorkerError("unreachable", "worker non raggiungibile");
  }
  if (!res.ok) throw new WorkerError("rejected", `worker: ${res.status}`);
  return (await res.json()) as ExtractionResult & { text_found: boolean };
}

/** Reads the NAV tables of an official fund report (large PDF: up to 80 MB, read in a few minutes). */
export async function readFundReport(data: Uint8Array): Promise<import("@finance-desk/db").ParsedReport> {
  const token = process.env.WORKER_TOKEN ?? "";
  if (token.length < 32) throw new WorkerError("not_configured", "WORKER_TOKEN mancante");
  const res = await fetch(`${process.env.WORKER_URL ?? "http://127.0.0.1:8765"}/fund-report`, {
    method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: Buffer.from(data), signal: AbortSignal.timeout(20 * 60_000),
  }).catch(() => { throw new WorkerError("unreachable", "worker non raggiungibile"); });
  if (!res.ok) throw new WorkerError("rejected", `worker: ${res.status}`);
  return (await res.json()) as import("@finance-desk/db").ParsedReport;
}
