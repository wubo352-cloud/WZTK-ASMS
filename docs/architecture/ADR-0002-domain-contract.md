# ADR-0002: P1 Domain Contract Baseline

Date: 2026-08-27

Status: Accepted for review

## Context

P0 established the monorepo scaffold. P1 needs a reviewable database and API contract foundation before runtime modules such as authentication, projects, daily reports, issues, and Dashboard are implemented.

The approved architecture requires a responsive React Web/PWA, NestJS modular monolith, Prisma with MySQL 8.4, and server-owned authorization and state transitions. The shared contract package must remain safe for both Web and API imports and must not depend on Prisma runtime types.

## Decision

Use Prisma schema as the database structure source for the MVP table set:

- identity and authorization: `roles`, `permissions`, `role_permissions`, `users`, `user_sessions`;
- project scope: `customers`, `projects`, `project_members`, `project_stages`, `tasks`;
- business records: `daily_reports`, `issues`, `issue_logs`, `attachments`;
- audit: `operation_logs`.

Use stable uppercase code values for database enums and map Chinese display names in documentation or UI code, not in persisted enum values.

Keep `project_members` as an explicit data-scope relationship. `projects.manager_id` is not sufficient authorization for engineers or project teams.

Daily reports include the current `project_stages` reference plus problem flag, customer feedback, and next-day plan fields. Runtime implementation must validate that the selected stage belongs to the submitted project.

Issues include creator, assignee, root-cause, solution, and verification-result fields. The status contract uses `OPEN`, `ANALYZING`, `RESOLVING`, `VERIFYING`, and `CLOSED` so later runtime work can represent discovery, analysis, improvement execution, verification, and final closure without losing state.

MVP attachment types are limited to `PHOTO`, `PDF`, and `EXCEL`; broader catch-all types and video remain deferred.

Do not add a Prisma Client generator in P1. This task validates schema and migration contracts only. Runtime database access, Prisma Client output, adapters, repositories, seed data, and fixtures remain deferred to later implementation tasks.

Publish the first API surface as a reviewable OpenAPI contract under `docs/api/openapi.yaml`. Shared TypeScript types in `packages/contracts/src/index.ts` mirror stable enum and response shapes without importing Prisma.

## Consequences

Later implementation tasks can build server DTOs, repositories, guards, and frontend API clients against a reviewed contract instead of inventing shapes inside runtime code.

Schema changes after this point should be treated as contract changes and reviewed through a later migration task.

The P1 output is not a usable internal release. It contains no login screen, API controller, service, runtime database connection, or business workflow.
