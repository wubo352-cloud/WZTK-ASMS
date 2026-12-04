import type {
  DailyReportSummary,
  IssueAssignmentRequest,
  IssueCategory,
  IssueDetail,
  IssueHistoryEvent,
  IssueStatus,
  IssueSummary,
  IssueTransitionRequest,
  PermissionCode,
  ProjectDetail,
  ProjectSummary,
  RiskLevel,
  UserSummary,
} from '@wztk/contracts';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';

import {
  addReportIssue,
  assignIssue,
  createIssue,
  errorMessage,
  fetchIssueDetail,
  fetchIssueHistory,
  fetchIssues,
  fetchProject,
  fetchProjects,
  fetchReports,
  login,
  logout,
  observeSessionExpiry,
  restoreSession,
  transitionIssue,
} from '../shared/api/client';
import { AssignmentReminderLink } from './AssignmentReminderLink';
import { DailyReportForm } from './DailyReportForm';
import { DashboardPage } from './DashboardPage';
import { EngineerReporting } from './EngineerReporting';
import { FieldFollowupPage, IssueLessonsPage } from './FieldFollowupPages';
import { IssueAssignmentForm } from './IssueAssignmentForm';
import { IssueAttachments } from './IssueAttachments';
import { issueCategories } from './issue-labels';
import { IssueRegister } from './IssueRegister';
import { PeopleManagement } from './PeopleManagement';
import { positionLabels } from './personnel-labels';
import {
  CreateProjectPage,
  ProjectManagement,
  ProjectMilestones,
} from './ProjectManagement';
import { createRequestId } from './request-id';

type SessionState =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'signed-in'; user: UserSummary };

export function TrialApp() {
  const [session, setSession] = useState<SessionState>({ kind: 'loading' });

  useEffect(() => {
    const unsubscribe = observeSessionExpiry(() =>
      setSession({ kind: 'signed-out' }),
    );
    restoreSession()
      .then((user) => setSession({ kind: 'signed-in', user }))
      .catch(() => setSession({ kind: 'signed-out' }));
    return unsubscribe;
  }, []);

  if (session.kind === 'loading') {
    return <div className="center-state">正在恢复本地会话…</div>;
  }
  if (session.kind === 'signed-out') {
    return (
      <LoginPage
        onSignedIn={(user) => setSession({ kind: 'signed-in', user })}
      />
    );
  }

  return (
    <AuthenticatedShell
      user={session.user}
      onSignedOut={() => setSession({ kind: 'signed-out' })}
    />
  );
}

function LoginPage({
  onSignedIn,
}: {
  onSignedIn: (user: UserSummary) => void;
}) {
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      onSignedIn(await login(loginName, password));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-layout">
      <section className="login-intro">
        <span className="local-data-badge">仅限本地试用数据</span>
        <p className="eyebrow">WZTK AFTER SERVICE MANAGEMENT SYSTEM</p>
        <h1>售后项目进展，一屏掌握</h1>
        <p>
          这是首个本地浏览器试用切片。所有演示客户、项目与账号均为虚构数据。
        </p>
        <div className="login-role-list">
          <span>手机友好</span>
          <span>项目范围隔离</span>
          <span>问题闭环</span>
        </div>
      </section>
      <section className="login-panel" aria-label="登录">
        <div className="brand-lockup">
          <span>W</span>
          <div>
            <strong>WZTK-ASMS</strong>
            <small>本地试用</small>
          </div>
        </div>
        <h2>登录工作台</h2>
        <p className="muted">请输入试用账号的登录名或工号。</p>
        <form onSubmit={(event) => void submit(event)} className="stack-form">
          <label>
            登录名
            <input
              value={loginName}
              onChange={(event) => setLoginName(event.target.value)}
              autoComplete="username"
              required
            />
          </label>
          <label>
            密码
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button disabled={submitting}>
            {submitting ? '正在登录…' : '进入本地工作台'}
          </button>
        </form>
      </section>
    </main>
  );
}

function hasPermission(
  user: UserSummary,
  permission: PermissionCode,
  legacy = true,
) {
  return user.permission_codes?.includes(permission) ?? legacy;
}

function AuthenticatedShell({
  user,
  onSignedOut,
}: {
  user: UserSummary;
  onSignedOut: () => void;
}) {
  const navigate = useNavigate();
  const [remindersVersion, setRemindersVersion] = useState(0);
  const canViewDashboard = hasPermission(
    user,
    'dashboard.read',
    user.role_code !== 'ENGINEER',
  );
  const canViewProjects = hasPermission(user, 'project.read');
  const canViewIssues = hasPermission(user, 'issue.read');
  const canViewReports =
    hasPermission(user, 'daily-report.read') &&
    hasPermission(user, 'daily-report.export');
  const canManagePeople = user.role_code === 'SYSTEM_ADMIN';
  const canSeeReminders =
    canViewIssues &&
    [
      'SYSTEM_ADMIN',
      'PROJECT_MANAGER',
      'AFTER_SALES_SUPERVISOR',
      'ENGINEER',
    ].includes(user.role_code);
  const canCreateProject =
    user.project_scope !== 'ASSIGNED' &&
    hasPermission(user, 'project.manage') &&
    ['SYSTEM_ADMIN', 'AFTER_SALES_SUPERVISOR'].includes(user.role_code);
  const homePath = canViewDashboard
    ? '/dashboard'
    : canViewProjects
      ? '/projects'
      : canViewIssues
        ? '/issues'
        : canViewReports
          ? '/engineer-reporting'
          : canManagePeople
            ? '/people'
            : undefined;
  const defaultPage = homePath ? (
    <Navigate to={homePath} replace />
  ) : (
    <div className="empty-state">
      该账号暂未开通业务访问，请联系系统管理员。
    </div>
  );
  async function signOut() {
    try {
      await logout();
    } catch {
      // Local UI still clears its access token when the API is unavailable.
    }
    onSignedOut();
    navigate('/');
  }

  return (
    <div className="workspace-shell">
      <header className="topbar">
        <Link to={homePath ?? '/'} className="brand-link">
          <span>W</span>
          <div>
            <strong>WZTK-ASMS</strong>
            <small>本地试用</small>
          </div>
        </Link>
        <span className="local-data-badge">仅限本地试用数据</span>
        <div className="user-box">
          <div>
            <strong>{user.display_name}</strong>
            <small>
              {user.position_code
                ? positionLabels[user.position_code]
                : roleLabel(user.role_code)}
            </small>
          </div>
          <button className="button-secondary" onClick={() => void signOut()}>
            退出
          </button>
        </div>
      </header>
      <nav className="main-nav" aria-label="主导航">
        {canViewDashboard && <NavLink to="/dashboard">首页</NavLink>}
        {canViewProjects && <NavLink to="/projects">项目</NavLink>}
        {canViewIssues && <NavLink to="/issues">问题台账</NavLink>}
        {canSeeReminders && (
          <AssignmentReminderLink refreshKey={remindersVersion} />
        )}
        {canViewIssues && canViewProjects && (
          <NavLink to="/lessons">复盘与验收</NavLink>
        )}
        {canViewReports && (
          <NavLink to="/engineer-reporting">日报与 KPI</NavLink>
        )}
        {canManagePeople && <NavLink to="/people">人员与权限</NavLink>}
      </nav>
      <main className="workspace-main">
        <Routes>
          <Route
            path="/projects"
            element={
              canViewProjects ? (
                <ProjectsPage canCreateProject={canCreateProject} />
              ) : (
                defaultPage
              )
            }
          />
          <Route
            path="/projects/new"
            element={
              canViewProjects && canCreateProject ? (
                <CreateProjectPage />
              ) : (
                defaultPage
              )
            }
          />
          <Route
            path="/projects/:projectId"
            element={
              canViewProjects ? <ProjectPage user={user} /> : defaultPage
            }
          />
          <Route
            path="/issues"
            element={
              canViewIssues ? <IssueRegister userId={user.id} /> : defaultPage
            }
          />
          <Route
            path="/follow-up"
            element={
              canSeeReminders ? (
                <FieldFollowupPage
                  onAssignmentRead={() =>
                    setRemindersVersion((value) => value + 1)
                  }
                />
              ) : (
                defaultPage
              )
            }
          />
          <Route
            path="/assigned-issues/:projectId/:issueId"
            element={
              canViewIssues ? <AssignedIssuePage user={user} /> : defaultPage
            }
          />
          <Route
            path="/lessons"
            element={
              canViewIssues && canViewProjects ? (
                <IssueLessonsPage />
              ) : (
                defaultPage
              )
            }
          />
          <Route
            path="/engineer-reporting"
            element={
              canViewReports ? (
                <EngineerReporting
                  canSubmit={
                    canViewProjects &&
                    hasPermission(
                      user,
                      'daily-report.create',
                      user.role_code !== 'EXECUTIVE_VIEWER',
                    )
                  }
                />
              ) : (
                defaultPage
              )
            }
          />
          <Route
            path="/people"
            element={canManagePeople ? <PeopleManagement /> : defaultPage}
          />
          <Route
            path="/dashboard"
            element={canViewDashboard ? <DashboardPage /> : defaultPage}
          />
          <Route path="*" element={defaultPage} />
        </Routes>
      </main>
    </div>
  );
}

function AssignedIssuePage({ user }: { user: UserSummary }) {
  const { projectId = '', issueId = '' } = useParams();
  return (
    <AssignedIssueWorkspace
      key={`${projectId}:${issueId}`}
      projectId={projectId}
      issueId={issueId}
      user={user}
    />
  );
}

function AssignedIssueWorkspace({
  projectId,
  issueId,
  user,
}: {
  projectId: string;
  issueId: string;
  user: UserSummary;
}) {
  const [detail, setDetail] = useState<IssueDetail>();
  const [error, setError] = useState('');
  const request = useRef<AbortController>(null);

  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const data = await fetchIssueDetail(
        projectId,
        issueId,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setDetail(data);
        setError('');
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        setDetail(undefined);
        setError(errorMessage(caught));
      }
    }
  }

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [projectId, issueId]);

  const canWork =
    detail?.issue.owner_id === user.id &&
    hasPermission(
      user,
      'issue.transition',
      user.role_code !== 'EXECUTIVE_VIEWER',
    );
  return (
    <>
      <Link className="back-link" to="/follow-up">
        ← 返回提醒
      </Link>
      {error && <ErrorBanner message={error} />}
      {!detail && !error && (
        <div className="center-state">正在读取分派问题…</div>
      )}
      {detail && (
        <>
          <div className="detail-heading">
            <div>
              <p className="eyebrow">
                {detail.project_no} · {detail.project_name}
              </p>
              <h1>分派问题</h1>
            </div>
            {detail.can_open_project && (
              <Link
                to={`/projects/${projectId}?issue=${issueId}#issue-${issueId}`}
              >
                在项目中查看
              </Link>
            )}
          </div>
          <IssueItem
            projectId={projectId}
            issue={detail.issue}
            user={user}
            canWrite={canWork}
            canManage={false}
            canAssign={false}
            canUpload={false}
            onChanged={() => void load()}
          />
        </>
      )}
    </>
  );
}

function ProjectsPage({ canCreateProject }: { canCreateProject: boolean }) {
  const [projects, setProjects] = useState<readonly ProjectSummary[]>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    fetchProjects()
      .then(setProjects)
      .catch((caught) => setError(errorMessage(caught)));
  }, []);
  const keyword = query.trim().toLowerCase();
  const filtered = projects?.filter(
    (project) =>
      (!status || project.status === status) &&
      `${project.project_no} ${project.name}`.toLowerCase().includes(keyword),
  );
  return (
    <>
      <PageHeading
        eyebrow="项目总览"
        title="我的项目"
        copy="列表已按当前账号的服务端数据范围过滤。"
      />
      {error && <ErrorBanner message={error} />}
      <div className="project-list-actions">
        <label>
          搜索项目
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="编号或名称"
          />
        </label>
        <label>
          状态筛选
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">全部</option>
            {['NORMAL', 'RISK', 'ABNORMAL', 'COMPLETED', 'ARCHIVED'].map(
              (value) => (
                <option key={value} value={value}>
                  {statusLabel(value)}
                </option>
              ),
            )}
          </select>
        </label>
        {canCreateProject && (
          <Link className="project-create-link" to="/projects/new">
            新建项目
          </Link>
        )}
      </div>
      <section className="project-grid" aria-label="项目列表">
        {filtered?.map((project) => (
          <Link
            className="project-card"
            key={project.id}
            to={`/projects/${project.id}`}
          >
            <div className="card-row">
              <span className="code-chip">{project.project_no}</span>
              <StatusBadge value={project.status} />
            </div>
            <h2>{project.name}</h2>
            <p>计划完成：{project.planned_end_on ?? '未设置'}</p>
            <div className="card-row">
              <RiskBadge value={project.risk_level} />
              <strong>查看详情 →</strong>
            </div>
          </Link>
        ))}
        {!error && !projects && <p role="status">正在读取项目…</p>}
        {projects?.length === 0 && <EmptyState text="暂无可访问项目" />}
        {!!projects?.length && filtered?.length === 0 && (
          <EmptyState text="没有符合筛选条件的项目" />
        )}
      </section>
    </>
  );
}

function ProjectPage({ user }: { user: UserSummary }) {
  const { projectId = '' } = useParams();
  return <ProjectWorkspace key={projectId} projectId={projectId} user={user} />;
}

function ProjectWorkspace({
  projectId,
  user,
}: {
  projectId: string;
  user: UserSummary;
}) {
  const [project, setProject] = useState<ProjectDetail>();
  const [reports, setReports] = useState<readonly DailyReportSummary[]>([]);
  const [issues, setIssues] = useState<readonly IssueSummary[]>([]);
  const [sourceReport, setSourceReport] = useState<DailyReportSummary>();
  const [error, setError] = useState('');
  const { hash, search } = useLocation();
  const canReadReports = hasPermission(user, 'daily-report.read');
  const canReadIssues = hasPermission(user, 'issue.read');
  const targetIssue = new URLSearchParams(search).get('issue');
  const targetId = hash.slice(1) || (targetIssue ? `issue-${targetIssue}` : '');
  const targetLoaded =
    issues.some(({ id }) => targetId === `issue-${id}`) ||
    reports.some(({ id }) => targetId === `report-${id}`) ||
    project?.stages.some(({ id }) => targetId === `stage-${id}`) ||
    false;

  async function reload() {
    try {
      const [detail, nextReports, nextIssues] = await Promise.all([
        fetchProject(projectId),
        canReadReports ? fetchReports(projectId) : [],
        canReadIssues ? fetchIssues(projectId) : [],
      ]);
      setProject(detail);
      setReports(nextReports);
      setIssues(nextIssues);
      setError('');
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }
  useEffect(() => {
    void reload();
  }, [projectId]);

  useEffect(() => {
    if (!targetLoaded) return;
    const target = document.getElementById(targetId);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'start' });
  }, [targetId, targetLoaded]);

  if (error && !project) return <ErrorBanner message={error} />;
  if (!project) return <div className="center-state">正在读取项目…</div>;
  const canWrite =
    ['SYSTEM_ADMIN', 'AFTER_SALES_SUPERVISOR', 'ENGINEER'].includes(
      user.role_code,
    ) ||
    (user.role_code === 'PROJECT_MANAGER' && project.manager_id === user.id);
  const canSubmitReport =
    canWrite && hasPermission(user, 'daily-report.create');
  const canCreateIssue = canWrite && hasPermission(user, 'issue.create');
  const canManage =
    canWrite &&
    user.role_code !== 'ENGINEER' &&
    hasPermission(user, 'project.manage');
  const canManageMembers =
    canWrite &&
    user.role_code !== 'ENGINEER' &&
    hasPermission(user, 'project-member.manage');
  const canManageIssues =
    user.role_code === 'AFTER_SALES_SUPERVISOR' ||
    (user.role_code === 'PROJECT_MANAGER' && project.manager_id === user.id);
  const owners = eligibleIssueOwners(project);

  return (
    <>
      <Link className="back-link" to="/projects">
        ← 返回项目列表
      </Link>
      <div className="detail-heading">
        <div>
          <p className="eyebrow">{project.project_no}</p>
          <h1>{project.name}</h1>
          <p>
            {project.customer.name} · 项目经理 {project.manager.display_name}
          </p>
        </div>
        <div>
          <StatusBadge value={project.status} />
          <RiskBadge value={project.risk_level} />
        </div>
      </div>
      {error && <ErrorBanner message={error} />}
      <section className="summary-strip">
        <Metric label="项目阶段" value={`${project.stages.length}`} />
        <Metric label="参与成员" value={`${project.members.length}`} />
        {canReadReports && <Metric label="日报" value={`${reports.length}`} />}
        {canReadIssues && (
          <Metric
            label="未关闭问题"
            value={`${issues.filter((item) => item.status !== 'CLOSED').length}`}
          />
        )}
      </section>
      {(canManage || canManageMembers) && (
        <ProjectManagement
          key={project.id}
          project={project}
          canManageProject={canManage}
          canManageMembers={canManageMembers}
          onChanged={reload}
        />
      )}
      <ProjectMilestones
        project={project}
        canManage={canManage}
        onChanged={reload}
      />
      <section className="content-grid">
        {(canReadReports || canSubmitReport) && (
          <div className="content-column">
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">日报</p>
                  <h2>现场进展</h2>
                </div>
              </div>
              {canSubmitReport && project.stages.length > 0 && (
                <DailyReportForm
                  key={`${project.id}:${user.id}`}
                  project={project}
                  userId={user.id}
                  lastReport={reports.find(
                    (report) => report.author_id === user.id,
                  )}
                  issues={issues}
                  onCreated={() => void reload()}
                  onStartIssue={canCreateIssue ? setSourceReport : undefined}
                />
              )}
              {canSubmitReport && project.stages.length === 0 && (
                <p>请先由项目负责人添加阶段。</p>
              )}
              <div className="item-list">
                {reports.map((report) => (
                  <article
                    className="list-item workflow-target"
                    id={`report-${report.id}`}
                    tabIndex={-1}
                    key={report.id}
                  >
                    <div className="card-row">
                      <strong>
                        {report.report_date} · {workLabel(report.work_type)}
                      </strong>
                      {report.progress_percent !== undefined && (
                        <span>{report.progress_percent}%</span>
                      )}
                    </div>
                    <small>
                      {[
                        report.author_display_name,
                        project.stages.find(
                          (stage) => stage.id === report.stage_id,
                        )?.name,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    <p>{report.content}</p>
                    <small>明日计划：{report.tomorrow_plan}</small>
                    {!!report.linked_issues?.length && (
                      <ul className="workflow-links" aria-label="关联问题">
                        {report.linked_issues.map((issue) => (
                          <li key={issue.id}>
                            <Link
                              to={`?issue=${encodeURIComponent(issue.id)}#issue-${issue.id}`}
                            >
                              {issue.issue_no} · {issue.title}
                            </Link>
                            {' · '}
                            {statusLabel(issue.status)}
                          </li>
                        ))}
                      </ul>
                    )}
                    {canSubmitReport &&
                      canReadIssues &&
                      (report.author_id === user.id ||
                        user.role_code !== 'ENGINEER') && (
                        <ReportIssueActions
                          projectId={project.id}
                          report={report}
                          issues={issues}
                          onUpdated={(updated) =>
                            setReports((current) =>
                              current.map((item) =>
                                item.id === updated.id ? updated : item,
                              ),
                            )
                          }
                          onStartIssue={
                            canCreateIssue
                              ? () => setSourceReport(report)
                              : undefined
                          }
                        />
                      )}
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}
        {(canReadIssues || canCreateIssue) && (
          <div className="content-column">
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">问题</p>
                  <h2>闭环跟踪</h2>
                </div>
                {canReadIssues && (
                  <Link
                    to={`/issues?project=${encodeURIComponent(project.id)}`}
                  >
                    查看本项目台账
                  </Link>
                )}
              </div>
              {canCreateIssue && (
                <IssueForm
                  key={sourceReport?.id ?? 'new'}
                  project={project}
                  owners={owners}
                  report={sourceReport}
                  onCancelSource={() => setSourceReport(undefined)}
                  onCreated={() => {
                    setSourceReport(undefined);
                    void reload();
                  }}
                />
              )}
              <div className="item-list">
                {issues.map((issue) => (
                  <IssueItem
                    key={issue.id}
                    projectId={project.id}
                    issue={issue}
                    user={user}
                    canWrite={
                      canWrite && hasPermission(user, 'issue.transition')
                    }
                    canManage={
                      canManageIssues && hasPermission(user, 'issue.transition')
                    }
                    canUpload={canCreateIssue}
                    owners={owners}
                    reports={reports.filter((report) =>
                      report.linked_issues?.some(({ id }) => id === issue.id),
                    )}
                    onChanged={() => void reload()}
                  />
                ))}
              </div>
            </section>
          </div>
        )}
      </section>
    </>
  );
}

const shanghaiDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function eligibleIssueOwners(project: ProjectDetail) {
  const today = shanghaiDate.format(new Date());
  return project.members.filter(
    (member) =>
      (!member.account_status || member.account_status === 'ACTIVE') &&
      member.joined_on <= today &&
      (!member.left_on || member.left_on >= today),
  );
}

function ReportIssueActions({
  projectId,
  report,
  issues,
  onUpdated,
  onStartIssue,
}: {
  projectId: string;
  report: DailyReportSummary;
  issues: readonly IssueSummary[];
  onUpdated: (report: DailyReportSummary) => void;
  onStartIssue?: (() => void) | undefined;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const choices = issues.filter(
    (issue) => !report.linked_issues?.some(({ id }) => id === issue.id),
  );

  async function linkIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const issueId = String(
      new FormData(event.currentTarget).get('linked_issue') ?? '',
    );
    if (!issueId || saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      onUpdated(await addReportIssue(projectId, report.id, issueId));
      setMessage('问题已关联。');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="workflow-actions">
      <summary>管理关联问题</summary>
      {choices.length > 0 && (
        <form
          className="stack-form compact-form"
          onSubmit={(event) => void linkIssue(event)}
        >
          <label>
            关联已有问题
            <select name="linked_issue" defaultValue="" required>
              <option value="" disabled>
                选择本项目的问题
              </option>
              {choices.map((issue) => (
                <option key={issue.id} value={issue.id}>
                  {issue.issue_no} · {issue.title}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={saving}>
            {saving ? '正在关联…' : '确认关联'}
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {onStartIssue && (
        <button
          type="button"
          className="button-secondary button-small"
          onClick={onStartIssue}
        >
          从这份日报新建问题
        </button>
      )}
    </details>
  );
}

function useRequestIds() {
  const ids = useRef(new Map<string, string>());
  return {
    forPayload(payload: object) {
      const key = JSON.stringify(payload);
      const existing = ids.current.get(key);
      if (existing) return existing;
      const created = createRequestId();
      ids.current.set(key, created);
      return created;
    },
    complete() {
      ids.current.clear();
    },
  };
}

function IssueForm({
  project,
  owners,
  report,
  onCancelSource,
  onCreated,
}: {
  project: ProjectDetail;
  owners: ReturnType<typeof eligibleIssueOwners>;
  report?: DailyReportSummary;
  onCancelSource: () => void;
  onCreated: () => void;
}) {
  const [error, setError] = useState('');
  const [open, setOpen] = useState(!!report);
  const [submitting, setSubmitting] = useState(false);
  const requestIds = useRequestIds();
  const titleInput = useRef<HTMLInputElement>(null);
  const sourceStage = project.stages.find(({ id }) => id === report?.stage_id);
  useEffect(() => {
    if (report) titleInput.current?.focus();
  }, [report]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const occurredAt = String(data.get('discovered_at') ?? '');
    const discoveredAt = occurredAt
      ? new Date(`${occurredAt}+08:00`)
      : undefined;
    if (discoveredAt && !Number.isFinite(discoveredAt.valueOf())) {
      setError('请填写有效的发生时间。');
      return;
    }
    const payload = {
      project_id: project.id,
      ...(report ? { daily_report_id: report.id } : {}),
      owner_id: String(data.get('owner_id') ?? '') || undefined,
      title: String(data.get('title')).trim(),
      description: String(data.get('description')).trim(),
      equipment: String(data.get('equipment') ?? '').trim() || undefined,
      station: String(data.get('station') ?? '').trim() || undefined,
      alarm_code: String(data.get('alarm_code') ?? '').trim() || undefined,
      discovered_at: discoveredAt?.toISOString(),
      category: String(data.get('category')) as IssueCategory,
      risk_level: String(data.get('risk_level')) as RiskLevel,
      due_on: String(data.get('due_on')) || undefined,
    };
    setSubmitting(true);
    setError('');
    try {
      await createIssue(project.id, {
        ...payload,
        client_request_id: requestIds.forPayload(payload),
      });
      requestIds.complete();
      form.reset();
      setOpen(false);
      onCreated();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div className="inline-create">
      <button
        className="button-secondary"
        disabled={submitting}
        onClick={() => {
          if (report) onCancelSource();
          else setOpen(!open);
        }}
      >
        {open ? '取消' : '+ 新建问题'}
      </button>
      {open && (
        <form
          className="stack-form compact-form"
          onSubmit={(event) => void submit(event)}
        >
          {report && (
            <p className="workflow-note">
              关联日报 {report.report_date}
              {sourceStage && ` · ${sourceStage.name}`}
              。提交后可从日报查看此问题。
            </p>
          )}
          <label>
            问题标题
            <input ref={titleInput} name="title" maxLength={160} required />
          </label>
          <label>
            类别
            <select name="category">
              {Object.entries(issueCategories).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            风险
            <select name="risk_level" defaultValue="MEDIUM">
              <option value="CRITICAL">严重</option>
              <option value="MEDIUM">中</option>
              <option value="HIGH">高</option>
              <option value="LOW">低</option>
              <option value="NONE">无</option>
            </select>
          </label>
          <label>
            问题描述
            <textarea
              name="description"
              rows={3}
              maxLength={10000}
              defaultValue={report?.content}
              required
            />
          </label>
          <label>
            设备名称或编号
            <input name="equipment" maxLength={120} />
          </label>
          <label>
            工位
            <input name="station" maxLength={120} />
          </label>
          <label>
            报警码
            <input name="alarm_code" maxLength={80} />
          </label>
          <label>
            实际发生时间（北京时间，选填）
            <input
              type="datetime-local"
              name="discovered_at"
              max={new Date(Date.now() + 8 * 60 * 60 * 1000)
                .toISOString()
                .slice(0, 16)}
            />
          </label>
          {owners.length > 0 && (
            <label>
              负责人
              <select name="owner_id" defaultValue="">
                <option value="">暂不指定</option>
                {owners.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.display_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            计划处理日期
            <input type="date" name="due_on" />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button disabled={submitting}>
            {submitting ? '正在提交…' : '提交问题'}
          </button>
        </form>
      )}
    </div>
  );
}

function IssueItem({
  projectId,
  issue,
  user,
  canWrite,
  canManage,
  canAssign = canManage,
  canUpload,
  owners = [],
  reports = [],
  onChanged,
}: {
  projectId: string;
  issue: IssueSummary;
  user: UserSummary;
  canWrite: boolean;
  canManage: boolean;
  canAssign?: boolean;
  canUpload: boolean;
  owners?: readonly ProjectDetail['members'][number][];
  reports?: readonly DailyReportSummary[];
  onChanged: () => void;
}) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [action, setAction] = useState<'advance' | 'reject' | 'assign'>();
  const isClosed = issue.status === 'CLOSED';
  const canReopen =
    isClosed &&
    canWrite &&
    user.role_code === 'AFTER_SALES_SUPERVISOR' &&
    hasPermission(user, 'issue.reopen');
  const next = canReopen ? 'OPEN' : nextStatus(issue.status);
  const canRecordHandling = next === 'RESOLVING' || next === 'VERIFYING';
  const needsForm = next === 'CLOSED' || canReopen || canRecordHandling;
  const owner = owners.find((member) => member.user_id === issue.owner_id);
  const assignmentNeeded =
    issue.status === 'ANALYZING' &&
    (!issue.owner_id || !issue.due_on || !issue.next_step);
  const canAdvance =
    canWrite &&
    !assignmentNeeded &&
    (next !== 'CLOSED' || (canManage && hasPermission(user, 'issue.close')));

  async function changeIssue(operation: () => Promise<IssueSummary>) {
    setSubmitting(true);
    setError('');
    try {
      await operation();
      setAction(undefined);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      // Also reload the version after a conflict or an interrupted response.
      onChanged();
      setSubmitting(false);
    }
  }

  function advance(
    toStatus: IssueStatus,
    notes: Pick<
      IssueTransitionRequest,
      'root_cause' | 'solution' | 'verification_result' | 'reopen_reason'
    > = {},
  ) {
    return changeIssue(() =>
      transitionIssue(projectId, issue.id, {
        to_status: toStatus,
        version: issue.version,
        ...notes,
      }),
    );
  }

  function submitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!next) return;
    const fields = new FormData(event.currentTarget);
    if (action === 'advance' && canRecordHandling) {
      const rootCause = String(fields.get('root_cause') ?? '').trim();
      const solution = String(fields.get('solution') ?? '').trim();
      void advance(next, {
        ...(rootCause ? { root_cause: rootCause } : {}),
        ...(solution ? { solution } : {}),
      });
      return;
    }
    const reason = String(fields.get('decision') ?? '').trim();
    if (!reason) {
      setError(canReopen ? '请填写重开原因。' : '请填写复测结果。');
      return;
    }
    void advance(
      action === 'reject' ? 'RESOLVING' : next,
      canReopen ? { reopen_reason: reason } : { verification_result: reason },
    );
  }

  function submitAssignment(details: Omit<IssueAssignmentRequest, 'version'>) {
    void changeIssue(() =>
      assignIssue(projectId, issue.id, {
        ...details,
        version: issue.version,
      }),
    );
  }

  function cancelAction() {
    setAction(undefined);
    setError('');
  }

  return (
    <article
      className="list-item workflow-target"
      id={`issue-${issue.id}`}
      tabIndex={-1}
    >
      <div className="card-row">
        <span className="code-chip">{issue.issue_no}</span>
        <StatusBadge value={issue.status} />
      </div>
      <h3>{issue.title}</h3>
      <p>{issue.description}</p>
      {issue.equipment && <p>设备 · {issue.equipment}</p>}
      {issue.station && <p>工位 · {issue.station}</p>}
      {issue.alarm_code && <p>报警码 · {issue.alarm_code}</p>}
      {issue.discovered_at && (
        <p>
          发现时间 ·{' '}
          <time dateTime={issue.discovered_at}>
            {workflowHistoryTime.format(new Date(issue.discovered_at))}
          </time>
        </p>
      )}
      <p>
        负责人 ·{' '}
        {issue.owner_name ??
          owner?.display_name ??
          (issue.owner_id ? '已分派' : '未分派')}
      </p>
      {issue.due_on && <p>计划处理日期 · {issue.due_on}</p>}
      {issue.next_step && <p>下一步 · {issue.next_step}</p>}
      {isClosed && issue.verification_result && (
        <p>验证结果 · {issue.verification_result}</p>
      )}
      {!isClosed && issue.latest_event?.action === 'VERIFY_FAILED' && (
        <p className="workflow-note">
          复测未通过 · {issue.latest_event.verification_result}
        </p>
      )}
      {reports.length > 0 && (
        <ul aria-label="关联日报" className="workflow-links">
          {reports.map((report) => (
            <li key={report.id}>
              <Link to={`#report-${report.id}`}>
                {report.report_date} 日报
                {report.author_display_name &&
                  ` · ${report.author_display_name}`}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="card-row">
        <RiskBadge value={issue.risk_level} />
        {next && canAdvance && !action && (
          <button
            type="button"
            className="button-small"
            disabled={submitting}
            onClick={() => {
              if (needsForm) setAction('advance');
              else void advance(next);
            }}
          >
            {canReopen ? '重新打开' : `流转至 ${statusLabel(next)}`}
          </button>
        )}
        {next === 'CLOSED' && canWrite && !canManage && (
          <small>仅项目经理或售后主管可确认复测与结案</small>
        )}
      </div>
      {assignmentNeeded && canWrite && (
        <p className="workflow-note">
          分派负责人、计划处理日期和下一步后可进入处理。
        </p>
      )}
      {(canAssign || (canManage && issue.status === 'VERIFYING')) &&
        !isClosed &&
        !action && (
          <div className="workflow-toolbar">
            {canAssign && (
              <button
                type="button"
                className="button-secondary button-small"
                disabled={submitting}
                onClick={() => setAction('assign')}
              >
                {issue.owner_id && issue.next_step
                  ? '改派或调整计划'
                  : '分派问题'}
              </button>
            )}
            {canManage && issue.status === 'VERIFYING' && (
              <button
                type="button"
                className="button-secondary button-small"
                disabled={submitting}
                onClick={() => setAction('reject')}
              >
                复测未通过，退回处理
              </button>
            )}
          </div>
        )}
      {action === 'assign' && canAssign && !isClosed && (
        <IssueAssignmentForm
          issue={issue}
          projectId={projectId}
          submitting={submitting}
          onAssign={submitAssignment}
          onCancel={cancelAction}
        />
      )}
      {((action === 'advance' && canAdvance && needsForm) ||
        (action === 'reject' && canManage && issue.status === 'VERIFYING')) && (
        <form className="stack-form compact-form" onSubmit={submitDecision}>
          {action === 'advance' && canRecordHandling ? (
            <>
              <label>
                原因分析
                <textarea
                  name="root_cause"
                  rows={2}
                  maxLength={10000}
                  defaultValue={issue.root_cause}
                />
              </label>
              <label>
                改善措施
                <textarea
                  name="solution"
                  rows={2}
                  maxLength={10000}
                  defaultValue={issue.solution}
                />
              </label>
            </>
          ) : (
            <label>
              {action === 'reject'
                ? '复测条件与失败结果'
                : canReopen
                  ? '重开原因'
                  : '验证结果'}
              <textarea
                name="decision"
                rows={3}
                maxLength={canReopen ? 1000 : 10000}
                required
              />
            </label>
          )}
          <button disabled={submitting}>
            {action === 'reject'
              ? '确认退回处理'
              : canRecordHandling
                ? '确认流转'
                : canReopen
                  ? '确认重开'
                  : '确认关闭'}
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={submitting}
            onClick={cancelAction}
          >
            取消
          </button>
        </form>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <IssueHistory
        projectId={projectId}
        issueId={issue.id}
        version={issue.version}
      />
      <IssueAttachments
        projectId={projectId}
        issueId={issue.id}
        canUpload={canUpload}
      />
    </article>
  );
}

const workflowHistoryLabels: Record<IssueHistoryEvent['action'], string> = {
  CREATE: '登记问题',
  ASSIGN: '分派或调整计划',
  TRANSITION: '状态流转',
  VERIFY_FAILED: '复测未通过',
  CLOSE: '验证通过并结案',
  REOPEN: '重新打开',
};

const workflowHistoryTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'short',
});

function IssueHistory({
  projectId,
  issueId,
  version,
}: {
  projectId: string;
  issueId: string;
  version: number;
}) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<readonly IssueHistoryEvent[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchIssueHistory(projectId, issueId)
      .then((history) => {
        if (active) {
          setEvents(history);
          setError('');
        }
      })
      .catch((caught: unknown) => {
        if (active) setError(errorMessage(caught));
      });
    return () => {
      active = false;
    };
  }, [open, projectId, issueId, version]);

  return (
    <details
      className="workflow-actions"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>处理历史</summary>
      {error && <p role="alert">{error}</p>}
      {!events && !error && <p role="status">正在读取处理历史…</p>}
      {events?.length === 0 && <p>暂无处理记录。</p>}
      {!!events?.length && (
        <ol className="workflow-links">
          {events.map((event) => (
            <li key={event.id}>
              <div>
                <strong>{workflowHistoryLabels[event.action]}</strong> ·{' '}
                {event.actor_name}
              </div>
              <time dateTime={event.created_at}>
                {workflowHistoryTime.format(new Date(event.created_at))}
              </time>
              {event.from_status && event.to_status && (
                <p>
                  {statusLabel(event.from_status)} →{' '}
                  {statusLabel(event.to_status)}
                </p>
              )}
              {(event.verification_result || event.comment) && (
                <p>{event.verification_result || event.comment}</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

function PageHeading({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: string;
  copy: string;
}) {
  return (
    <header className="page-title">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p>{copy}</p>
    </header>
  );
}
function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="error-banner" role="alert">
      <strong>无法完成请求</strong>
      <span>{message}</span>
    </div>
  );
}
function EmptyState({ text }: { text: string }) {
  return <div className="empty-state">{text}</div>;
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <article className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}
function StatusBadge({ value }: { value: string }) {
  return (
    <span className={`status-badge status-${value.toLowerCase()}`}>
      {statusLabel(value)}
    </span>
  );
}
function RiskBadge({ value }: { value: string }) {
  return (
    <span className={`risk-badge risk-${value.toLowerCase()}`}>
      风险 {riskLabel(value)}
    </span>
  );
}
function nextStatus(value: IssueStatus): IssueStatus | undefined {
  return (
    {
      OPEN: 'ANALYZING',
      ANALYZING: 'RESOLVING',
      RESOLVING: 'VERIFYING',
      VERIFYING: 'CLOSED',
      CLOSED: undefined,
    } as const
  )[value];
}
function statusLabel(value: string) {
  return (
    (
      {
        NORMAL: '正常',
        RISK: '风险',
        ABNORMAL: '异常',
        COMPLETED: '已完成',
        ARCHIVED: '已归档',
        OPEN: '待分析',
        ANALYZING: '分析中',
        RESOLVING: '处理中',
        VERIFYING: '待验证',
        CLOSED: '已关闭',
      } as Record<string, string>
    )[value] ?? value
  );
}
function riskLabel(value: string) {
  return (
    (
      {
        NONE: '无',
        LOW: '低',
        MEDIUM: '中',
        HIGH: '高',
        CRITICAL: '严重',
      } as Record<string, string>
    )[value] ?? value
  );
}
function workLabel(value: string) {
  return (
    (
      {
        ONSITE: '现场',
        REMOTE: '远程',
        TRAVEL: '出差',
        SUPPORT: '支持',
        OTHER: '其他',
      } as Record<string, string>
    )[value] ?? value
  );
}
function roleLabel(value: string) {
  return (
    (
      {
        SYSTEM_ADMIN: '系统管理员',
        EXECUTIVE_VIEWER: '公司高层',
        AFTER_SALES_SUPERVISOR: '售后主管',
        PROJECT_MANAGER: '项目经理',
        ENGINEER: '工程师',
      } as Record<string, string>
    )[value] ?? value
  );
}
