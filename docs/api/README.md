# WZTK-ASMS P1 API Contract

The P1 API contract is published as OpenAPI 3.1 in [openapi.yaml](./openapi.yaml).

P1 published this as a review contract only. P2 starts runtime implementation
for authentication and `GET /users/me`; project, daily-report, issue, dashboard,
attachment, and frontend API clients remain future-task scope.

Contract rules:

- Base path is `/api/v1`.
- Response timestamps use ISO 8601 UTC datetime strings.
- Business dates use `YYYY-MM-DD` and the `Asia/Shanghai` business-day rule.
- Lists use `page`, `page_size`, `total`, and `request_id` metadata.
- Error responses use the stable `{ error, meta }` body.
- Auth success responses use `{ data, meta }`; auth failures use
  `{ error, meta }` with `request_id`.
- Login uses the `login_name` request field. The value may match
  `users.login_name` or `users.employee_no`; `users.phone` is contact data and
  not a credential.
- Writes use server-side authorization, project data-scope checks, state checks, and optimistic concurrency where applicable.
- Create endpoints for reports and issues use `client_request_id` for retry idempotency.
- Daily-report creation requires `stage_id`; the server must validate the stage belongs to the same project.
- Issue transitions use `OPEN`, `ANALYZING`, `RESOLVING`, `VERIFYING`, and `CLOSED` to preserve cause analysis, countermeasure, verification, and final closure.
- Engineers may advance issues through verification; project managers or after-sales supervisors close issues; only after-sales supervisors may reopen closed issues with a reason.
- MVP attachment types are limited to photos, PDF, and Excel.
