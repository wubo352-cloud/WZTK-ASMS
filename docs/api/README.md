# WZTK-ASMS P1 API Contract

The P1 API contract is published as OpenAPI 3.1 in [openapi.yaml](./openapi.yaml).

This is a review artifact only. P1 does not implement NestJS controllers, services, guards, repositories, runtime Prisma access, or frontend API clients.

Contract rules:

- Base path is `/api/v1`.
- Response timestamps use ISO 8601 UTC datetime strings.
- Business dates use `YYYY-MM-DD` and the `Asia/Shanghai` business-day rule.
- Lists use `page`, `page_size`, `total`, and `request_id` metadata.
- Error responses use the stable `{ error, meta }` body.
- Writes use server-side authorization, project data-scope checks, state checks, and optimistic concurrency where applicable.
- Create endpoints for reports and issues use `client_request_id` for retry idempotency.
- Daily-report creation requires `stage_id`; the server must validate the stage belongs to the same project.
- Issue transitions use `OPEN`, `ANALYZING`, `RESOLVING`, `VERIFYING`, and `CLOSED` to preserve cause analysis, countermeasure, verification, and final closure.
- Engineers may advance issues through verification; project managers or after-sales supervisors close issues; only after-sales supervisors may reopen closed issues with a reason.
- MVP attachment types are limited to photos, PDF, and Excel.
