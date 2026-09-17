import type {
  CreateDailyReportRequest,
  CreateIssueRequest,
  CurrentUserResponse,
  DailyReportListResponse,
  DailyReportResponse,
  DashboardResponse,
  IssueListResponse,
  IssueResponse,
  IssueTransitionRequest,
  LoginResponse,
  ProjectDetailResponse,
  ProjectListResponse,
  RefreshResponse,
  UserSummary,
} from '@wztk/contracts';
import axios from 'axios';

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 10000,
  withCredentials: true,
});

let accessToken: string | undefined;

api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

export function clearAccessToken(): void {
  accessToken = undefined;
}

export async function login(
  loginName: string,
  password: string,
): Promise<UserSummary> {
  const response = await api.post<LoginResponse>('/auth/login', {
    login_name: loginName,
    password,
  });
  accessToken = response.data.data.access_token;
  return response.data.data.user;
}

export async function restoreSession(): Promise<UserSummary> {
  const refresh = await api.post<RefreshResponse>('/auth/refresh');
  accessToken = refresh.data.data.access_token;
  const user = await api.get<CurrentUserResponse>('/users/me');
  return user.data.data;
}

export async function logout(): Promise<void> {
  try {
    await api.post('/auth/logout');
  } finally {
    clearAccessToken();
  }
}

export async function fetchProjects() {
  return (await api.get<ProjectListResponse>('/projects')).data.data;
}

export async function fetchProject(projectId: string) {
  return (await api.get<ProjectDetailResponse>(`/projects/${projectId}`)).data
    .data;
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

export async function fetchIssues(projectId: string) {
  return (await api.get<IssueListResponse>(`/projects/${projectId}/issues`))
    .data.data;
}

export async function createIssue(projectId: string, body: CreateIssueRequest) {
  return (await api.post<IssueResponse>(`/projects/${projectId}/issues`, body))
    .data.data;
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

export async function fetchDashboard() {
  return (await api.get<DashboardResponse>('/dashboard')).data.data;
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
