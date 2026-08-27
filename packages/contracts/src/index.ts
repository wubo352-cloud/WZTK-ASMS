export interface HealthResponse {
  readonly status: 'ok';
  readonly service: 'wztk-asms-api';
  readonly phase: 'P0';
}

export type RoleCode =
  | 'SYSTEM_ADMIN'
  | 'EXECUTIVE_VIEWER'
  | 'AFTER_SALES_SUPERVISOR'
  | 'PROJECT_MANAGER'
  | 'ENGINEER';

export type UserStatus = 'ACTIVE' | 'DISABLED' | 'LOCKED';

export type ProjectStatus =
  'NORMAL' | 'RISK' | 'ABNORMAL' | 'COMPLETED' | 'ARCHIVED';

export type RiskLevel = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ProjectMemberRole = 'PROJECT_MANAGER' | 'ENGINEER' | 'OBSERVER';

export type TaskStatus =
  'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE' | 'CANCELLED';

export type ReportWorkType =
  'ONSITE' | 'REMOTE' | 'TRAVEL' | 'SUPPORT' | 'OTHER';

export type IssueStatus = 'OPEN' | 'IN_PROGRESS' | 'VERIFYING' | 'CLOSED';

export type IssueCategory =
  'MECHANICAL' | 'ELECTRICAL' | 'SOFTWARE' | 'PROCESS' | 'QUALITY' | 'OTHER';

export type AttachmentType = 'PHOTO' | 'PDF' | 'EXCEL' | 'OTHER';

export type AuditAction =
  | 'LOGIN'
  | 'LOGOUT'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'SUBMIT'
  | 'TRANSITION'
  | 'CLOSE'
  | 'REOPEN'
  | 'UPLOAD'
  | 'DOWNLOAD'
  | 'ACCESS_DENIED';

export type ISODate = string;

export type ISODateTime = string;

export interface ApiMeta {
  readonly request_id: string;
}

export interface PageMeta extends ApiMeta {
  readonly page: number;
  readonly page_size: number;
  readonly total: number;
}

export interface ApiSuccess<TData, TMeta extends ApiMeta = ApiMeta> {
  readonly data: TData;
  readonly meta: TMeta;
}

export interface ApiErrorField {
  readonly field: string;
  readonly message: string;
}

export interface ApiErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly fields?: readonly ApiErrorField[];
  };
  readonly meta: ApiMeta;
}

export interface UserSummary {
  readonly id: string;
  readonly employee_no: string;
  readonly login_name: string;
  readonly display_name: string;
  readonly role_code: RoleCode;
  readonly status: UserStatus;
}

export interface ProjectSummary {
  readonly id: string;
  readonly project_no: string;
  readonly name: string;
  readonly customer_id: string;
  readonly manager_id: string;
  readonly status: ProjectStatus;
  readonly risk_level: RiskLevel;
  readonly planned_end_on?: ISODate;
  readonly version: number;
}

export interface ProjectMemberSummary {
  readonly id: string;
  readonly project_id: string;
  readonly user_id: string;
  readonly display_name: string;
  readonly member_role: ProjectMemberRole;
  readonly joined_on: ISODate;
  readonly left_on?: ISODate;
}

export interface DailyReportSummary {
  readonly id: string;
  readonly project_id: string;
  readonly author_id: string;
  readonly report_date: ISODate;
  readonly work_type: ReportWorkType;
  readonly submitted_at: ISODateTime;
  readonly version: number;
}

export interface IssueSummary {
  readonly id: string;
  readonly issue_no: string;
  readonly project_id: string;
  readonly owner_id?: string;
  readonly title: string;
  readonly status: IssueStatus;
  readonly category: IssueCategory;
  readonly risk_level: RiskLevel;
  readonly due_on?: ISODate;
  readonly version: number;
}

export interface DashboardSummary {
  readonly business_date: ISODate;
  readonly timezone: 'Asia/Shanghai';
  readonly project_total: number;
  readonly normal_project_total: number;
  readonly risk_project_total: number;
  readonly abnormal_project_total: number;
  readonly today_report_total: number;
  readonly open_issue_total: number;
  readonly overdue_task_total: number;
  readonly risk_projects: readonly ProjectSummary[];
}
