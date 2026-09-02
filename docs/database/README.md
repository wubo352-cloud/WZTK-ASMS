# WZTK-ASMS P1 Database Contract

This document records the P1 database contract for review. The Prisma schema and generated migration SQL are the structure source for the MVP baseline.

## ER Overview

```mermaid
erDiagram
  roles ||--o{ users : assigns
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : contains
  users ||--o{ user_sessions : owns
  customers ||--o{ projects : owns
  users ||--o{ projects : manages
  projects ||--o{ project_members : scopes
  users ||--o{ project_members : participates
  projects ||--o{ project_stages : contains
  projects ||--o{ tasks : contains
  users ||--o{ tasks : owns
  projects ||--o{ daily_reports : receives
  project_stages ||--o{ daily_reports : records
  users ||--o{ daily_reports : writes
  projects ||--o{ issues : has
  users ||--o{ issues : creates
  users ||--o{ issues : owns
  issues ||--o{ issue_logs : records
  users ||--o{ issue_logs : writes
  projects ||--o{ attachments : scopes
  daily_reports o|--o{ attachments : links
  issues o|--o{ attachments : links
  users ||--o{ attachments : uploads
  users ||--o{ operation_logs : acts
```

## Data-Scope Rules

Roles and record scope are separate controls. A user's `role_id` grants functional permission; project access is determined by `project_members` or role-level all-project authority.

The `PROJECT_MANAGER` role may manage assigned projects. `ENGINEER` users may view participating projects and create reports or issues only when an active `project_members` row exists. `SYSTEM_ADMIN`, `EXECUTIVE_VIEWER`, and `AFTER_SALES_SUPERVISOR` have broader data scopes according to the approved project decisions, but the server must still enforce the exact permission and action rules.

Frontend visibility is not authorization. Every write API must re-check user status, role permission, project membership or management scope, current record state, and optimistic concurrency where applicable.

Daily-report runtime validation must confirm the submitted `stage_id` belongs to the same `project_id`. A valid project membership does not allow attaching a report to a stage from another project.

Issue runtime authorization must support the approved closure workflow: engineers may create issues and advance them through verification inside their project scope; project managers or after-sales supervisors perform final closure; only after-sales supervisors may reopen a closed issue, and a reason is required.

## Consistency Rules

- All mutable business tables use `created_at`, `updated_at`, optional `deleted_at`, `created_by`, `updated_by`, and `version`.
- `version` supports optimistic concurrency for updates. Clients must send the last seen version for mutable records.
- Soft-deleted records remain in the database and must be excluded from ordinary business queries.
- `issue_logs` and `operation_logs` are append-only and have no soft-delete fields.
- `daily_reports.client_request_id` and `issues.client_request_id` prevent duplicate weak-network retries.
- `attachments.storage_key` is unique and stores a logical object key, not a machine path.
- `attachments` must be linked to exactly one business record type after implementation validation: either a daily report or an issue. Prisma cannot express that cross-field check portably for MySQL, so the server layer must enforce it.
- MVP attachment type values are limited to `PHOTO`, `PDF`, and `EXCEL`. Video and broad catch-all file types are deferred until an explicit upload-security task defines validation and storage rules.
- The issue status flow is `OPEN` -> `ANALYZING` -> `RESOLVING` -> `VERIFYING` -> `CLOSED`. Reopen returns a closed issue to the appropriate active state through a logged transition with a supervisor reason.
- Dates saved as business dates use `DATE`; timestamps use UTC `DateTime(3)`. Dashboard "today" and report business date calculations use `Asia/Shanghai`.

## Deferred Tables and Features

P1 intentionally does not create notification center tables, change-request workflow tables, AI tables, report snapshots, native app packaging data, external integration state, seed data, runtime Prisma Client output, or business fixtures.

`Field_Service` from early project material remains excluded because it is not defined clearly enough for the approved MVP.

See also:

- [Field Dictionary](./field-dictionary.md)
- [Enum Dictionary](./enum-dictionary.md)
- [API Contract](../api/openapi.yaml)
