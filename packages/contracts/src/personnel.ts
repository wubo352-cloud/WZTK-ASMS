import type { ApiSuccess, PermissionCode, RoleCode, UserStatus } from './index';

export const PERSONNEL_POSITIONS = [
  'GENERAL_MANAGER',
  'PROJECT_DIRECTOR',
  'R_AND_D_DIRECTOR',
  'AFTER_SALES_DIRECTOR',
  'PLC_SUPERVISOR',
  'PC_SUPERVISOR',
  'AFTER_SALES_SUPERVISOR',
  'PC_ENGINEER',
  'PLC_ENGINEER',
  'AFTER_SALES_ENGINEER',
] as const;

export const PERSONNEL_DEPARTMENTS = [
  'EXECUTIVE',
  'PROJECT',
  'R_AND_D',
  'PC',
  'PLC',
  'AFTER_SALES',
] as const;

export const PERSONNEL_REPORT_SCOPES = [
  'SELF',
  'PROJECTS',
  'DEPARTMENT',
  'COMPANY',
] as const;

export const PERSONNEL_PROJECT_SCOPES = ['ROLE_DEFAULT', 'ASSIGNED'] as const;

export const MANAGED_PERSONNEL_ROLES = [
  'EXECUTIVE_VIEWER',
  'AFTER_SALES_SUPERVISOR',
  'PROJECT_MANAGER',
  'ENGINEER',
] as const satisfies readonly RoleCode[];

export type PersonnelPositionCode = (typeof PERSONNEL_POSITIONS)[number];
export type PersonnelDepartmentCode = (typeof PERSONNEL_DEPARTMENTS)[number];
export type PersonnelReportScope = (typeof PERSONNEL_REPORT_SCOPES)[number];
export type PersonnelProjectScope = (typeof PERSONNEL_PROJECT_SCOPES)[number];
export type ManagedPersonnelRole = (typeof MANAGED_PERSONNEL_ROLES)[number];

interface PersonnelDetails {
  readonly employee_no: string;
  readonly login_name: string;
  readonly display_name: string;
  readonly position_code: PersonnelPositionCode;
  readonly department_code: PersonnelDepartmentCode;
  readonly role_code: ManagedPersonnelRole;
  readonly report_scope: PersonnelReportScope;
  readonly project_scope: PersonnelProjectScope;
  readonly status: Extract<UserStatus, 'ACTIVE' | 'DISABLED'>;
  readonly permission_codes?: readonly PermissionCode[] | null;
}

export interface PersonnelRecord {
  readonly id: string;
  readonly employee_no: string;
  readonly login_name: string;
  readonly display_name: string;
  readonly position_code: PersonnelPositionCode | null;
  readonly department_code: PersonnelDepartmentCode | null;
  readonly role_code: RoleCode;
  readonly report_scope: PersonnelReportScope | null;
  readonly project_scope: PersonnelProjectScope | null;
  readonly status: UserStatus;
  readonly permission_codes: readonly PermissionCode[] | null;
  readonly version: number;
}

export interface CreatePersonnelRequest extends PersonnelDetails {
  readonly password: string;
}

export interface UpdatePersonnelRequest extends PersonnelDetails {
  readonly version: number;
  readonly password?: string;
}

export type PersonnelListResponse = ApiSuccess<readonly PersonnelRecord[]>;
export type PersonnelResponse = ApiSuccess<PersonnelRecord>;
export type PersonnelOptionsResponse = ApiSuccess<{
  readonly role_permissions: Readonly<
    Record<ManagedPersonnelRole, readonly PermissionCode[]>
  >;
}>;
