import type { PermissionCode, RoleCode } from '@wztk/contracts';

export const PermissionCodes = {
  PROJECT_READ: 'project.read',
  PROJECT_MANAGE: 'project.manage',
  PROJECT_MEMBER_READ: 'project-member.read',
  PROJECT_MEMBER_MANAGE: 'project-member.manage',
  DAILY_REPORT_READ: 'daily-report.read',
  DAILY_REPORT_CREATE: 'daily-report.create',
  DAILY_REPORT_EXPORT: 'daily-report.export',
  DAILY_REPORT_MANAGE: 'daily-report.manage',
  ISSUE_READ: 'issue.read',
  ISSUE_CREATE: 'issue.create',
  ISSUE_TRANSITION: 'issue.transition',
  ISSUE_ASSIGN_COMPANY: 'issue.assign.company',
  ISSUE_CLOSE: 'issue.close',
  ISSUE_REOPEN: 'issue.reopen',
  DASHBOARD_READ: 'dashboard.read',
  SYSTEM_ADMIN: 'system.admin',
} as const satisfies Record<string, PermissionCode>;

export const ALL_PERMISSION_CODES = Object.freeze(
  Object.values(PermissionCodes),
) as readonly PermissionCode[];

export const ROLE_PERMISSION_CODES: Readonly<
  Record<RoleCode, readonly PermissionCode[]>
> = Object.freeze({
  SYSTEM_ADMIN: ALL_PERMISSION_CODES,
  EXECUTIVE_VIEWER: Object.freeze([
    PermissionCodes.PROJECT_READ,
    PermissionCodes.PROJECT_MEMBER_READ,
    PermissionCodes.DAILY_REPORT_READ,
    PermissionCodes.DAILY_REPORT_EXPORT,
    PermissionCodes.ISSUE_READ,
    PermissionCodes.DASHBOARD_READ,
  ]),
  AFTER_SALES_SUPERVISOR: Object.freeze(
    ALL_PERMISSION_CODES.filter(
      (permission) => permission !== PermissionCodes.SYSTEM_ADMIN,
    ),
  ),
  PROJECT_MANAGER: Object.freeze([
    PermissionCodes.PROJECT_READ,
    PermissionCodes.PROJECT_MANAGE,
    PermissionCodes.PROJECT_MEMBER_READ,
    PermissionCodes.PROJECT_MEMBER_MANAGE,
    PermissionCodes.DAILY_REPORT_READ,
    PermissionCodes.DAILY_REPORT_CREATE,
    PermissionCodes.DAILY_REPORT_EXPORT,
    PermissionCodes.DAILY_REPORT_MANAGE,
    PermissionCodes.ISSUE_READ,
    PermissionCodes.ISSUE_CREATE,
    PermissionCodes.ISSUE_TRANSITION,
    PermissionCodes.ISSUE_ASSIGN_COMPANY,
    PermissionCodes.ISSUE_CLOSE,
    PermissionCodes.DASHBOARD_READ,
  ]),
  ENGINEER: Object.freeze([
    PermissionCodes.PROJECT_READ,
    PermissionCodes.DAILY_REPORT_READ,
    PermissionCodes.DAILY_REPORT_CREATE,
    PermissionCodes.DAILY_REPORT_EXPORT,
    PermissionCodes.ISSUE_READ,
    PermissionCodes.ISSUE_CREATE,
    PermissionCodes.ISSUE_TRANSITION,
  ]),
});

export const PROJECT_SCOPE_REPOSITORY = Symbol('PROJECT_SCOPE_REPOSITORY');

export const REQUIRED_PERMISSION_KEY = 'authorization.required-permission';
