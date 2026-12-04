import assert from 'node:assert/strict';

const remindersPath = '/field-followup/reminders';
const templateNames = ['单机调试', '联机试运行', '验收', '移交'];

export async function verifyAssignmentReminder({
  request,
  issue,
  engineer,
  executive,
}) {
  await request(remindersPath, 403, { session: executive });
  const reminders = await request(remindersPath, 200, { session: engineer });
  const assigned = reminders.find(
    (row) => row.issue_id === issue.id && row.kind === 'ASSIGNED',
  );
  assert.ok(assigned, '分派后工程师应收到自己的提醒');
  assert.equal(assigned.issue_no, issue.issue_no);
  assert.equal(assigned.project_id, issue.project_id);
  assert.equal(assigned.read_at, undefined);

  const readPath =
    remindersPath + '/' + encodeURIComponent(assigned.id) + '/read';
  await request(readPath, 403, { method: 'PATCH', session: executive });
  const receipt = await request(readPath, 200, {
    method: 'PATCH',
    session: engineer,
  });
  assert.equal(receipt.id, assigned.id);
  assert.ok(Number.isFinite(Date.parse(receipt.read_at)));
  const repeated = await request(readPath, 200, {
    method: 'PATCH',
    session: engineer,
  });
  assert.deepEqual(repeated, receipt, '重复标记应保留第一次已读时间');
  const reread = (
    await request(remindersPath, 200, { session: engineer })
  ).find(({ id }) => id === assigned.id);
  assert.equal(reread?.read_at, receipt.read_at, '重新读取仍应保留已读状态');
}

export async function verifyFailedRetestReminder({ request, issue, engineer }) {
  const reminders = await request(remindersPath, 200, { session: engineer });
  const failed = reminders.find(
    (row) => row.issue_id === issue.id && row.kind === 'VERIFY_FAILED',
  );
  assert.ok(failed, '验证退回后应提醒负责工程师');
  assert.equal(failed.issue_no, issue.issue_no);
  assert.equal(failed.status, 'RESOLVING');
  assert.equal(failed.read_at, undefined);
}

export async function verifyFieldReporting({
  request,
  endpoint,
  project,
  issue,
  manager,
  supervisor,
  engineer,
  executive,
  businessDate,
}) {
  assert.equal(issue.status, 'CLOSED');
  const templatePath = endpoint + '/stages/templates/commissioning';
  await request(templatePath, 403, { method: 'POST', session: executive });
  const template = await request(templatePath, 201, {
    method: 'POST',
    session: manager,
  });
  const repeated = await request(templatePath, 201, {
    method: 'POST',
    session: manager,
  });
  for (const name of templateNames) {
    const matches = template.filter((stage) => stage.name === name);
    assert.equal(matches.length, 1, '模板阶段应仅添加一次 ' + name);
    assert.equal(
      repeated.find((stage) => stage.name === name)?.id,
      matches[0].id,
    );
  }
  assert.deepEqual(
    repeated.map(({ id }) => id),
    template.map(({ id }) => id),
  );

  const forecastStage = template.find((stage) => stage.name === '联机试运行');
  const acceptanceStage = template.find((stage) => stage.name === '验收');
  const forecastPath = endpoint + '/stages/' + forecastStage.id;
  const acceptancePath = endpoint + '/stages/' + acceptanceStage.id;
  const before = await request('/dashboard', 200, { session: manager });
  const planned = daysAfter(before.business_date, 3);
  const expected = daysAfter(before.business_date, 5);
  assert.ok(before.workflow_attention, '项目经理应读到关注事项');
  assert.ok(
    before.workflow_attention.at_risk_stages.every(
      ({ id }) => id !== forecastStage.id,
    ),
  );
  const forecast = {
    status: 'IN_PROGRESS',
    version: forecastStage.version,
    planned_end_on: planned,
    expected_end_on: expected,
    owner_id: engineer.userId,
    blocker: '虚构夹具到货日期变更',
    next_action: '确认第二批试机样件',
  };
  await request(forecastPath, 403, {
    method: 'PATCH',
    session: executive,
    body: forecast,
  });
  await request(forecastPath, 403, {
    method: 'PATCH',
    session: engineer,
    body: forecast,
  });
  const stage = await request(forecastPath, 200, {
    method: 'PATCH',
    session: manager,
    body: forecast,
  });
  assert.equal(stage.planned_end_on, planned);
  assert.equal(stage.expected_end_on, expected);
  assert.equal(stage.owner?.id, engineer.userId);
  assert.equal(stage.blocker, forecast.blocker);
  assert.equal(stage.next_action, forecast.next_action);
  assert.equal(stage.version, forecast.version + 1);

  const [scoped, global] = await Promise.all(
    [manager, executive].map((session) =>
      request('/dashboard', 200, { session }),
    ),
  );
  assert.equal(
    scoped.workflow_attention.at_risk_stage_total,
    before.workflow_attention.at_risk_stage_total + 1,
    '项目经理的阶段预警总数应只增加当前项目的延期阶段',
  );
  const visibleProjects = await request('/projects', 200, { session: manager });
  const visibleIssues = await request('/issues/register', 200, {
    session: manager,
  });
  assert.equal(
    scoped.workflow_attention.overdue_high_risk_issue_total,
    visibleIssues.filter(
      (row) =>
        row.status !== 'CLOSED' &&
        (row.risk_level === 'HIGH' || row.risk_level === 'CRITICAL') &&
        row.due_on &&
        row.due_on < scoped.business_date,
    ).length,
  );
  assert.equal(
    scoped.workflow_attention.awaiting_verification_total,
    visibleIssues.filter(({ status }) => status === 'VERIFYING').length,
  );

  const visibleProjectIds = new Set(visibleProjects.map(({ id }) => id));
  for (const row of scoped.workflow_attention.at_risk_stages) {
    assert.ok(
      visibleProjectIds.has(row.project_id),
      '看板不得返回范围外项目的阶段',
    );
  }
  for (const response of [scoped, global]) {
    assert.equal(
      response.workflow_attention.at_risk_stage_total,
      response.workflow_attention.at_risk_stages.length,
    );
    const risk = response.workflow_attention.at_risk_stages.find(
      ({ id }) => id === stage.id,
    );
    assert.equal(risk?.project_id, project.id);
    assert.equal(risk.reason, 'FORECAST_SLIP');
    assert.equal(risk.planned_end_on, planned);
    assert.equal(risk.expected_end_on, expected);
    assert.equal(risk.blocker, forecast.blocker);
  }

  const completion = { status: 'DONE', version: acceptanceStage.version };
  await request(acceptancePath, 400, {
    method: 'PATCH',
    session: supervisor,
    body: completion,
  });
  const evidence = '虚构联机验收记录 ' + project.project_no;
  const accepted = await request(acceptancePath, 200, {
    method: 'PATCH',
    session: supervisor,
    body: { ...completion, acceptance_evidence: evidence },
  });
  assert.equal(accepted.status, 'DONE');
  assert.equal(accepted.acceptance_evidence, evidence);
  assert.ok(Number.isFinite(Date.parse(accepted.completed_at)));

  const evidencePath =
    '/field-followup/acceptance?' +
    new URLSearchParams({ keyword: project.project_no });
  for (const session of [engineer, executive]) {
    const archive = await request(evidencePath, 200, { session });
    const archived = archive.find(({ stage_id }) => stage_id === accepted.id);
    assert.equal(archived?.project_id, project.id);
    assert.equal(archived.acceptance_evidence, evidence);
    assert.equal(archived.completed_at, accepted.completed_at);
    assert.ok(archive.every(({ stage_id }) => stage_id !== stage.id));
  }

  const lessonsPath =
    '/field-followup/lessons?' +
    new URLSearchParams({
      keyword: issue.issue_no,
      category: issue.category,
    });
  const lessons = await request(lessonsPath, 200, { session: engineer });
  const lesson = lessons.find(({ issue_id }) => issue_id === issue.id);
  assert.equal(lesson?.project_id, project.id);
  assert.equal(lesson.verification_result, issue.verification_result);
  assert.equal(lesson.root_cause, issue.root_cause);
  assert.equal(lesson.solution, issue.solution);
  if (issue.equipment) assert.equal(lesson.equipment, issue.equipment);
  if (issue.station) assert.equal(lesson.station, issue.station);
  if (issue.alarm_code) assert.equal(lesson.alarm_code, issue.alarm_code);
  for (const keyword of new Set(
    [issue.equipment, issue.station, issue.alarm_code].filter(Boolean),
  )) {
    const matchingLessons = await request(
      '/field-followup/lessons?' +
        new URLSearchParams({
          keyword,
          category: issue.category,
        }),
      200,
      { session: engineer },
    );
    assert.ok(
      matchingLessons.some(({ issue_id }) => issue_id === issue.id),
      '工位、设备或报警码应可检索该结案经验',
    );
  }
  const remaining = await request(remindersPath, 200, { session: engineer });
  assert.ok(
    remaining.every(({ issue_id }) => issue_id !== issue.id),
    '结案后应移除待办',
  );

  const end = global.business_date;
  const weeklyPath =
    '/issues/weekly?' + new URLSearchParams({ start: businessDate, end });
  const weekly = await request(weeklyPath, 200, { session: manager });
  assert.equal(weekly.start, businessDate);
  assert.equal(weekly.end, end);
  assert.equal(weekly.timezone, 'Asia/Shanghai');
  assert.ok(weekly.projects.some(({ id }) => id === project.id));
  const weeklyIssue = weekly.rows.find(({ id }) => id === issue.id);
  assert.equal(weeklyIssue?.project_id, project.id);
  assert.equal(weeklyIssue.initial_status, 'OPEN');
  assert.equal(weeklyIssue.closing_status, 'CLOSED');
  assert.equal(weeklyIssue.reported_in_period, true);
  assert.equal(weeklyIssue.closed_count, 1);
  assert.equal(weeklyIssue.reopened_count, 0);
  assert.equal(weeklyIssue.closed_in_period_at.length, 1);
  if (issue.equipment) assert.equal(weeklyIssue.equipment, issue.equipment);
  if (issue.station) assert.equal(weeklyIssue.station, issue.station);
  if (issue.alarm_code) assert.equal(weeklyIssue.alarm_code, issue.alarm_code);
  if (issue.discovered_at) {
    assert.equal(weeklyIssue.discovered_at, issue.discovered_at);
    assert.ok(
      Date.parse(weeklyIssue.created_at) > Date.parse(issue.discovered_at),
    );
  }
  const weeklyTotals = {
    opening: weekly.rows.filter(
      ({ opening_status }) => opening_status && opening_status !== 'CLOSED',
    ).length,
    created: weekly.rows.filter(({ reported_in_period }) => reported_in_period)
      .length,
    closed: weekly.rows.reduce((total, row) => total + row.closed_count, 0),
    reopened: weekly.rows.reduce((total, row) => total + row.reopened_count, 0),
    closing: weekly.rows.filter(
      ({ closing_status }) => closing_status !== 'CLOSED',
    ).length,
  };
  assert.deepEqual(weekly.totals, weeklyTotals);
  for (const row of weekly.rows)
    assert.ok(visibleProjectIds.has(row.project_id));
  console.log(
    '调试阶段、权限与看板下钻数据、现场提醒、验收归档、经验库和周报验收通过。',
  );

  return { forecastStageId: stage.id, acceptanceStageId: accepted.id };
}

function daysAfter(date, days) {
  return new Date(Date.parse(date) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}
