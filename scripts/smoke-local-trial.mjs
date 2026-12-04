import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import {
  verifyAssignmentReminder,
  verifyFailedRetestReminder,
  verifyFieldReporting,
} from './verify-field-reporting.mjs';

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
const sampleImage = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQaXL8DwADXAHXH88SOQAAAABJRU5ErkJggg==',
  'base64',
);
const failedVerification = '模拟首轮验证未通过，请复核低速工况。';
const nextStep = '复测低速和常速工况，记录传感器触发结果。';
const assignmentReason = '由项目成员负责复现并验证整改效果。';
const analysisComment = '已记录虚构现象，开始复核检测逻辑。';
const projectStatuses = ['ABNORMAL', 'ARCHIVED', 'COMPLETED', 'NORMAL', 'RISK'];
const issueStatuses = ['ANALYZING', 'CLOSED', 'OPEN', 'RESOLVING', 'VERIFYING'];

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function assertDashboardCharts(summary) {
  const {
    project_status_counts: projects,
    issue_status_counts: issues,
    report_activity: activity,
  } = summary;
  assert.equal(summary.timezone, 'Asia/Shanghai');
  assert.deepEqual(Object.keys(projects).sort(), projectStatuses);
  assert.deepEqual(Object.keys(issues).sort(), issueStatuses);
  const projectCounts = Object.values(projects);
  const issueCounts = Object.values(issues);
  assert.ok(projectCounts.every(isCount));
  assert.ok(issueCounts.every(isCount));
  assert.equal(
    projectCounts.reduce((total, count) => total + count, 0),
    summary.project_total,
  );
  assert.equal(projects.NORMAL, summary.normal_project_total);
  assert.equal(projects.RISK, summary.risk_project_total);
  assert.equal(projects.ABNORMAL, summary.abnormal_project_total);
  assert.equal(
    issueCounts.reduce((total, count) => total + count, 0) - issues.CLOSED,
    summary.open_issue_total,
  );

  assert.ok(Array.isArray(activity));
  assert.equal(activity.length, 7);
  const businessDate = new Date(`${summary.business_date}T00:00:00.000Z`);
  const expectedDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(businessDate);
    date.setUTCDate(date.getUTCDate() + index - 6);
    return date.toISOString().slice(0, 10);
  });
  assert.deepEqual(
    activity.map((entry) => entry.business_date),
    expectedDates,
  );
  assert.ok(activity.every((entry) => isCount(entry.report_total)));
  assert.equal(activity.at(-1).report_total, summary.today_report_total);
}

function assertReportLink(report, issue) {
  assert.ok(report, '首次提交的日报不存在');
  assert.deepEqual(
    report.linked_issues,
    [
      {
        id: issue.id,
        issue_no: issue.issue_no,
        title: issue.title,
        status: issue.status,
      },
    ],
    '日报应只有同一个关联问题，并保留该问题的当前状态',
  );
}

function assertIssueHistory(history, { engineerId, managerId, supervisorId }) {
  const observed = [
    {
      action: 'CREATE',
      actor_id: engineerId,
      to_status: 'OPEN',
    },
    {
      action: 'TRANSITION',
      actor_id: engineerId,
      from_status: 'OPEN',
      to_status: 'ANALYZING',
      comment: analysisComment,
    },
    {
      action: 'ASSIGN',
      actor_id: managerId,
      comment: assignmentReason,
    },
    {
      action: 'TRANSITION',
      actor_id: engineerId,
      from_status: 'ANALYZING',
      to_status: 'RESOLVING',
    },
    {
      action: 'VERIFY_FAILED',
      actor_id: supervisorId,
      from_status: 'VERIFYING',
      to_status: 'RESOLVING',
      comment: failedVerification,
      verification_result: failedVerification,
    },
    {
      action: 'CLOSE',
      actor_id: managerId,
      from_status: 'VERIFYING',
      to_status: 'CLOSED',
      comment: verificationResult,
    },
  ];

  assert.equal(history.length, 8, '重复提交或被拒操作不能生成额外的流转记录');
  assert.ok(
    history.every(
      (event) =>
        event.actor_name && Number.isFinite(Date.parse(event.created_at)),
    ),
  );
  for (const expected of observed) {
    assert.ok(
      history.some((event) =>
        Object.entries(expected).every(([key, value]) => event[key] === value),
      ),
      `缺少问题流转记录 ${expected.action}`,
    );
  }
  assert.equal(
    history.filter(
      (event) =>
        event.action === 'TRANSITION' &&
        event.actor_id === engineerId &&
        event.from_status === 'RESOLVING' &&
        event.to_status === 'VERIFYING',
    ).length,
    2,
  );
}

async function request(
  path,
  status,
  { method = 'GET', session, body, binary = false } = {},
) {
  const headers = new Headers({ accept: 'application/json' });
  if (session?.accessToken)
    headers.set('authorization', `Bearer ${session.accessToken}`);
  if (session?.cookie) headers.set('cookie', session.cookie);
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) {
    headers.set('content-type', 'application/json');
  }

  const response = await fetch(`${origin}/api/v1${path}`, {
    method,
    headers,
    body: multipart ? body : JSON.stringify(body),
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

  if (binary) {
    return {
      bytes: Buffer.from(await response.arrayBuffer()),
      type: response.headers.get('content-type'),
      cache: response.headers.get('cache-control'),
    };
  }
  const payload = await response.json();
  return path === '/health' ? payload : payload.data;
}

async function verifyIssueAttachments(path, engineer, executive) {
  const filename = '虚构报警截图.png';
  function form(bytes) {
    const multipart = new FormData();
    multipart.append(
      'image',
      new Blob([bytes], { type: 'image/png' }),
      filename,
    );
    return multipart;
  }
  await request(path, 403, {
    method: 'POST',
    session: executive,
    body: form(sampleImage),
  });
  await request(path, 400, {
    method: 'POST',
    session: engineer,
    body: form(Buffer.from('Not an image')),
  });
  await request(path, 400, {
    method: 'POST',
    session: engineer,
    body: form(sampleImage.subarray(0, -12)),
  });
  const added = await request(path, 201, {
    method: 'POST',
    session: engineer,
    body: form(sampleImage),
  });
  assert.equal(added.filename, filename);
  assert.equal(added.mime_type, 'image/png');
  assert.equal(added.file_size_bytes, sampleImage.length);
  const repeated = await request(path, 201, {
    method: 'POST',
    session: engineer,
    body: form(sampleImage),
  });
  assert.equal(repeated.id, added.id);
  const attachments = await request(path, 200, { session: executive });
  assert.deepEqual(
    attachments.map(({ id }) => id),
    [added.id],
  );
  const content = await request(`${path}/${added.id}/content`, 200, {
    session: executive,
    binary: true,
  });
  assert.equal(content.type, 'image/png');
  assert.equal(content.cache, 'private, no-store');
  assert.deepEqual(content.bytes, sampleImage);
  return added.id;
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
  assertDashboardCharts(before);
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
  const occurrence = new Date(
    Date.parse(`${before.business_date}T00:00:00.000+08:00`) -
      24 * 60 * 60 * 1000,
  ).toISOString();
  const issueBody = {
    project_id: project.id,
    daily_report_id: report.id,
    title: '虚构验收问题：上料工位误检',
    description: '使用虚构物料模拟误检并验证闭环。',
    equipment: '虚构上料机',
    station: '验收工位 A',
    alarm_code: 'SIM-E042',
    discovered_at: occurrence,
    category: 'QUALITY',
    risk_level: 'HIGH',
    client_request_id: randomUUID(),
  };
  let issue = await request(issueUrl, 201, {
    method: 'POST',
    session: engineer,
    body: issueBody,
  });
  assert.equal(issue.status, 'OPEN');
  const sameIssue = await request(issueUrl, 201, {
    method: 'POST',
    session: engineer,
    body: issueBody,
  });
  assert.equal(sameIssue.id, issue.id, '重复创建关联问题应保留同一条问题记录');
  const linkedReport = (
    await request(reportUrl, 200, { session: engineer })
  ).find((item) => item.id === report.id);
  assertReportLink(linkedReport, issue);
  const stillLinked = await request(
    `${reportUrl}/${report.id}/issues/${issue.id}`,
    200,
    {
      method: 'PUT',
      session: engineer,
    },
  );
  assertReportLink(stillLinked, issue);
  assert.equal(
    stillLinked.version,
    linkedReport.version,
    '重复关联不应修改日报版本',
  );

  const withOpenIssue = await request('/dashboard', 200, {
    session: supervisor,
  });
  assert.equal(
    withOpenIssue.issue_status_counts.OPEN,
    before.issue_status_counts.OPEN + 1,
  );
  const issueDetailUrl = `${issueUrl}/${issue.id}`;
  const attachmentPath = `${issueDetailUrl}/attachments`;
  const attachmentId = await verifyIssueAttachments(
    attachmentPath,
    engineer,
    executive,
  );
  const transitionUrl = `${issueDetailUrl}/transition`;
  const historyUrl = `${issueDetailUrl}/history`;
  issue = await request(transitionUrl, 200, {
    method: 'PATCH',
    session: engineer,
    body: {
      to_status: 'ANALYZING',
      version: issue.version,
      comment: analysisComment,
    },
  });
  assert.equal(issue.status, 'ANALYZING');
  await request(transitionUrl, 409, {
    method: 'PATCH',
    session: engineer,
    body: { to_status: 'RESOLVING', version: issue.version },
  });
  const assignment = {
    owner_id: engineer.userId,
    due_on: before.business_date,
    next_step: nextStep,
    reason: assignmentReason,
    version: issue.version,
  };
  const assignmentUrl = `${issueDetailUrl}/assignment`;
  await request(assignmentUrl, 403, {
    method: 'PATCH',
    session: engineer,
    body: assignment,
  });
  await request(assignmentUrl, 400, {
    method: 'PATCH',
    session: manager,
    body: { ...assignment, owner_id: namedMember.user_id },
  });
  issue = await request(assignmentUrl, 200, {
    method: 'PATCH',
    session: manager,
    body: assignment,
  });
  assert.equal(issue.status, 'ANALYZING');
  assert.equal(issue.owner_id, engineer.userId);
  assert.equal(issue.due_on, before.business_date);
  assert.equal(issue.next_step, nextStep);
  assert.equal(issue.version, assignment.version + 1);
  await verifyAssignmentReminder({ request, issue, engineer, executive });
  await request(assignmentUrl, 409, {
    method: 'PATCH',
    session: manager,
    body: assignment,
  });
  for (const toStatus of ['RESOLVING', 'VERIFYING']) {
    issue = await request(transitionUrl, 200, {
      method: 'PATCH',
      session: engineer,
      body: { to_status: toStatus, version: issue.version },
    });
    assert.equal(issue.status, toStatus);
  }
  const rejectVerification = {
    to_status: 'RESOLVING',
    version: issue.version,
    verification_result: failedVerification,
  };
  await request(transitionUrl, 403, {
    method: 'PATCH',
    session: engineer,
    body: rejectVerification,
  });
  await request(transitionUrl, 400, {
    method: 'PATCH',
    session: supervisor,
    body: { ...rejectVerification, verification_result: '' },
  });
  issue = await request(transitionUrl, 200, {
    method: 'PATCH',
    session: supervisor,
    body: rejectVerification,
  });
  assert.equal(issue.status, 'RESOLVING');
  assert.equal(issue.verification_result, failedVerification);
  assert.equal(issue.latest_event?.action, 'VERIFY_FAILED');
  const returnedIssue = (
    await request(issueUrl, 200, { session: engineer })
  ).find(({ id }) => id === issue.id);
  assert.equal(returnedIssue?.latest_event?.action, 'VERIFY_FAILED');
  assert.equal(
    returnedIssue.latest_event.verification_result,
    failedVerification,
  );
  await verifyFailedRetestReminder({ request, issue, engineer });
  issue = await request(transitionUrl, 200, {
    method: 'PATCH',
    session: engineer,
    body: { to_status: 'VERIFYING', version: issue.version },
  });
  assert.equal(issue.status, 'VERIFYING');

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
  const actors = {
    engineerId: engineer.userId,
    managerId: manager.userId,
    supervisorId: supervisor.userId,
  };
  assertIssueHistory(
    await request(historyUrl, 200, { session: engineer }),
    actors,
  );
  assertReportLink(
    (await request(reportUrl, 200, { session: manager })).find(
      (item) => item.id === report.id,
    ),
    issue,
  );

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
  assert.equal(registeredIssue.alarm_code, issueBody.alarm_code);
  assert.equal(registeredIssue.discovered_at, occurrence);
  assert.ok(Date.parse(registeredIssue.created_at) > Date.parse(occurrence));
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
    await request(`${attachmentPath}/${attachmentId}/content`, 403, {
      session: engineer,
    });
  } finally {
    await request(memberUrl, 200, { method: 'PUT', session: manager });
  }

  await request('/dashboard', 403, { session: engineer });
  const after = await request('/dashboard', 200, { session: executive });
  assertDashboardCharts(after);
  assert.equal(after.project_total, before.project_total + 1);
  assert.equal(
    after.project_status_counts.RISK,
    before.project_status_counts.RISK + 1,
  );
  assert.equal(after.open_issue_total, before.open_issue_total);
  assert.equal(after.issue_status_counts.OPEN, before.issue_status_counts.OPEN);
  assert.equal(
    after.issue_status_counts.CLOSED,
    before.issue_status_counts.CLOSED + 1,
  );
  const submittedDay = after.report_activity.find(
    (entry) => entry.business_date === reportBody.report_date,
  );
  assert.equal(submittedDay?.report_total, before.today_report_total + 1);
  if (after.business_date === before.business_date) {
    assert.equal(after.today_report_total, before.today_report_total + 1);
  }
  assert.ok(after.risk_projects.some((item) => item.id === project.id));
  const scopedDashboard = await request('/dashboard', 200, {
    session: manager,
  });
  const scopedProjects = await request('/projects', 200, { session: manager });
  const scopedIssues = await request('/issues/register', 200, {
    session: manager,
  });
  assertDashboardCharts(scopedDashboard);
  for (const status of projectStatuses) {
    assert.equal(
      scopedDashboard.project_status_counts[status],
      scopedProjects.filter((item) => item.status === status).length,
    );
  }
  for (const status of issueStatuses) {
    assert.equal(
      scopedDashboard.issue_status_counts[status],
      scopedIssues.filter((item) => item.status === status).length,
    );
  }
  const milestones = await verifyFieldReporting({
    request,
    endpoint,
    project,
    issue,
    manager,
    supervisor,
    engineer,
    executive,
    businessDate: after.business_date,
  });
  console.log(
    '客户、项目、成员、日报闭环、现场附件、里程碑、周报、提醒、复盘和数据范围检查通过。',
  );

  return {
    endpoint,
    reportId: report.id,
    issueId: issue.id,
    namedMemberId: namedMember.id,
    assignmentDueOn: assignment.due_on,
    attachmentId,
    milestones,
    actors,
  };
}

try {
  if (!password) {
    throw new Error(
      '请设置 WZTK_TRIAL_SMOKE_PASSWORD，检查将向本机写入一组虚构验收记录。',
    );
  }

  const {
    endpoint,
    reportId,
    issueId,
    namedMemberId,
    assignmentDueOn,
    attachmentId,
    milestones,
    actors,
  } = await withTrialApp(runBusinessFlow);
  await withTrialApp(async (sessions) => {
    const supervisor = await login(
      'supervisor.local',
      'AFTER_SALES_SUPERVISOR',
      sessions,
    );
    const project = await request(endpoint, 200, { session: supervisor });
    assert.equal(project.project_no, projectNo);
    const passedStage = project.stages.find(
      (item) => item.id === milestones.acceptanceStageId,
    );
    assert.equal(passedStage?.status, 'DONE');
    assert.ok(passedStage?.acceptance_evidence);
    const forecastStage = project.stages.find(
      (item) => item.id === milestones.forecastStageId,
    );
    assert.ok(forecastStage?.expected_end_on > forecastStage?.planned_end_on);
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
    assert.equal(issue.owner_id, actors.engineerId);
    assert.equal(issue.due_on, assignmentDueOn);
    assert.equal(issue.next_step, nextStep);
    assertReportLink(
      reports.find((item) => item.id === reportId),
      issue,
    );
    assertIssueHistory(
      await request(`${endpoint}/issues/${issueId}/history`, 200, {
        session: supervisor,
      }),
      actors,
    );
    const photo = await request(
      `${endpoint}/issues/${issueId}/attachments/${attachmentId}/content`,
      200,
      {
        session: supervisor,
        binary: true,
      },
    );
    assert.deepEqual(photo.bytes, sampleImage);
  });
  console.log(`重启后读取通过。虚构验收项目 ${projectNo} 保留在本机数据库。`);
} catch (error) {
  console.error(error instanceof Error ? error.message : '本机验收失败。');
  process.exitCode = 1;
}
