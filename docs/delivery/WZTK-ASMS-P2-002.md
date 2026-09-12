# WZTK-ASMS-P2-002 Delivery

Date: 2026-09-11

Recovery task: `WZTK-ASMS-P2-002-RECOVERY-R1`

Base commit: `6ce1a58c2ff077c1bf764db67245bb6588c25096`

Branch: `feature/p2-authorization-data-scope`

Implementation commit: `45e0a41cdaf6ecb902ccb1d1daa2c0ca7a403775`

Draft PR: <https://github.com/wubo352-cloud/WZTK-ASMS/pull/4>

PR status at delivery: `OPEN / DRAFT / UNMERGED`

The final branch head includes this delivery document and is recorded as an
exact 40-character SHA in the Draft PR body after the document commit. A Git
commit cannot embed its own resulting hash in its tracked contents.

## Implemented authorization foundation

- Added stable permission codes covering projects, project members, daily
  reports, issues, Dashboard reads, and system administration.
- Added an explicit, tested mapping for all five V1 primary roles.
- Added `AuthorizationService`, `RequirePermission`, and `PermissionGuard` so
  future controllers can use server-populated authenticated users instead of
  hardcoded role comparisons or front-end visibility.
- Preserved the existing error envelope: a missing authenticated user is
  `UNAUTHORIZED`; an authenticated denial is `FORBIDDEN`.
- Added `ProjectDataScopeService` for single-project assertions and reusable
  Prisma list filters.
- Enforced all-project read for administrator, executive, and after-sales
  supervisor; manager-id/member scope for project managers; and active-member
  read scope for engineers.
- Separated read and manage scope. Project-manager membership grants read but
  only `projects.manager_id` grants manage; executive and engineer manage scope
  is empty.
- Denied soft-deleted projects, soft-deleted memberships, future memberships,
  and ended memberships using the `Asia/Shanghai` business date.

## Dependency security correction

The interrupted delivery exposed five new high-severity audit findings. The
authorized R1 recovery added root overrides and refreshed the lockfile without
changing framework majors:

| Package                         | Before   | Resolved |
| ------------------------------- | -------- | -------- |
| `multer`                        | `2.2.0`  | `2.3.0`  |
| `js-yaml` through `cosmiconfig` | `4.3.1`  | `4.3.2`  |
| `js-yaml` through Istanbul      | `3.15.1` | `3.15.2` |

NestJS remains on `11.2.3` for core, platform-express, and testing; Nest CLI
remains `11.0.24`. Prisma remains `7.10.0`. No forced audit fix or framework
downgrade was used.

With npm `11.13.0`, `npm ls` reports the correctly installed
`multer@2.3.0` override as `invalid` against NestJS's exact `2.2.0` dependency
edge and exits with `ELSPROBLEMS`. This is a known npm workspaces/overrides
reporting defect documented in npm CLI issue
<https://github.com/npm/cli/issues/9514>. Reproducible `npm ci` installs 2.3.0,
and `npm audit --audit-level=high` reports zero vulnerabilities.

## Changed files

- `package.json`
- `package-lock.json`
- `packages/contracts/src/index.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/modules/authorization/authorization.constants.ts`
- `apps/api/src/modules/authorization/authorization.e2e-spec.ts`
- `apps/api/src/modules/authorization/authorization.module.ts`
- `apps/api/src/modules/authorization/authorization.service.ts`
- `apps/api/src/modules/authorization/decorators/require-permission.decorator.ts`
- `apps/api/src/modules/authorization/guards/permission.guard.ts`
- `apps/api/src/modules/authorization/project-data-scope.service.ts`
- `apps/api/src/modules/authorization/project-data-scope.types.ts`
- `apps/api/src/modules/authorization/repositories/prisma-project-scope.repository.ts`
- `apps/api/src/modules/authorization/repositories/project-scope.repository.ts`
- `docs/architecture/ADR-0004-authorization-data-scope.md`
- `docs/development/local-development.md`
- `docs/delivery/WZTK-ASMS-P2-002.md`

## Verification

| Command                                                                       | Result                                                                                   |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `npm ci`                                                                      | PASS; clean install, 0 vulnerabilities                                                   |
| `npm run format:check`                                                        | PASS                                                                                     |
| `npm run lint`                                                                | PASS                                                                                     |
| `npm run type-check`                                                          | PASS; contracts, API, and Web                                                            |
| `npm test`                                                                    | PASS; API 34/34 and Web 2/2                                                              |
| `npm run build`                                                               | PASS; contracts, API, and Web                                                            |
| `npm run prisma:validate`                                                     | PASS                                                                                     |
| `npm run prisma:generate`                                                     | PASS; Prisma Client 7.10.0                                                               |
| `npm audit --audit-level=high`                                                | PASS; 0 vulnerabilities                                                                  |
| Targeted authorization/data-scope test                                        | PASS; 23/23                                                                              |
| `npm ls multer js-yaml @nestjs/platform-express @nestjs/core @nestjs/testing` | Versions verified; npm 11.13.0 returns known workspace override `ELSPROBLEMS` for multer |
| `git diff --check origin/main...HEAD`                                         | Recorded after final evidence commit                                                     |
| `git diff --name-status origin/main...HEAD`                                   | Recorded after final evidence commit                                                     |
| `git status --short --branch`                                                 | Recorded after final evidence commit                                                     |

## Limitations and deferred work

- Authorization and project scope are reusable foundations; no project,
  daily-report, issue, or Dashboard CRUD/API routes were added.
- MySQL-backed authorization integration tests remain deferred. Tests use
  mocked repositories while the Prisma repository is compiled and type-checked.
- Persistent authorization-denial audit writes and configurable permission
  administration remain deferred.
- No Web UI, responsive UI, deployment, native application, Electron, real
  company data, credentials, or secrets were added.
- This P2 foundation is not the first usable internal release candidate.
