import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const origin = 'http://127.0.0.1:5173';
const launcher = fileURLToPath(
  new URL('./start-local-trial.mjs', import.meta.url),
);
const password = process.env.WZTK_TRIAL_SMOKE_PASSWORD;
const projectNo = `LOCAL-SMOKE-${randomUUID().slice(0, 8).toUpperCase()}`;
const namedMemberDisplay = `虚构验收成员 ${projectNo.slice(-8)}`;
const rootCause = '虚构原因：工位触发阈值设置偏低。';
const solution = '虚构措施：调整触发阈值并复测。';
const verificationResult = '模拟连续试运行通过，测试物料复核完成。';

async function request(path, status, { method = 'GET', session, body } = {}) {
  const headers = new Headers({ accept: 'application/json' });
  if (session?.accessToken)
    headers.set('authorization', `Bearer ${session.accessToken}`);
  if (session?.cookie) headers.set('cookie', session.cookie);
  if (body !== undefined) headers.set('content-type', 'application/json');

  const response = await fetch(`${origin}/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  const context = `${method} ${path}（请求编号 ${response.headers.get('x-request-id') ?? '未知'}）`;
  assert.equal(response.status, status, context);
  const nextCookie = response.headers.getSetCookie()[0]?.split(';')[0];
  if (session && nextCookie) session.cookie = nextCookie;
  if (status === 204 || status >= 400) {
    await response.body?.cancel();
    return undefined;
  }

  const payload = await response.json();
  return path === '/health' ? payload : payload.data;
}

async function login(loginName, role, sessions) {
  const session = {};
  const { user, access_token: accessToken } = await request(
    '/auth/login',
    200,
    {
      method: 'POST',
      session,
      body: { login_name: loginName, password },
    },
  );
  sessions.push(session);
  assert.equal(user.login_name, loginName);
  assert.equal(user.role_code, role);
  assert.ok(session.cookie && accessToken, '登录未返回所需会话');
  return Object.assign(session, { userId: user.id, accessToken });
}

async function withTrialApp(run) {
  // A ready signal from the child proves requests go to our own launched instance.
  const app = fork(launcher, [], {
    env: { ...process.env, WZTK_TRIAL_SMOKE_PASSWORD: '' },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const sessions = [];
  try {
    const [ready] = await Promise.race([
      once(app, 'message', { signal: AbortSignal.timeout(15000) }),
      once(app, 'exit').then(([code]) => {
        throw new Error(
          `试用应用启动失败，退出码 ${code}。请检查 MySQL 和端口 5173。`,
        );
      }),
    ]);
    assert.deepEqual(ready, { type: 'wztk-local-trial-ready', origin });
    return await run(sessions);
  } finally {
    try {
      const logouts = await Promise.allSettled(
        sessions.map((session) =>
          request('/auth/logout', 204, { method: 'POST', session }),
        ),
      );
      if (logouts.some((item) => item.status === 'rejected')) {
        console.warn('部分测试会话未能确认退出。');
      }
    } finally {
      if (app.exitCode === null && app.signalCode === null && app.pid) {
        const exit = once(app, 'exit');
        app.kill();
        await exit;
      }
    }
  }
}

async function runBusinessFlow(sessions) {
  assert.equal((await request('/health', 200)).status, 'ok');
  await request('/projects', 401);
  await request('/issues/register', 401);

  const supervisor = await login(
    'supervisor.local',
    'AFTER_SALES_SUPERVISOR',
    sessions,
  );
  const manager = await login('manager.local', 'PROJECT_MANAGER', sessions);
  const engineer = await login('engineer.local', 'ENGINEER', sessions);
  const executive = await login(
    'executive.local',
    'EXECUTIVE_VIEWER',
    sessions,
  );
  const refreshed = await request('/auth/refresh', 200, {
    method: 'POST',
    session: supervisor,
  });
  supervisor.accessToken = refreshed.access_token;
  assert.equal(
    (await request('/users/me', 200, { session: supervisor })).id,
    supervisor.userId,
  );

  const before = await request('/dashboard', 200, { session: supervisor });
  const options = await request('/projects/create-options', 200, {
    session: supervisor,
  });
  const seededCustomer = options.customers.find(
    (item) => item.customer_code === 'LOCAL-C001',
  );
  assert.ok(
    seededCustomer?.name.startsWith('本地示例客户'),
    '仅允许使用虚构客户执行试用写入',
  );
  assert.ok(
    options.managers.some((item) => item.id === manager.userId),
    '缺少试用项目经理选项',
  );
  const customer = await request('/projects/customer-options', 201, {
    method: 'POST',
    session: supervisor,
    body: { customer_code: projectNo, name: `虚构验收客户 ${projectNo}` },
  });
  assert.equal(customer.customer_code, projectNo);
  const newProject = {
    project_no: projectNo,
    name: `本地验收演练 ${projectNo}`,
    customer_id: customer.id,
    manager_id: manager.userId,
    initial_stage_name: '现场启动',
    description: '本机自动验收写入的虚构项目。',
  };
  await request('/projects', 403, {
    method: 'POST',
    session: executive,
    body: newProject,
  });
  const project = await request('/projects', 201, {
    method: 'POST',
    session: supervisor,
    body: newProject,
  });
  assert.equal(project.project_no, projectNo);
  assert.ok(project.members.some((item) => item.user_id === manager.userId));
  assert.ok(project.stages.some((item) => item.name === '现场启动'));
  console.log(`创建虚构验收项目 ${projectNo}`);

  const endpoint = `/projects/${project.id}`;
  await request(endpoint, 403, { session: engineer });
  const memberOptions = await request(`${endpoint}/member-options`, 200, {
    session: manager,
  });
  assert.ok(memberOptions.some((item) => item.id === engineer.userId));
  const memberUrl = `${endpoint}/members/${engineer.userId}`;
  const member = await request(memberUrl, 200, {
    method: 'PUT',
    session: manager,
  });
  assert.equal(member.user_id, engineer.userId);
  assert.equal(
    (await request(memberUrl, 200, { method: 'PUT', session: manager })).id,
    member.id,
  );
  await request(endpoint, 200, { session: engineer });
  await request(memberUrl, 204, { method: 'DELETE', session: manager });
  await request(endpoint, 403, { session: engineer });
  assert.equal(
    (await request(memberUrl, 200, { method: 'PUT', session: manager })).id,
    member.id,
  );
  const namedMemberUrl = `${endpoint}/members/by-name`;
  const namedMemberBody = { display_name: namedMemberDisplay };
  await request(namedMemberUrl, 403, {
    method: 'POST',
    session: engineer,
    body: namedMemberBody,
  });
  const namedMember = await request(namedMemberUrl, 201, {
    method: 'POST',
    session: manager,
    body: namedMemberBody,
  });
  assert.equal(namedMember.display_name, namedMemberDisplay);
  assert.equal(namedMember.account_status, 'DISABLED');
  await request(namedMemberUrl, 409, {
    method: 'POST',
    session: manager,
    body: namedMemberBody,
  });
  const stage = await request(`${endpoint}/stages`, 201, {
    method: 'POST',
    session: manager,
    body: { name: '设备联调' },
  });
  const accessible = await request(endpoint, 200, { session: engineer });
  assert.ok(accessible.stages.some((item) => item.id === stage.id));
  assert.equal(
    accessible.members.find((item) => item.id === namedMember.id)
      ?.account_status,
    'DISABLED',
  );

  await request(endpoint, 200, {
    method: 'PATCH',
    session: manager,
    body: { version: accessible.version, status: 'RISK', risk_level: 'HIGH' },
  });
  const reportUrl = `${endpoint}/daily-reports`;
  const reportBody = {
    project_id: project.id,
    stage_id: stage.id,
    report_date: before.business_date,
    work_type: 'ONSITE',
    content: '虚构验收日报，已完成设备检查和模拟联调。',
    progress_percent: 65,
    problem_flag: true,
    tomorrow_plan: '执行整改后的连续试运行。',
    client_request_id: randomUUID(),
  };
  const report = await request(reportUrl, 201, {
    method: 'POST',
    session: engineer,
    body: reportBody,
  });
  const sameReport = await request(reportUrl, 201, {
    method: 'POST',
    session: engineer,
    body: reportBody,
  });
  assert.equal(sameReport.id, report.id, '同一日报请求应只创建一条记录');

  const issueUrl = `${endpoint}/issues`;
  let issue = await request(issueUrl, 201, {
    method: 'POST',
    session: engineer,
    body: {
      project_id: project.id,
      owner_id: engineer.userId,
      title: '虚构验收问题：上料工位误检',
      description: '使用虚构物料模拟误检并验证闭环。',
      category: 'QUALITY',
      risk_level: 'HIGH',
      due_on: before.business_date,
      client_request_id: randomUUID(),
    },
  });
  assert.equal(issue.status, 'OPEN');
  const transitionUrl = `${issueUrl}/${issue.id}/transition`;
  for (const toStatus of ['ANALYZING', 'RESOLVING', 'VERIFYING']) {
    issue = await request(transitionUrl, 200, {
      method: 'PATCH',
      session: engineer,
      body: { to_status: toStatus, version: issue.version },
    });
    assert.equal(issue.status, toStatus);
  }
  const close = {
    to_status: 'CLOSED',
    version: issue.version,
    root_cause: rootCause,
    solution,
    verification_result: verificationResult,
  };
  await request(transitionUrl, 403, {
    method: 'PATCH',
    session: engineer,
    body: close,
  });
  issue = await request(transitionUrl, 200, {
    method: 'PATCH',
    session: manager,
    body: close,
  });
  assert.equal(issue.status, 'CLOSED');
  assert.equal(issue.verification_result, verificationResult);

  const engineerProfile = await request('/users/me', 200, {
    session: engineer,
  });
  const register = await request('/issues/register', 200, {
    session: supervisor,
  });
  const registeredIssue = register.find((item) => item.id === issue.id);
  assert.ok(registeredIssue, '主管台账缺少刚关闭的问题');
  assert.equal(registeredIssue.project_id, project.id);
  assert.equal(registeredIssue.project_no, projectNo);
  assert.equal(registeredIssue.project_name, newProject.name);
  assert.equal(registeredIssue.issue_no, issue.issue_no);
  assert.equal(registeredIssue.title, issue.title);
  assert.equal(registeredIssue.description, issue.description);
  assert.equal(registeredIssue.category, 'QUALITY');
  assert.equal(registeredIssue.risk_level, 'HIGH');
  assert.equal(registeredIssue.status, 'CLOSED');
  assert.equal(registeredIssue.reporter_name, engineerProfile.display_name);
  assert.equal(registeredIssue.owner_name, engineerProfile.display_name);
  assert.equal(registeredIssue.due_on, before.business_date);
  assert.ok(Number.isFinite(Date.parse(registeredIssue.created_at)));
  assert.ok(Number.isFinite(Date.parse(registeredIssue.updated_at)));
  assert.ok(Number.isFinite(Date.parse(registeredIssue.closed_at)));
  assert.equal(registeredIssue.root_cause, rootCause);
  assert.equal(registeredIssue.solution, solution);
  assert.equal(registeredIssue.verification_result, verificationResult);

  const memberRegister = await request('/issues/register', 200, {
    session: engineer,
  });
  assert.ok(memberRegister.some((item) => item.id === issue.id));
  await request(memberUrl, 204, { method: 'DELETE', session: manager });
  try {
    const limitedRegister = await request('/issues/register', 200, {
      session: engineer,
    });
    assert.ok(limitedRegister.every((item) => item.project_id !== project.id));
  } finally {
    await request(memberUrl, 200, { method: 'PUT', session: manager });
  }

  await request('/dashboard', 403, { session: engineer });
  const after = await request('/dashboard', 200, { session: executive });
  assert.equal(after.project_total, before.project_total + 1);
  assert.equal(after.open_issue_total, before.open_issue_total);
  if (after.business_date === before.business_date) {
    assert.equal(after.today_report_total, before.today_report_total + 1);
  }
  assert.ok(after.risk_projects.some((item) => item.id === project.id));
  console.log(
    '新建客户、项目开通、按姓名添加成员、成员移除与恢复、日报、问题闭环与台账、Dashboard 检查通过。',
  );

  return {
    endpoint,
    reportId: report.id,
    issueId: issue.id,
    namedMemberId: namedMember.id,
  };
}

try {
  if (!password) {
    throw new Error(
      '请设置 WZTK_TRIAL_SMOKE_PASSWORD，检查将向本机写入一组虚构验收记录。',
    );
  }

  const { endpoint, reportId, issueId, namedMemberId } =
    await withTrialApp(runBusinessFlow);
  await withTrialApp(async (sessions) => {
    const supervisor = await login(
      'supervisor.local',
      'AFTER_SALES_SUPERVISOR',
      sessions,
    );
    const project = await request(endpoint, 200, { session: supervisor });
    assert.equal(project.project_no, projectNo);
    const namedMember = project.members.find(
      (item) => item.id === namedMemberId,
    );
    assert.equal(namedMember?.display_name, namedMemberDisplay);
    assert.equal(namedMember.account_status, 'DISABLED');
    const reports = await request(`${endpoint}/daily-reports`, 200, {
      session: supervisor,
    });
    assert.equal(reports.filter((item) => item.id === reportId).length, 1);
    const issues = await request(`${endpoint}/issues`, 200, {
      session: supervisor,
    });
    const issue = issues.find((item) => item.id === issueId);
    assert.equal(issue?.status, 'CLOSED');
    assert.equal(issue.verification_result, verificationResult);
  });
  console.log(`重启后读取通过。虚构验收项目 ${projectNo} 保留在本机数据库。`);
} catch (error) {
  console.error(error instanceof Error ? error.message : '本机验收失败。');
  process.exitCode = 1;
}
