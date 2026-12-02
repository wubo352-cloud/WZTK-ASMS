import type {
  DailyReportSummary,
  DashboardSummary,
  IssueCategory,
  IssueStatus,
  IssueSummary,
  IssueTransitionRequest,
  ProjectDetail,
  ProjectSummary,
  ReportWorkType,
  RiskLevel,
  UserSummary,
} from '@wztk/contracts';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';

import {
  createIssue,
  createReport,
  errorMessage,
  fetchDashboard,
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
import { issueCategories } from './issue-labels';
import { IssueRegister } from './IssueRegister';
import { CreateProjectPage, ProjectManagement } from './ProjectManagement';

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

function AuthenticatedShell({
  user,
  onSignedOut,
}: {
  user: UserSummary;
  onSignedOut: () => void;
}) {
  const navigate = useNavigate();
  const canCreateProject = ['SYSTEM_ADMIN', 'AFTER_SALES_SUPERVISOR'].includes(
    user.role_code,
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
        <Link to="/projects" className="brand-link">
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
            <small>{roleLabel(user.role_code)}</small>
          </div>
          <button className="button-secondary" onClick={() => void signOut()}>
            退出
          </button>
        </div>
      </header>
      <nav className="main-nav" aria-label="主导航">
        <Link to="/projects">项目</Link>
        <Link to="/issues">问题台账</Link>
        {user.role_code !== 'ENGINEER' && (
          <Link to="/dashboard">Dashboard</Link>
        )}
      </nav>
      <main className="workspace-main">
        <Routes>
          <Route
            path="/projects"
            element={<ProjectsPage canCreateProject={canCreateProject} />}
          />
          <Route
            path="/projects/new"
            element={
              canCreateProject ? (
                <CreateProjectPage />
              ) : (
                <Navigate to="/projects" replace />
              )
            }
          />
          <Route
            path="/projects/:projectId"
            element={<ProjectPage user={user} />}
          />
          <Route path="/issues" element={<IssueRegister />} />
          <Route
            path="/dashboard"
            element={
              user.role_code === 'ENGINEER' ? (
                <Navigate to="/projects" replace />
              ) : (
                <DashboardPage />
              )
            }
          />
          <Route path="*" element={<Navigate to="/projects" replace />} />
        </Routes>
      </main>
    </div>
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
  const [error, setError] = useState('');

  async function reload() {
    try {
      const [detail, nextReports, nextIssues] = await Promise.all([
        fetchProject(projectId),
        fetchReports(projectId),
        fetchIssues(projectId),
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

  if (error && !project) return <ErrorBanner message={error} />;
  if (!project) return <div className="center-state">正在读取项目…</div>;
  const canWrite =
    ['SYSTEM_ADMIN', 'AFTER_SALES_SUPERVISOR', 'ENGINEER'].includes(
      user.role_code,
    ) ||
    (user.role_code === 'PROJECT_MANAGER' && project.manager_id === user.id);
  const canManage = canWrite && user.role_code !== 'ENGINEER';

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
        <Metric label="日报" value={`${reports.length}`} />
        <Metric
          label="未关闭问题"
          value={`${issues.filter((item) => item.status !== 'CLOSED').length}`}
        />
      </section>
      {canManage && (
        <ProjectManagement
          key={project.id}
          project={project}
          onChanged={reload}
        />
      )}
      <section className="content-grid">
        <div className="content-column">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">日报</p>
                <h2>现场进展</h2>
              </div>
            </div>
            {canWrite && project.stages.length > 0 && (
              <ReportForm project={project} onCreated={() => void reload()} />
            )}
            {canWrite && project.stages.length === 0 && (
              <p>请先由项目负责人添加阶段。</p>
            )}
            <div className="item-list">
              {reports.map((report) => (
                <article className="list-item" key={report.id}>
                  <div className="card-row">
                    <strong>
                      {report.report_date} · {workLabel(report.work_type)}
                    </strong>
                    <span>{report.progress_percent ?? '—'}%</span>
                  </div>
                  <p>{report.content}</p>
                  <small>明日计划：{report.tomorrow_plan}</small>
                </article>
              ))}
            </div>
          </section>
        </div>
        <div className="content-column">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">问题</p>
                <h2>闭环跟踪</h2>
              </div>
              <Link to={`/issues?project=${encodeURIComponent(project.id)}`}>
                查看本项目台账
              </Link>
            </div>
            {canWrite && (
              <IssueForm project={project} onCreated={() => void reload()} />
            )}
            <div className="item-list">
              {issues.map((issue) => (
                <IssueItem
                  key={issue.id}
                  projectId={project.id}
                  issue={issue}
                  user={user}
                  canWrite={canWrite}
                  onChanged={() => void reload()}
                />
              ))}
            </div>
          </section>
        </div>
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

function useRequestIds() {
  const ids = useRef(new Map<string, string>());
  return {
    forPayload(payload: object) {
      const key = JSON.stringify(payload);
      const existing = ids.current.get(key);
      if (existing) return existing;
      const created = crypto.randomUUID();
      ids.current.set(key, created);
      return created;
    },
    complete() {
      ids.current.clear();
    },
  };
}

function ReportForm({
  project,
  onCreated,
}: {
  project: ProjectDetail;
  onCreated: () => void;
}) {
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const requestIds = useRequestIds();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      project_id: project.id,
      stage_id: String(data.get('stage_id')),
      report_date: String(data.get('report_date')),
      work_type: String(data.get('work_type')) as ReportWorkType,
      content: String(data.get('content')).trim(),
      progress_percent: Number(data.get('progress_percent')),
      problem_flag: data.get('problem_flag') === 'on',
      tomorrow_plan: String(data.get('tomorrow_plan')).trim(),
    };
    setSubmitting(true);
    setError('');
    try {
      await createReport(project.id, {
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
        onClick={() => setOpen(!open)}
      >
        {open ? '取消' : '+ 新建日报'}
      </button>
      {open && (
        <form
          className="stack-form compact-form"
          onSubmit={(event) => void submit(event)}
        >
          <label>
            项目阶段
            <select name="stage_id" required>
              {project.stages.map((stage) => (
                <option value={stage.id} key={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            日期
            <input
              type="date"
              name="report_date"
              defaultValue={shanghaiDate.format(new Date())}
              required
            />
          </label>
          <label>
            工作类型
            <select name="work_type" defaultValue="ONSITE">
              {['ONSITE', 'REMOTE', 'TRAVEL', 'SUPPORT', 'OTHER'].map(
                (value) => (
                  <option key={value} value={value}>
                    {workLabel(value)}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            完成进度
            <input
              type="number"
              name="progress_percent"
              min="0"
              max="100"
              defaultValue="50"
              required
            />
          </label>
          <label>
            今日工作
            <textarea name="content" rows={3} required />
          </label>
          <label>
            明日计划
            <textarea name="tomorrow_plan" rows={2} required />
          </label>
          <label className="check-label">
            <input type="checkbox" name="problem_flag" /> 存在问题
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button disabled={submitting}>
            {submitting ? '正在提交…' : '提交日报'}
          </button>
        </form>
      )}
    </div>
  );
}

function IssueForm({
  project,
  onCreated,
}: {
  project: ProjectDetail;
  onCreated: () => void;
}) {
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const requestIds = useRequestIds();
  const today = shanghaiDate.format(new Date());
  const eligibleOwners = project.members.filter(
    (member) =>
      (!member.account_status || member.account_status === 'ACTIVE') &&
      member.joined_on <= today &&
      (!member.left_on || member.left_on >= today),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      project_id: project.id,
      owner_id: String(data.get('owner_id') ?? '') || undefined,
      title: String(data.get('title')).trim(),
      description: String(data.get('description')).trim(),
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
        onClick={() => setOpen(!open)}
      >
        {open ? '取消' : '+ 新建问题'}
      </button>
      {open && (
        <form
          className="stack-form compact-form"
          onSubmit={(event) => void submit(event)}
        >
          <label>
            问题标题
            <input name="title" maxLength={160} required />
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
            <textarea name="description" rows={3} maxLength={10000} required />
          </label>
          {eligibleOwners.length > 0 && (
            <label>
              负责人
              <select name="owner_id" defaultValue="">
                <option value="">暂不指定</option>
                {eligibleOwners.map((member) => (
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
  onChanged,
}: {
  projectId: string;
  issue: IssueSummary;
  user: UserSummary;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [decisionOpen, setDecisionOpen] = useState(false);
  const isClosed = issue.status === 'CLOSED';
  const canReopen = isClosed && user.role_code === 'AFTER_SALES_SUPERVISOR';
  const next = canReopen ? 'OPEN' : nextStatus(issue.status);
  const canClose = ['AFTER_SALES_SUPERVISOR', 'PROJECT_MANAGER'].includes(
    user.role_code,
  );
  const canRecordHandling = next === 'RESOLVING' || next === 'VERIFYING';
  const needsForm = next === 'CLOSED' || canReopen || canRecordHandling;
  async function advance(
    notes: Pick<
      IssueTransitionRequest,
      'root_cause' | 'solution' | 'verification_result' | 'reopen_reason'
    > = {},
  ) {
    if (!next) return;
    setSubmitting(true);
    setError('');
    try {
      await transitionIssue(projectId, issue.id, {
        to_status: next,
        version: issue.version,
        ...notes,
      });
      setDecisionOpen(false);
      onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
      // Recover the latest version after a conflict or an interrupted response.
      onChanged();
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <article className="list-item">
      <div className="card-row">
        <span className="code-chip">{issue.issue_no}</span>
        <StatusBadge value={issue.status} />
      </div>
      <h3>{issue.title}</h3>
      <p>{issue.description}</p>
      {issue.due_on && <p>计划处理日期 · {issue.due_on}</p>}
      {isClosed && issue.verification_result && (
        <p>验证结果 · {issue.verification_result}</p>
      )}
      <div className="card-row">
        <RiskBadge value={issue.risk_level} />
        {next &&
          canWrite &&
          (next !== 'CLOSED' || canClose) &&
          !decisionOpen && (
            <button
              className="button-small"
              disabled={submitting}
              onClick={() => {
                if (needsForm) setDecisionOpen(true);
                else void advance();
              }}
            >
              {canReopen ? '重新打开' : `流转至 ${statusLabel(next)}`}
            </button>
          )}
        {next === 'CLOSED' && canWrite && !canClose && (
          <small>仅项目经理或售后主管可最终关闭</small>
        )}
      </div>
      {canWrite &&
        decisionOpen &&
        needsForm &&
        (next !== 'CLOSED' || canClose) && (
          <form
            className="stack-form compact-form"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              const reason = String(fields.get('decision') ?? '').trim();
              if (!canRecordHandling && !reason) {
                setError(canReopen ? '请填写重开原因。' : '请填写验证结果。');
                return;
              }
              if (canRecordHandling) {
                const cause = String(fields.get('root_cause')).trim();
                const solution = String(fields.get('solution')).trim();
                void advance({
                  ...(cause ? { root_cause: cause } : {}),
                  ...(solution ? { solution } : {}),
                });
              } else {
                void advance(
                  canReopen
                    ? { reopen_reason: reason }
                    : { verification_result: reason },
                );
              }
            }}
          >
            {canRecordHandling ? (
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
                {canReopen ? '重开原因' : '验证结果'}
                <textarea
                  name="decision"
                  rows={3}
                  maxLength={canReopen ? 1000 : 10000}
                  required
                />
              </label>
            )}
            <button disabled={submitting}>
              {canRecordHandling
                ? '确认流转'
                : canReopen
                  ? '确认重开'
                  : '确认关闭'}
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={submitting}
              onClick={() => setDecisionOpen(false)}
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
    </article>
  );
}

function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary>();
  const [error, setError] = useState('');
  useEffect(() => {
    fetchDashboard()
      .then(setSummary)
      .catch((caught) => setError(errorMessage(caught)));
  }, []);
  if (error) return <ErrorBanner message={error} />;
  if (!summary) return <div className="center-state">正在汇总 Dashboard…</div>;
  return (
    <>
      <PageHeading
        eyebrow={`${summary.business_date} · Asia/Shanghai`}
        title="服务态势 Dashboard"
        copy="所有指标均按当前账号的服务端项目范围汇总。"
      />
      <section className="metric-grid">
        <Metric label="可见项目" value={`${summary.project_total}`} />
        <Metric
          label="风险项目"
          value={`${summary.risk_project_total + summary.abnormal_project_total}`}
        />
        <Metric label="今日日报" value={`${summary.today_report_total}`} />
        <Metric label="未关闭问题" value={`${summary.open_issue_total}`} />
        <Metric label="逾期任务" value={`${summary.overdue_task_total}`} />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">需要关注</p>
            <h2>风险项目</h2>
          </div>
        </div>
        <div className="project-grid compact-grid">
          {summary.risk_projects.map((project) => (
            <Link
              className="project-card"
              key={project.id}
              to={`/projects/${project.id}`}
            >
              <span className="code-chip">{project.project_no}</span>
              <h3>{project.name}</h3>
              <RiskBadge value={project.risk_level} />
            </Link>
          ))}
        </div>
      </section>
    </>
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
