# WZTK-ASMS-P2-001 Delivery Evidence

Date: 2026-09-04

R1 correction date: 2026-09-07

Branch: `feature/p2-auth-runtime-foundation`

Base commit: `3416daeb0bd2437cfd8bf91c367d3c4daf815d84`

R1 previous head: `354d4757a38decc803ec407f8d48f4b5be3ed160`

## Implemented Scope

- Added Prisma Client runtime generation for Prisma `7.10.0` and MySQL without
  changing the approved P1 table or migration contract.
- Added NestJS `DatabaseService` lifecycle wrapper for Prisma runtime access.
- Added auth endpoints:
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/refresh`
  - `POST /api/v1/auth/logout`
  - `GET /api/v1/users/me`
- Added Argon2id password verification, JWT access tokens, HttpOnly refresh
  cookie handling, refresh-token hashing, session revocation, and refresh-token
  rotation.
- Added request-id middleware and API error filter for `{ error, meta }`
  responses with `request_id`.
- Added shared auth response/request TypeScript contracts aligned with the P1
  OpenAPI shapes.

## Security Boundaries

- Passwords are verified against Argon2id hashes only.
- Raw refresh tokens are returned only through HttpOnly cookies and are not
  stored in the repository.
- `user_sessions.refresh_token_hash` stores HMAC-SHA256 hashes, not raw tokens.
- `users.phone` is not accepted as a credential.
- `GET /api/v1/users/me` reloads the user and role server-side and rejects
  deleted, disabled, or locked users even if an access token is structurally
  valid.
- R1 correction: `POST /api/v1/auth/refresh` also rejects a session whose
  linked user is soft-deleted before issuing a replacement access token or
  creating a rotated refresh session.

## Test Strategy

The automated P2 auth tests use an in-memory auth repository and mock the
database lifecycle. This avoids requiring a local MySQL service while still
exercising the NestJS HTTP endpoints, guards, cookies, token issuance, refresh
rotation, and session revocation.

R1 adds a regression test proving an otherwise valid, unrevoked, unexpired
refresh session is rejected after the linked user is soft-deleted, and that the
rejection does not revoke/rotate the old session or create a replacement
session.

MySQL-backed integration tests are deferred because this task explicitly forbids
installing Docker/MySQL/system software and does not authorize CI database
service changes.

## Deferred Items

- Persistent operation-log audit writes.
- Login rate limiting and consecutive failure lockout policy.
- Password change/reset flows.
- Permission-code and project data-scope enforcement.
- MySQL-backed auth integration tests.
- Web login UI and any responsive UI acceptance.

## Verification

Final command results, including the R1 correction checks, are recorded in the
Draft PR body.
