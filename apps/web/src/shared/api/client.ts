import type {
  AcceptanceArchiveFilters,
  AcceptanceArchiveResponse,
  AccessTokenPayload,
  AddProjectStageRequest,
  CreateDailyReportRequest,
  CreateIssueRequest,
  CreateNamedProjectMemberRequest,
  CreateProjectCustomerRequest,
  CreateProjectRequest,
  CurrentUserResponse,
  DailyReportListResponse,
  DailyReportResponse,
  DashboardResponse,
  IssueAssignmentOptionsResponse,
  IssueAssignmentRequest,
  IssueAttachmentListResponse,
  IssueAttachmentResponse,
  IssueDetailResponse,
  IssueHistoryResponse,
  IssueLessonFilters,
  IssueLessonsResponse,
  IssueListResponse,
  IssueRegisterResponse,
  IssueReminderReadResponse,
  IssueRemindersResponse,
  IssueResponse,
  IssueTransitionRequest,
  IssueWeeklyReportResponse,
  LoginResponse,
  ProjectCreateOptionsResponse,
  ProjectCustomerResponse,
  ProjectDetailResponse,
  ProjectListResponse,
  ProjectMemberOptionsResponse,
  ProjectMemberResponse,
  ProjectStageListResponse,
  ProjectStageResponse,
  RefreshResponse,
  UpdateProjectStatusRequest,
  UpdateProjectStageRequest,
  UserSummary,
} from '@wztk/contracts';
import axios from 'axios';

export const api = axios.create({
  baseURL: '/api/v1',
  timeout: 10000,
  withCredentials: true,
});

let accessToken: string | undefined;
let accessExpiresAt = 0;
let activeRefresh: Promise<void> | undefined;
let signingOut = false;
const sessionEvents = new EventTarget();

api.interceptors.request.use(async (config) => {
  if (
    !config.url?.startsWith('/auth/') &&
    accessToken &&
    Date.now() >= accessExpiresAt - 15000 &&
    !signingOut
  ) {
    await refreshAccessToken();
  }
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

export function clearAccessToken(): void {
  accessToken = undefined;
  accessExpiresAt = 0;
}

export function observeSessionExpiry(onExpired: () => void): () => void {
  sessionEvents.addEventListener('expired', onExpired);
  return () => sessionEvents.removeEventListener('expired', onExpired);
}

function storeAccessToken(payload: AccessTokenPayload): void {
  accessToken = payload.access_token;
  accessExpiresAt = Date.now() + payload.expires_in * 1000;
}

function refreshAccessToken(): Promise<void> {
  activeRefresh ??= api
    .post<RefreshResponse>('/auth/refresh')
    .then(({ data }) => storeAccessToken(data.data))
    .catch((error: unknown) => {
      if (
        axios.isAxiosError(error) &&
        error.response?.status === 401 &&
        accessToken &&
        !signingOut
      ) {
        clearAccessToken();
        sessionEvents.dispatchEvent(new Event('expired'));
      }
      throw error;
    })
    .finally(() => {
      activeRefresh = undefined;
    });
  return activeRefresh;
}

export async function login(
  loginName: string,
  password: string,
): Promise<UserSummary> {
  const response = await api.post<LoginResponse>('/auth/login', {
    login_name: loginName,
    password,
  });
  storeAccessToken(response.data.data);
  return response.data.data.user;
}

export async function restoreSession(): Promise<UserSummary> {
  await refreshAccessToken();
  const user = await api.get<CurrentUserResponse>('/users/me');
  return user.data.data;
}

export async function logout(): Promise<void> {
  signingOut = true;
  try {
    await activeRefresh?.catch(() => undefined);
    await api.post('/auth/logout');
  } finally {
    clearAccessToken();
    signingOut = false;
  }
}

export async function fetchProjects() {
  return (await api.get<ProjectListResponse>('/projects')).data.data;
}

export async function fetchProject(projectId: string) {
  return (await api.get<ProjectDetailResponse>(`/projects/${projectId}`)).data
    .data;
}

export async function fetchProjectCreateOptions() {
  return (
    await api.get<ProjectCreateOptionsResponse>('/projects/create-options')
  ).data.data;
}

export async function createProject(body: CreateProjectRequest) {
  return (await api.post<ProjectDetailResponse>('/projects', body)).data.data;
}

export async function createProjectCustomer(
  body: CreateProjectCustomerRequest,
) {
  return (
    await api.post<ProjectCustomerResponse>('/projects/customer-options', body)
  ).data.data;
}

export async function fetchProjectMemberOptions(projectId: string) {
  return (
    await api.get<ProjectMemberOptionsResponse>(
      `/projects/${projectId}/member-options`,
    )
  ).data.data;
}

export async function addProjectMember(projectId: string, userId: string) {
  return (
    await api.put<ProjectMemberResponse>(
      `/projects/${projectId}/members/${userId}`,
    )
  ).data.data;
}

export async function addProjectMemberByName(
  projectId: string,
  body: CreateNamedProjectMemberRequest,
) {
  return (
    await api.post<ProjectMemberResponse>(
      `/projects/${projectId}/members/by-name`,
      body,
    )
  ).data.data;
}

export async function removeProjectMember(
  projectId: string,
  userId: string,
): Promise<void> {
  await api.delete(`/projects/${projectId}/members/${userId}`);
}

export async function addProjectStage(
  projectId: string,
  body: AddProjectStageRequest,
) {
  return (
    await api.post<ProjectStageResponse>(`/projects/${projectId}/stages`, body)
  ).data.data;
}

export async function updateProjectStatus(
  projectId: string,
  body: UpdateProjectStatusRequest,
) {
  return (
    await api.patch<ProjectDetailResponse>(`/projects/${projectId}`, body)
  ).data.data;
}

export async function fetchReports(projectId: string) {
  return (
    await api.get<DailyReportListResponse>(
      `/projects/${projectId}/daily-reports`,
    )
  ).data.data;
}

export async function createReport(
  projectId: string,
  body: CreateDailyReportRequest,
) {
  return (
    await api.post<DailyReportResponse>(
      `/projects/${projectId}/daily-reports`,
      body,
    )
  ).data.data;
}

export async function addReportIssue(
  projectId: string,
  reportId: string,
  issueId: string,
) {
  return (
    await api.put<DailyReportResponse>(
      `/projects/${projectId}/daily-reports/${reportId}/issues/${issueId}`,
    )
  ).data.data;
}

export async function fetchIssues(projectId: string) {
  return (await api.get<IssueListResponse>(`/projects/${projectId}/issues`))
    .data.data;
}

export async function fetchIssueRegister(signal?: AbortSignal) {
  return (await api.get<IssueRegisterResponse>('/issues/register', { signal }))
    .data.data;
}

export async function createIssue(projectId: string, body: CreateIssueRequest) {
  return (await api.post<IssueResponse>(`/projects/${projectId}/issues`, body))
    .data.data;
}

export async function assignIssue(
  projectId: string,
  issueId: string,
  body: IssueAssignmentRequest,
) {
  return (
    await api.patch<IssueResponse>(
      `/projects/${projectId}/issues/${issueId}/assignment`,
      body,
    )
  ).data.data;
}

export async function fetchIssueAssignmentOptions(
  projectId: string,
  issueId: string,
  signal?: AbortSignal,
) {
  return (
    await api.get<IssueAssignmentOptionsResponse>(
      `/projects/${projectId}/issues/${issueId}/assignment-options`,
      { signal },
    )
  ).data.data;
}

export async function fetchIssueDetail(
  projectId: string,
  issueId: string,
  signal?: AbortSignal,
) {
  return (
    await api.get<IssueDetailResponse>(
      `/projects/${projectId}/issues/${issueId}`,
      {
        signal,
      },
    )
  ).data.data;
}

export async function fetchIssueHistory(projectId: string, issueId: string) {
  return (
    await api.get<IssueHistoryResponse>(
      `/projects/${projectId}/issues/${issueId}/history`,
    )
  ).data.data;
}

export async function fetchIssueAttachments(
  projectId: string,
  issueId: string,
  signal?: AbortSignal,
) {
  return (
    await api.get<IssueAttachmentListResponse>(
      issueAttachmentsPath(projectId, issueId),
      {
        signal,
      },
    )
  ).data.data;
}

export async function uploadIssueAttachment(
  projectId: string,
  issueId: string,
  image: File,
  options?: {
    signal?: AbortSignal;
    onProgress?: (loaded: number, total?: number) => void;
  },
) {
  const body = new FormData();
  body.append('image', image);
  return (
    await api.post<IssueAttachmentResponse>(
      issueAttachmentsPath(projectId, issueId),
      body,
      {
        timeout: 240000,
        signal: options?.signal,
        ...(options?.onProgress && {
          onUploadProgress: (event) =>
            options.onProgress?.(event.loaded, event.total),
        }),
      },
    )
  ).data.data;
}

export async function fetchIssueAttachmentImage(
  projectId: string,
  issueId: string,
  attachmentId: string,
  signal?: AbortSignal,
) {
  return (
    await api.get<Blob>(
      `${issueAttachmentsPath(projectId, issueId)}/${encodeURIComponent(attachmentId)}/content`,
      { responseType: 'blob', signal, timeout: 30000 },
    )
  ).data;
}

function issueAttachmentsPath(projectId: string, issueId: string) {
  return `/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/attachments`;
}

export async function transitionIssue(
  projectId: string,
  issueId: string,
  body: IssueTransitionRequest,
) {
  return (
    await api.patch<IssueResponse>(
      `/projects/${projectId}/issues/${issueId}/transition`,
      body,
    )
  ).data.data;
}

export async function fetchDashboard(signal?: AbortSignal) {
  return (await api.get<DashboardResponse>('/dashboard', { signal })).data.data;
}

export async function fetchIssueWeeklyReport(
  start: string,
  end: string,
  signal?: AbortSignal,
) {
  return (
    await api.get<IssueWeeklyReportResponse>('/issues/weekly', {
      params: { start, end },
      signal,
    })
  ).data.data;
}

export async function updateProjectStage(
  projectId: string,
  stageId: string,
  body: UpdateProjectStageRequest,
) {
  return (
    await api.patch<ProjectStageResponse>(
      `/projects/${encodeURIComponent(projectId)}/stages/${encodeURIComponent(stageId)}`,
      body,
    )
  ).data.data;
}

export async function addCommissioningStages(projectId: string) {
  return (
    await api.post<ProjectStageListResponse>(
      `/projects/${encodeURIComponent(projectId)}/stages/templates/commissioning`,
    )
  ).data.data;
}

export async function fetchIssueReminders(signal?: AbortSignal) {
  return (
    await api.get<IssueRemindersResponse>('/field-followup/reminders', {
      signal,
    })
  ).data.data;
}

export async function markIssueReminderRead(id: string) {
  return (
    await api.patch<IssueReminderReadResponse>(
      `/field-followup/reminders/${encodeURIComponent(id)}/read`,
    )
  ).data.data;
}

export async function fetchIssueLessons(
  filters: IssueLessonFilters,
  signal?: AbortSignal,
) {
  return (
    await api.get<IssueLessonsResponse>('/field-followup/lessons', {
      params: filters,
      signal,
    })
  ).data;
}

export async function fetchAcceptanceArchive(
  filters: AcceptanceArchiveFilters,
  signal?: AbortSignal,
) {
  return (
    await api.get<AcceptanceArchiveResponse>('/field-followup/acceptance', {
      params: filters,
      signal,
    })
  ).data;
}

export function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const message = (
      error.response?.data as { error?: { message?: string } } | undefined
    )?.error?.message;
    return message ?? '请求失败，请检查本地 API 与数据库是否已启动。';
  }
  return '发生未知错误，请稍后重试。';
}
