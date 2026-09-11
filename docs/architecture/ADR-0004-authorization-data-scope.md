# ADR-0004: Authorization and project data scope

Date: 2026-09-11

Status: Accepted for `WZTK-ASMS-P2-002`

## Context

P2-001 established authenticated users and server-side user reload. Later
project, daily-report, issue, and Dashboard controllers need one reusable layer
for function permissions and record-level project scope. Front-end visibility is
never an authorization decision.

V1 keeps one primary role per user. The existing permission tables are not
seeded or changed in this task; the code mapping below is the authoritative MVP
runtime policy until a separately approved task introduces managed permission
configuration.

## Permission codes

| Group          | Code                    | Meaning                                        |
| -------------- | ----------------------- | ---------------------------------------------- |
| Project        | `project.read`          | Read projects within project scope             |
| Project        | `project.manage`        | Create or change projects within manage scope  |
| Project member | `project-member.read`   | Read project membership                        |
| Project member | `project-member.manage` | Add, change, or remove project membership      |
| Daily report   | `daily-report.read`     | Read reports within project scope              |
| Daily report   | `daily-report.create`   | Submit a report when later domain rules allow  |
| Daily report   | `daily-report.manage`   | Manage reports when later domain rules allow   |
| Issue          | `issue.read`            | Read issues within project scope               |
| Issue          | `issue.create`          | Create an issue when later domain rules allow  |
| Issue          | `issue.transition`      | Advance an issue through allowed states        |
| Issue          | `issue.close`           | Close a verified issue                         |
| Issue          | `issue.reopen`          | Reopen a closed issue                          |
| Dashboard      | `dashboard.read`        | Read scoped Dashboard metrics                  |
| System         | `system.admin`          | Administer system-level data and configuration |

## V1 role mapping

| Role                     | Granted permission codes                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `SYSTEM_ADMIN`           | All codes                                                                                                   |
| `EXECUTIVE_VIEWER`       | `project.read`, `project-member.read`, `daily-report.read`, `issue.read`, `dashboard.read`                  |
| `AFTER_SALES_SUPERVISOR` | All codes except `system.admin`                                                                             |
| `PROJECT_MANAGER`        | Project and project-member read/manage; daily-report read/create/manage; issue read/create/transition/close |
| `ENGINEER`               | `project.read`, daily-report read/create, issue read/create/transition                                      |

This mapping is deliberately least-privilege. Issue reopen remains limited to
the after-sales supervisor and system administrator. System administration is
limited to the system administrator. Later controllers must combine a function
permission with project scope and their own state-transition or ownership rule.

## Project data scope

Every project access first excludes a project with `deleted_at` set.

| Role                     | Read scope                                                                       | Manage scope                            |
| ------------------------ | -------------------------------------------------------------------------------- | --------------------------------------- |
| `SYSTEM_ADMIN`           | All non-deleted projects                                                         | All non-deleted projects                |
| `EXECUTIVE_VIEWER`       | All non-deleted projects                                                         | None                                    |
| `AFTER_SALES_SUPERVISOR` | All non-deleted projects                                                         | All non-deleted projects                |
| `PROJECT_MANAGER`        | Projects where `manager_id` is the user, plus projects with an active membership | Projects where `manager_id` is the user |
| `ENGINEER`               | Projects with an active membership                                               | None                                    |

An active membership has `deleted_at = null`, `joined_on` on or before the
`Asia/Shanghai` business date, and no `left_on` before that date. The end date
is inclusive. A soft-deleted or ended membership never grants access.

`ProjectDataScopeService` supports both single-project assertions and reusable
Prisma `ProjectWhereInput` filters. Empty scope is expressed as
`id: { in: [] }`, never by omitting the scope filter. This keeps future list
queries fail-closed.

## Guard integration

`RequirePermission` writes one stable permission code as route metadata.
`PermissionGuard` reads the authenticated `request.user` populated by the
existing access-token guard and delegates the decision to
`AuthorizationService`.

- Missing authenticated user: HTTP 401, code `UNAUTHORIZED`.
- Authenticated user without the permission: HTTP 403, code `FORBIDDEN`.
- Project-scope denial: HTTP 403, code `FORBIDDEN`.

The existing global error filter preserves the `{ error, meta }` envelope.
Controllers must place the access-token guard before the permission guard when
both are applied.

## Consequences

- Later modules avoid hardcoded role comparisons in controllers.
- Permission checks and project scope remain separate, so having a function
  permission alone cannot bypass record-level scope.
- Prisma schema, migrations, package dependencies, authentication behavior, and
  Web code remain unchanged.
- Persistent permission administration, project CRUD, business-state rules,
  audit-log writes, and MySQL-backed authorization integration tests remain
  deferred.
