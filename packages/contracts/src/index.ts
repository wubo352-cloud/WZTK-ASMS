import type {
  PersonnelDepartmentCode,
  PersonnelPositionCode,
  PersonnelProjectScope,
  PersonnelReportScope,
} from './personnel';

export * from './personnel';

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

export type PermissionCode =
  | 'project.read'
  | 'project.manage'
  | 'project-member.read'
  | 'project-member.manage'
  | 'daily-report.read'
  | 'daily-report.create'
  | 'daily-report.export'
  | 'daily-report.manage'
  | 'issue.read'
  | 'issue.create'
  | 'issue.transition'
  | 'issue.assign.company'
  | 'issue.close'
  | 'issue.reopen'
  | 'dashboard.read'
  | 'system.admin';

export type ProjectAccessMode = 'READ' | 'MANAGE';

export type ProjectStatus =
  'NORMAL' | 'RISK' | 'ABNORMAL' | 'COMPLETED' | 'ARCHIVED';

export type RiskLevel = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ProjectMemberRole = 'PROJECT_MANAGER' | 'ENGINEER' | 'OBSERVER';

export type TaskStatus =
  'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE' | 'CANCELLED';

export type ReportWorkType =
  'ONSITE' | 'REMOTE' | 'TRAVEL' | 'SUPPORT' | 'OTHER';

export type IssueStatus =
  'OPEN' | 'ANALYZING' | 'RESOLVING' | 'VERIFYING' | 'CLOSED';

export type IssueCategory =
  'MECHANICAL' | 'ELECTRICAL' | 'SOFTWARE' | 'PROCESS' | 'QUALITY' | 'OTHER';

export type AttachmentType = 'PHOTO' | 'PDF' | 'EXCEL';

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
  readonly position_code?: PersonnelPositionCode | null;
  readonly department_code?: PersonnelDepartmentCode | null;
  readonly project_scope?: PersonnelProjectScope | null;
  readonly report_scope?: PersonnelReportScope | null;
  readonly permission_codes?: readonly PermissionCode[];
}

export interface LoginRequest {
  readonly login_name: string;
  readonly password: string;
}

export interface AccessTokenPayload {
  readonly access_token: string;
  readonly expires_in: number;
}

export interface LoginResponseData extends AccessTokenPayload {
  readonly user: UserSummary;
}

export type LoginResponse = ApiSuccess<LoginResponseData>;

export type RefreshResponse = ApiSuccess<AccessTokenPayload>;

export type CurrentUserResponse = ApiSuccess<UserSummary>;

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

export interface ProjectStageSummary {
  readonly id: string;
  readonly sequence: number;
  readonly name: string;
  readonly status: TaskStatus;
  readonly planned_end_on?: ISODate;
  readonly expected_end_on?: ISODate;
  readonly completed_at?: ISODateTime;
  readonly owner?: Pick<UserSummary, 'id' | 'display_name'>;
  readonly blocker?: string;
  readonly next_action?: string;
  readonly acceptance_evidence?: string;
  readonly version?: number;
}

export interface ProjectDetail extends ProjectSummary {
  readonly description?: string;
  readonly customer: {
    readonly id: string;
    readonly customer_code: string;
    readonly name: string;
  };
  readonly manager: Pick<UserSummary, 'id' | 'display_name'>;
  readonly members: readonly ProjectMemberSummary[];
  readonly stages: readonly ProjectStageSummary[];
}

export type ProjectListResponse = ApiSuccess<readonly ProjectSummary[]>;

export type ProjectDetailResponse = ApiSuccess<ProjectDetail>;

export type ProjectCustomerOption = ProjectDetail['customer'];

export type ProjectUserOption = Pick<UserSummary, 'id' | 'display_name'> & {
  readonly employee_no?: string;
};

export interface ProjectCreateOptions {
  readonly customers: readonly ProjectCustomerOption[];
  readonly managers: readonly ProjectUserOption[];
}

export type ProjectCreateOptionsResponse = ApiSuccess<ProjectCreateOptions>;

export interface CreateProjectCustomerRequest {
  readonly customer_code: string;
  readonly name: string;
}

export type ProjectCustomerResponse = ApiSuccess<ProjectCustomerOption>;

export type ProjectMemberOptionsResponse = ApiSuccess<
  readonly ProjectUserOption[]
>;

export interface CreateProjectRequest {
  readonly project_no: string;
  readonly name: string;
  readonly customer_id: string;
  readonly manager_id: string;
  readonly initial_stage_name: string;
  readonly planned_end_on?: ISODate;
  readonly description?: string;
}

export interface UpdateProjectStatusRequest {
  readonly version: number;
  readonly status: ProjectStatus;
  readonly risk_level: RiskLevel;
}

export interface AddProjectStageRequest {
  readonly name: string;
  readonly planned_end_on?: ISODate;
}

export interface UpdateProjectStageRequest {
  readonly version: number;
  readonly status: TaskStatus;
  readonly planned_end_on?: ISODate | null;
  readonly expected_end_on?: ISODate | null;
  readonly owner_id?: string | null;
  readonly blocker?: string | null;
  readonly next_action?: string | null;
  readonly acceptance_evidence?: string | null;
}

export type ProjectStageListResponse = ApiSuccess<
  readonly ProjectStageSummary[]
>;

export type ProjectStageResponse = ApiSuccess<ProjectStageSummary>;

export interface CreateNamedProjectMemberRequest {
  readonly display_name: string;
}

export interface ProjectMemberSummary {
  readonly id: string;
  readonly project_id: string;
  readonly user_id: string;
  readonly display_name: string;
  readonly member_role: ProjectMemberRole;
  readonly account_status?: UserStatus;
  readonly joined_on: ISODate;
  readonly left_on?: ISODate;
}

export type ProjectMemberResponse = ApiSuccess<ProjectMemberSummary>;

export interface DailyReportIssueSummary {
  readonly id: string;
  readonly issue_no: string;
  readonly title: string;
  readonly status: IssueStatus;
}

export interface DailyReportSummary {
  readonly id: string;
  readonly project_id: string;
  readonly stage_id: string;
  readonly author_id: string;
  readonly author_display_name?: string;
  readonly report_date: ISODate;
  readonly work_type: ReportWorkType;
  readonly content: string;
  readonly progress_percent?: number;
  readonly problem_flag: boolean;
  readonly customer_feedback?: string;
  readonly tomorrow_plan: string;
  readonly submitted_at: ISODateTime;
  readonly linked_issues?: readonly DailyReportIssueSummary[];
  readonly version: number;
}

export interface CreateDailyReportRequest {
  readonly project_id: string;
  readonly stage_id: string;
  readonly report_date: ISODate;
  readonly work_type: ReportWorkType;
  readonly content: string;
  readonly progress_percent?: number;
  readonly problem_flag: boolean;
  readonly customer_feedback?: string;
  readonly tomorrow_plan: string;
  readonly client_request_id: string;
  readonly issue_ids?: readonly string[];
}

export type DailyReportListResponse = ApiSuccess<readonly DailyReportSummary[]>;

export type DailyReportResponse = ApiSuccess<DailyReportSummary>;

export interface IssueSummary {
  readonly id: string;
  readonly issue_no: string;
  readonly project_id: string;
  readonly creator_id: string;
  readonly owner_id?: string;
  readonly owner_name?: string;
  readonly title: string;
  readonly description: string;
  readonly equipment?: string;
  readonly station?: string;
  readonly alarm_code?: string;
  readonly discovered_at?: ISODateTime;
  readonly status: IssueStatus;
  readonly category: IssueCategory;
  readonly risk_level: RiskLevel;
  readonly due_on?: ISODate;
  readonly next_step?: string;
  readonly root_cause?: string;
  readonly solution?: string;
  readonly verification_result?: string;
  readonly version: number;
  readonly latest_event?: IssueHistoryEvent;
}

export interface CreateIssueRequest {
  readonly project_id: string;
  readonly daily_report_id?: string;
  readonly owner_id?: string;
  readonly title: string;
  readonly description: string;
  readonly equipment?: string;
  readonly station?: string;
  readonly alarm_code?: string;
  readonly discovered_at?: ISODateTime;
  readonly category: IssueCategory;
  readonly risk_level?: RiskLevel;
  readonly due_on?: ISODate;
  readonly root_cause?: string;
  readonly solution?: string;
  readonly verification_result?: string;
  readonly client_request_id: string;
}

export interface IssueTransitionRequest {
  readonly to_status: IssueStatus;
  readonly version: number;
  readonly root_cause?: string;
  readonly solution?: string;
  readonly verification_result?: string;
  readonly reopen_reason?: string;
  readonly comment?: string;
}

export interface IssueAssignmentRequest {
  readonly owner_id: string;
  readonly due_on: ISODate;
  readonly next_step: string;
  readonly reason: string;
  readonly version: number;
}

export interface IssueAssignmentCandidate {
  readonly id: string;
  readonly display_name: string;
  readonly employee_no: string;
  readonly department_code: PersonnelDepartmentCode | null;
  readonly position_code: PersonnelPositionCode | null;
}

export interface IssueAssignmentOptions {
  readonly scope: 'COMPANY' | 'PROJECT';
  readonly candidates: readonly IssueAssignmentCandidate[];
}

export type IssueAssignmentOptionsResponse = ApiSuccess<IssueAssignmentOptions>;

export interface IssueHistoryEvent {
  readonly id: string;
  readonly action:
    'CREATE' | 'ASSIGN' | 'TRANSITION' | 'VERIFY_FAILED' | 'CLOSE' | 'REOPEN';
  readonly actor_id: string;
  readonly actor_name: string;
  readonly created_at: ISODateTime;
  readonly from_status?: IssueStatus;
  readonly to_status?: IssueStatus;
  readonly comment?: string;
  readonly verification_result?: string;
}

export type IssueListResponse = ApiSuccess<readonly IssueSummary[]>;

export type IssueResponse = ApiSuccess<IssueSummary>;

export interface IssueDetail {
  readonly issue: IssueSummary;
  readonly project_no: string;
  readonly project_name: string;
  readonly can_open_project: boolean;
}

export type IssueDetailResponse = ApiSuccess<IssueDetail>;

export type IssueHistoryResponse = ApiSuccess<readonly IssueHistoryEvent[]>;

export interface IssueAttachmentSummary {
  readonly id: string;
  readonly filename: string;
  readonly mime_type: string;
  readonly file_size_bytes: number;
  readonly uploader_name: string;
  readonly created_at: ISODateTime;
}

export type IssueAttachmentListResponse = ApiSuccess<
  readonly IssueAttachmentSummary[]
>;

export type IssueAttachmentResponse = ApiSuccess<IssueAttachmentSummary>;

export interface IssueRegisterRow {
  readonly id: string;
  readonly project_id: string;
  readonly project_no: string;
  readonly project_name: string;
  readonly issue_no: string;
  readonly title: string;
  readonly description: string;
  readonly equipment?: string;
  readonly station?: string;
  readonly alarm_code?: string;
  readonly category: IssueCategory;
  readonly risk_level: RiskLevel;
  readonly status: IssueStatus;
  readonly reporter_name?: string;
  readonly owner_id?: string;
  readonly owner_name?: string;
  readonly discovered_at: ISODateTime;
  readonly created_at: ISODateTime;
  readonly updated_at: ISODateTime;
  readonly due_on?: ISODate;
  readonly closed_at?: ISODateTime;
  readonly closed_events_at?: readonly ISODateTime[];
  readonly root_cause?: string;
  readonly solution?: string;
  readonly verification_result?: string;
}

export type IssueRegisterResponse = ApiSuccess<readonly IssueRegisterRow[]>;

export interface IssueWeeklyRow extends IssueRegisterRow {
  readonly initial_status: IssueStatus;
  readonly opening_status?: IssueStatus;
  readonly closing_status: IssueStatus;
  readonly reported_in_period: boolean;
  readonly closed_count: number;
  readonly reopened_count: number;
  readonly closed_in_period_at: readonly ISODateTime[];
  readonly reopened_in_period_at: readonly ISODateTime[];
  readonly legacy_history: boolean;
}

export interface IssueWeeklyCounts {
  readonly opening: number;
  readonly created: number;
  readonly closed: number;
  readonly reopened: number;
  readonly closing: number;
}

export interface IssueWeeklyReport {
  readonly start: ISODate;
  readonly end: ISODate;
  readonly timezone: 'Asia/Shanghai';
  readonly projects: readonly {
    id: string;
    project_no: string;
    name: string;
  }[];
  readonly rows: readonly IssueWeeklyRow[];
  readonly totals: IssueWeeklyCounts;
}

export type IssueWeeklyReportResponse = ApiSuccess<IssueWeeklyReport>;

export type IssueReminderKind =
  | 'ASSIGNED'
  | 'DUE_SOON'
  | 'OVERDUE'
  | 'VERIFY_FAILED'
  | 'WAITING_VERIFICATION'
  | 'UNASSIGNED';

export interface IssueReminder {
  readonly id: string;
  readonly kind: IssueReminderKind;
  readonly issue_id: string;
  readonly issue_no: string;
  readonly title: string;
  readonly project_id: string;
  readonly project_no: string;
  readonly project_name: string;
  readonly risk_level: RiskLevel;
  readonly status: IssueStatus;
  readonly owner_name?: string;
  readonly due_on?: ISODate;
  readonly read_at?: ISODateTime;
  readonly personal?: boolean;
}

export interface IssueReminderReadReceipt {
  readonly id: string;
  readonly read_at: ISODateTime;
}

export type IssueRemindersResponse = ApiSuccess<readonly IssueReminder[]>;
export type IssueReminderReadResponse = ApiSuccess<IssueReminderReadReceipt>;

export interface IssueLessonFilters {
  readonly keyword?: string;
  readonly category?: IssueCategory;
  readonly page?: number;
}

export interface IssueLesson {
  readonly issue_id: string;
  readonly issue_no: string;
  readonly title: string;
  readonly description: string;
  readonly category: IssueCategory;
  readonly equipment?: string;
  readonly station?: string;
  readonly alarm_code?: string;
  readonly project_id: string;
  readonly project_no: string;
  readonly project_name: string;
  readonly closed_at?: ISODateTime;
  readonly root_cause?: string;
  readonly solution?: string;
  readonly verification_result: string;
}

export type IssueLessonsResponse = ApiSuccess<readonly IssueLesson[], PageMeta>;

export interface AcceptanceArchiveFilters {
  readonly keyword?: string;
  readonly page?: number;
}

export interface MilestoneAcceptance {
  readonly stage_id: string;
  readonly stage_name: string;
  readonly project_id: string;
  readonly project_no: string;
  readonly project_name: string;
  readonly completed_at?: ISODateTime;
  readonly owner_name?: string;
  readonly acceptance_evidence: string;
}

export type AcceptanceArchiveResponse = ApiSuccess<
  readonly MilestoneAcceptance[],
  PageMeta
>;

export interface DashboardAtRiskStage {
  readonly id: string;
  readonly name: string;
  readonly project_id: string;
  readonly project_no: string;
  readonly project_name: string;
  readonly planned_end_on?: ISODate;
  readonly expected_end_on?: ISODate;
  readonly owner_display_name?: string;
  readonly blocker?: string;
  readonly reason: 'BLOCKED' | 'OVERDUE' | 'FORECAST_SLIP';
}

export interface DashboardWorkflowAttention {
  readonly overdue_high_risk_issue_total: number;
  readonly awaiting_verification_total: number;
  readonly at_risk_stage_total: number;
  readonly at_risk_stages: readonly DashboardAtRiskStage[];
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
  readonly project_status_counts: Readonly<Record<ProjectStatus, number>>;
  readonly issue_status_counts: Readonly<Record<IssueStatus, number>>;
  readonly report_activity: readonly {
    readonly business_date: ISODate;
    readonly report_total: number;
  }[];
  readonly risk_projects: readonly ProjectSummary[];
  readonly workflow_attention?: DashboardWorkflowAttention;
}

export type DashboardResponse = ApiSuccess<DashboardSummary>;

export type * from './engineer-reporting';
