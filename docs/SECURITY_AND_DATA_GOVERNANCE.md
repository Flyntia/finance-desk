# Finance Desk — security and data handling blueprint (v0.2)

## Deployment decision
Target region: European Economic Area. Select the hosting region, backups, object storage,
logging, support access and subprocessors together; an EU application server alone does not
prove all processing remains in the EEA.

## Real-data go-live gate
Do not enter identifiable client data until all items are completed and reviewed:
- Written authorization from the relevant intermediary/employer and confirmation that the
  proposed use is permitted by internal policies.
- GDPR role allocation (controller/processor), lawful basis, privacy information, records of
  processing, retention/deletion policy and processor agreements.
- DPIA screening and a DPIA if required.
- Vendor/subprocessor review, data location and international transfer assessment.
- SSO/MFA, lifecycle controls, least-privilege RBAC and organization isolation.
- Private object storage, short-lived signed URLs, encryption in transit and at rest,
  key management, malware scanning and file-type validation.
- Backups, restore drills, incident response, logging and security testing.
- AI provider review: retention/training settings, region, DPA, data minimization, and approval
  before any personal data or confidential client information is sent to a model.
- Human review and source citations for extracted product facts and AI-generated reports.

## Suggested roles
- owner: organization settings, membership administration, all workspace data.
- admin: team administration and workspace configuration; no privilege escalation beyond owner.
- advisor: assigned client records and permitted product research.
- analyst: permitted research and portfolio analysis; no client export by default.
- viewer: read-only access to explicitly assigned resources.

Role names alone are not authorization. Implement resource-level assignments and server-side
checks for every operation. Use deny-by-default.

## Document ingestion lifecycle
1. Authenticated upload to a private quarantine bucket.
2. Enforce size limits and extension + MIME + file-signature checks.
3. Calculate SHA-256; preserve original file unchanged.
4. Malware scan; quarantine failures.
5. Extract text/OCR in an isolated worker.
6. Store page-level extracted passages with document/version references.
7. Extract product facts as unverified.
8. Require human verification for material facts before treating them as authoritative.
9. Record source, page, publication date, ingestion date and supersession relationship.
10. Apply retention and deletion policies.

## AI controls
- No model may query unrestricted tenant data.
- Retrieve only documents the current user can access.
- Cite source document, version and page for material claims.
- Distinguish source facts, calculations, assumptions and model inference.
- Never let the model create/update product master facts without a review workflow.
- No autonomous suitability recommendation or order execution.
- Log provider, model, purpose, source IDs, user and whether personal data was included.
- Provide a per-workspace model policy and spend ceiling.

## Automatic product monitoring
Start with an approved registry of official source URLs and permitted APIs/feeds.
For every source, record owner, terms/permission, polling cadence, last successful check,
last content hash, and failures. Detect changes; do not silently overwrite prior documents.
Where feeds or APIs are unavailable or scraping is not permitted, use manual upload and review.
A newly discovered product is a candidate record until source and facts are verified.

## Important
This blueprint and starter SQL are development materials, not a compliance certification or
security audit. Obtain review from the organization's compliance, privacy and IT/security
functions before production.
