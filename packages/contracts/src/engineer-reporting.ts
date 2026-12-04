import type { ApiSuccess, DailyReportSummary, ISODate } from './index';
import type {
  PersonnelDepartmentCode,
  PersonnelPositionCode,
} from './personnel';

export interface EngineerDirectoryEntry {
  readonly employee_id: string;
  readonly employee_no: string;
  readonly employee_name: string;
  readonly department_code: PersonnelDepartmentCode | null;
  readonly position_code: PersonnelPositionCode | null;
}

interface EngineerKpiFacts {
  readonly report_count: number;
  readonly reported_days: number;
  readonly project_count: number;
  readonly problem_report_count: number;
  readonly linked_issue_count: number;
  readonly onsite_report_count: number;
}

export interface EngineerKpiRow
  extends EngineerDirectoryEntry, EngineerKpiFacts {}

export interface DepartmentKpiRow extends EngineerKpiFacts {
  readonly department_code: PersonnelDepartmentCode | null;
  readonly employee_count: number;
  readonly reporter_count: number;
}

export interface EngineerDailyReportRow extends Omit<
  DailyReportSummary,
  'linked_issues'
> {
  readonly employee_no: string;
  readonly project_no: string;
  readonly project_name: string;
  readonly stage_name: string;
  readonly department_code: PersonnelDepartmentCode | null;
  readonly position_code: PersonnelPositionCode | null;
  readonly linked_issues: readonly {
    readonly id: string;
    readonly issue_no: string;
  }[];
}

export interface EngineerReportingData {
  readonly start_date: ISODate;
  readonly end_date: ISODate;
  readonly timezone: 'Asia/Shanghai';
  readonly employee_options: readonly EngineerDirectoryEntry[];
  readonly department_options: readonly (PersonnelDepartmentCode | null)[];
  readonly employees: readonly EngineerKpiRow[];
  readonly departments: readonly DepartmentKpiRow[];
  readonly reports: readonly EngineerDailyReportRow[];
}

export type EngineerReportingResponse = ApiSuccess<EngineerReportingData>;
