import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  DashboardSummary,
  ProjectDetail,
  UserSummary,
} from '@wztk/contracts';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrialApp } from './TrialApp';

const api = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  fetchDashboard: vi.fn<() => Promise<DashboardSummary>>(),
  fetchProjects: vi.fn(),
  fetchProject: vi.fn(),
  fetchProjectMemberOptions: vi.fn(),
  addProjectMember: vi.fn(),
  addProjectMemberByName: vi.fn(),
  fetchReports: vi.fn(),
  fetchIssues: vi.fn(),
  createReport: vi.fn(),
  addReportIssue: vi.fn(),
  createIssue: vi.fn(),
  assignIssue: vi.fn(),
  fetchIssueAssignmentOptions: vi.fn(),
  fetchIssueHistory: vi.fn(),
  fetchIssueReminders: vi.fn(),
  transitionIssue: vi.fn(),
}));

vi.mock('../shared/api/client', () => ({
  ...api,
  errorMessage: () => '提交失败',
  observeSessionExpiry: () => () => undefined,
}));

const manager: UserSummary = {
  id: 'u1',
  employee_no: 'L004',
  login_name: 'manager.local',
  display_name: '试用项目经理',
  role_code: 'PROJECT_MANAGER',
  status: 'ACTIVE',
};

const project: ProjectDetail = {
  id: 'p1',
  project_no: 'LOCAL-P001',
  name: '虚构试用项目',
  customer_id: 'c1',
  manager_id: manager.id,
  status: 'RISK',
  risk_level: 'HIGH',
  version: 1,
  customer: { id: 'c1', customer_code: 'LOCAL-C001', name: '虚构客户' },
  manager: { id: manager.id, display_name: manager.display_name },
  members: [],
  stages: [{ id: 's1', sequence: 1, name: '试用阶段', status: 'IN_PROGRESS' }],
};

const dashboard: DashboardSummary = {
  business_date: '2026-12-02',
  timezone: 'Asia/Shanghai',
  project_total: 35,
  normal_project_total: 9,
  risk_project_total: 8,
  abnormal_project_total: 7,
  today_report_total: 31,
  open_issue_total: 36,
  overdue_task_total: 3,
  risk_projects: [project],
  project_status_counts: {
    NORMAL: 9,
    RISK: 8,
    ABNORMAL: 7,
    COMPLETED: 6,
    ARCHIVED: 5,
  },
  issue_status_counts: {
    OPEN: 11,
    ANALYZING: 0,
    RESOLVING: 13,
    VERIFYING: 12,
    CLOSED: 14,
  },
  report_activity: [
    { business_date: '2026-11-26', report_total: 19 },
    { business_date: '2026-11-27', report_total: 0 },
    { business_date: '2026-11-28', report_total: 4 },
    { business_date: '2026-11-29', report_total: 0 },
    { business_date: '2026-11-30', report_total: 2 },
    { business_date: '2026-12-01', report_total: 11 },
    { business_date: '2026-12-02', report_total: 31 },
  ],
};

describe('TrialApp', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    api.restoreSession.mockResolvedValue(manager);
    api.fetchDashboard.mockResolvedValue(dashboard);
    api.fetchProjects.mockResolvedValue([project]);
    api.fetchProject.mockResolvedValue(project);
    api.fetchProjectMemberOptions.mockResolvedValue([]);
    api.addProjectMember.mockResolvedValue({});
    api.addProjectMemberByName.mockResolvedValue({});
    api.fetchReports.mockResolvedValue([]);
    api.fetchIssues.mockResolvedValue([]);
    api.createReport.mockResolvedValue({ id: 'r1' });
    api.createIssue.mockResolvedValue({ id: 'i1' });
    api.assignIssue.mockResolvedValue({ id: 'i1' });
    api.fetchIssueAssignmentOptions.mockResolvedValue({
      scope: 'PROJECT',
      candidates: [],
    });
    api.fetchIssueHistory.mockResolvedValue([]);
    api.fetchIssueReminders.mockResolvedValue([]);
    api.transitionIssue.mockResolvedValue({ id: 'i1' });
  });

  afterEach(() => cleanup());

  function showApp(entry: string) {
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <TrialApp />
      </MemoryRouter>,
    );
  }

  function showProject() {
    return showApp('/projects/p1');
  }

  it('opens the executive home and displays the project, issue, and report values from the API', async () => {
    api.restoreSession.mockResolvedValue({
      ...manager,
      role_code: 'EXECUTIVE_VIEWER',
    });
    showApp('/');

    expect(
      await screen.findByRole('heading', { name: '经营看板' }),
    ).toBeVisible();
    await waitFor(() => expect(api.fetchDashboard).toHaveBeenCalledOnce());
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute(
      'href',
      '/dashboard',
    );

    const projects = within(
      await screen.findByRole('region', { name: '项目状态分布' }),
    );
    expect(projects.getByText('9')).toBeVisible();
    expect(projects.getByText('5')).toBeVisible();

    const issues = within(screen.getByRole('region', { name: '问题处理进度' }));
    expect(issues.getByText('14')).toBeVisible();
    expect(issues.getByText('12')).toBeVisible();

    const reports = within(screen.getByRole('region', { name: '近7天日报' }));
    expect(reports.getByText('19')).toBeVisible();
    expect(reports.getByText('31')).toBeVisible();

    const attention = within(
      screen.getByRole('region', { name: '重点关注项目' }),
    );
    expect(
      attention.getByRole('link', { name: /虚构试用项目/ }),
    ).toHaveAttribute('href', '/projects/p1');
  });

  it.each([
    'SYSTEM_ADMIN',
    'AFTER_SALES_SUPERVISOR',
    'PROJECT_MANAGER',
  ] as const)('opens the dashboard home for %s', async (role_code) => {
    api.restoreSession.mockResolvedValue({ ...manager, role_code });
    showApp('/');

    expect(
      await screen.findByRole('heading', { name: '经营看板' }),
    ).toBeVisible();
    await waitFor(() => expect(api.fetchDashboard).toHaveBeenCalledOnce());
  });

  it('shows a dashboard request failure to the signed-in user', async () => {
    api.fetchDashboard.mockRejectedValueOnce(new Error('connection lost'));
    showApp('/dashboard');

    expect(await screen.findByRole('alert')).toHaveTextContent('提交失败');
    expect(
      screen.queryByRole('link', { name: /虚构试用项目/ }),
    ).not.toBeInTheDocument();
  });

  it('records the entered name in the roster without enabling a login', async () => {
    api.fetchProject.mockResolvedValueOnce(project).mockResolvedValue({
      ...project,
      members: [
        {
          user_id: 'u-roster',
          display_name: '演练成员甲',
          member_role: 'ENGINEER',
          account_status: 'DISABLED',
        },
      ],
    });
    const user = userEvent.setup();
    showProject();
    await user.click(await screen.findByText('项目设置和成员'));
    await user.type(
      screen.getByRole('searchbox', { name: '成员姓名' }),
      '  演练成员甲  ',
    );
    await user.click(await screen.findByRole('button', { name: '按姓名录入' }));

    expect(api.addProjectMemberByName).toHaveBeenCalledWith('p1', {
      display_name: '演练成员甲',
    });
    expect(await screen.findByText('登录未启用')).toBeVisible();
    expect(
      screen.getByRole('button', { name: '移除 演练成员甲' }),
    ).toBeVisible();
  });

  it('looks up existing engineers by name and adds the selected account', async () => {
    api.fetchProjectMemberOptions.mockResolvedValue([
      { id: 'engineer-1', display_name: '演练人员乙', employee_no: 'T101' },
      { id: 'engineer-2', display_name: '演练人员乙', employee_no: 'T102' },
      { id: 'engineer-3', display_name: '其他人员', employee_no: 'T103' },
    ]);
    const user = userEvent.setup();
    showProject();
    await user.click(await screen.findByText('项目设置和成员'));
    await user.type(
      screen.getByRole('searchbox', { name: '成员姓名' }),
      '演练人员乙',
    );
    expect(screen.queryByRole('button', { name: '按姓名录入' })).toBeNull();
    expect(screen.queryByRole('button', { name: /其他人员/ })).toBeNull();
    await user.click(
      await screen.findByRole('button', {
        name: '添加已有账号 演练人员乙 T102',
      }),
    );

    expect(api.addProjectMember).toHaveBeenCalledWith('p1', 'engineer-2');
    expect(api.addProjectMemberByName).not.toHaveBeenCalled();
  });

  it('closes the daily report form after a successful asynchronous create', async () => {
    const user = userEvent.setup();
    showProject();
    await screen.findByRole('heading', { name: project.name });
    await user.click(screen.getByRole('button', { name: '+ 新建日报' }));
    await user.type(
      screen.getByRole('textbox', { name: '今日工作' }),
      '虚构日报',
    );
    await user.type(
      screen.getByRole('textbox', { name: '明日计划' }),
      '继续验证',
    );
    await user.click(screen.getByRole('button', { name: '提交日报' }));

    await waitFor(() => expect(api.createReport).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '提交日报' })).toBeNull(),
    );
    expect(screen.queryByText('提交失败')).toBeNull();
  });

  it('closes the issue form after a successful asynchronous create', async () => {
    const user = userEvent.setup();
    showProject();
    await screen.findByRole('heading', { name: project.name });
    await user.click(screen.getByRole('button', { name: '+ 新建问题' }));
    await user.type(
      screen.getByRole('textbox', { name: '问题标题' }),
      '虚构问题',
    );
    await user.type(
      screen.getByRole('textbox', { name: '问题描述' }),
      '仅供试用',
    );
    await user.type(screen.getByLabelText('报警码'), 'SIM-E042');
    fireEvent.change(screen.getByLabelText('实际发生时间（北京时间，选填）'), {
      target: { value: '2026-09-01T08:30' },
    });
    await user.click(screen.getByRole('button', { name: '提交问题' }));

    await waitFor(() => expect(api.createIssue).toHaveBeenCalledOnce());
    expect(api.createIssue).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({
        alarm_code: 'SIM-E042',
        discovered_at: '2026-09-01T00:30:00.000Z',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '提交问题' })).toBeNull(),
    );
    expect(screen.queryByText('提交失败')).toBeNull();
  });

  it('creates an issue linked to the just-submitted report without asking for its description again', async () => {
    api.createReport.mockResolvedValue({
      id: 'r1',
      stage_id: 's1',
      report_date: '2026-12-02',
      content: '上料工位误检',
    });
    const user = userEvent.setup();
    showProject();
    await user.click(await screen.findByRole('button', { name: '+ 新建日报' }));
    await user.type(screen.getByLabelText('今日工作'), '上料工位误检');
    await user.type(screen.getByLabelText('明日计划'), '复核工位');
    await user.click(screen.getByRole('checkbox', { name: '存在问题' }));
    await user.click(
      screen.getByRole('button', { name: '提交日报并继续录入问题' }),
    );
    const title = await screen.findByLabelText('问题标题');
    expect(screen.getByLabelText('问题描述')).toHaveValue('上料工位误检');
    await user.type(title, '上料误检');
    await user.click(screen.getByRole('button', { name: '提交问题' }));
    expect(api.createIssue).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({
        daily_report_id: 'r1',
        description: '上料工位误检',
      }),
    );
  });

  it.each(['/', '/dashboard'])(
    'opens the project list for an engineer at %s',
    async (entry) => {
      api.restoreSession.mockResolvedValue({
        ...manager,
        role_code: 'ENGINEER',
      });
      showApp(entry);
      expect(
        await screen.findByRole('heading', { name: '我的项目' }),
      ).toBeVisible();

      expect(screen.queryByRole('link', { name: '首页' })).toBeNull();
      expect(api.fetchDashboard).not.toHaveBeenCalled();
    },
  );

  it('reuses the same request identifier when retrying an unchanged report', async () => {
    api.createReport.mockRejectedValueOnce(new Error('connection lost'));
    const user = userEvent.setup();
    showProject();
    await screen.findByRole('heading', { name: project.name });
    await user.click(screen.getByRole('button', { name: '+ 新建日报' }));
    await user.type(
      screen.getByRole('textbox', { name: '今日工作' }),
      '试用检查',
    );
    await user.type(
      screen.getByRole('textbox', { name: '明日计划' }),
      '复核记录',
    );
    await user.click(screen.getByRole('button', { name: '提交日报' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: '提交日报' }));
    await waitFor(() => expect(api.createReport).toHaveBeenCalledTimes(2));
    expect(api.createReport.mock.calls[1]?.[1]).toEqual(
      api.createReport.mock.calls[0]?.[1],
    );
  });

  it('uses the Shanghai business date for a new report', async () => {
    vi.setSystemTime(new Date('2026-12-01T17:00:00Z'));
    try {
      const user = userEvent.setup();
      showProject();
      await screen.findByRole('heading', { name: project.name });
      await user.click(screen.getByRole('button', { name: '+ 新建日报' }));
      expect(screen.getByLabelText('日期')).toHaveValue('2026-12-02');
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends the operator’s verification result before closing an issue', async () => {
    api.fetchIssues.mockResolvedValue([
      {
        id: 'i1',
        issue_no: 'LOCAL-ISS-001',
        title: '试用问题',
        description: '仅供试用',
        status: 'VERIFYING',
        risk_level: 'LOW',
        version: 4,
      },
    ]);
    const user = userEvent.setup();
    showProject();
    await user.click(
      await screen.findByRole('button', { name: '流转至 已关闭' }),
    );
    expect(api.transitionIssue).not.toHaveBeenCalled();
    await user.type(
      screen.getByRole('textbox', { name: '验证结果' }),
      '复检通过，记录已保存',
    );
    await user.click(screen.getByRole('button', { name: '确认关闭' }));
    expect(api.transitionIssue).toHaveBeenCalledWith('p1', 'i1', {
      to_status: 'CLOSED',
      version: 4,
      verification_result: '复检通过，记录已保存',
    });
  });

  it('groups company assignment candidates by department and submits an account outside the project', async () => {
    api.restoreSession.mockResolvedValue({
      ...manager,
      role_code: 'AFTER_SALES_SUPERVISOR',
    });
    const assigned = {
      id: 'i1',
      issue_no: 'LOCAL-ISS-001',
      title: '虚构跨部门问题',
      description: '仅用于验收',
      status: 'ANALYZING',
      risk_level: 'LOW',
      version: 4,
      due_on: '2026-12-06',
      next_step: '检查试用程序',
    };
    api.fetchIssues.mockResolvedValueOnce([assigned]).mockResolvedValue([
      {
        ...assigned,
        owner_id: 'plc-account',
        owner_name: '虚构 PLC 员工',
        version: 5,
      },
    ]);
    api.fetchIssueAssignmentOptions.mockResolvedValue({
      scope: 'COMPANY',
      candidates: [
        {
          id: 'plc-account',
          display_name: '虚构 PLC 员工',
          employee_no: 'T102',
          department_code: 'PLC',
          position_code: 'PLC_ENGINEER',
        },
        {
          id: 'sales-account',
          display_name: '虚构售后员工',
          employee_no: 'T103',
          department_code: 'AFTER_SALES',
          position_code: 'AFTER_SALES_ENGINEER',
        },
      ],
    });
    const user = userEvent.setup();
    showProject();
    await user.click(await screen.findByRole('button', { name: '分派问题' }));
    const select = await screen.findByRole('combobox', { name: '分派负责人' });
    expect(api.fetchIssueAssignmentOptions).toHaveBeenCalledWith(
      'p1',
      'i1',
      expect.any(AbortSignal),
    );
    expect(within(select).getByRole('group', { name: 'PLC' })).toBeVisible();
    expect(within(select).getByRole('group', { name: '售后部' })).toBeVisible();
    await user.selectOptions(select, 'plc-account');
    await user.type(screen.getByLabelText('分派说明'), '由控制部门确认');
    await user.click(screen.getByRole('button', { name: '确认分派' }));
    expect(api.assignIssue).toHaveBeenCalledWith('p1', 'i1', {
      owner_id: 'plc-account',
      due_on: '2026-12-06',
      next_step: '检查试用程序',
      reason: '由控制部门确认',
      version: 4,
    });
    expect(await screen.findByText('负责人 · 虚构 PLC 员工')).toBeVisible();
    expect(screen.getByRole('button', { name: '流转至 处理中' })).toBeVisible();
  });

  it('keeps project assignment scoped to server options after retrying the directory', async () => {
    api.fetchIssues.mockResolvedValue([
      {
        id: 'i1',
        issue_no: 'LOCAL-ISS-002',
        title: '虚构项目问题',
        description: '仅用于验收',
        status: 'OPEN',
        risk_level: 'LOW',
        version: 1,
      },
    ]);
    api.fetchIssueAssignmentOptions
      .mockRejectedValueOnce(new Error('network lost'))
      .mockResolvedValueOnce({
        scope: 'PROJECT',
        candidates: [
          {
            id: 'project-account',
            display_name: '虚构项目人员',
            employee_no: 'T104',
            department_code: null,
            position_code: null,
          },
        ],
      });
    const user = userEvent.setup();
    showProject();
    await user.click(await screen.findByRole('button', { name: '分派问题' }));
    expect(
      await screen.findByText('读取可分派人员失败。提交失败'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: '确认分派' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '重试读取人员' }));
    const select = await screen.findByRole('combobox', { name: '分派负责人' });
    expect(within(select).getByText('请选择有效项目成员')).toBeVisible();
    expect(within(select).getByText('虚构项目人员 · T104')).toBeVisible();
    expect(api.assignIssue).not.toHaveBeenCalled();
  });

  it('lets the project leader return a failed retest for correction without closing the issue', async () => {
    api.fetchIssues.mockResolvedValue([
      {
        id: 'i1',
        issue_no: 'LOCAL-ISS-001',
        title: '试用问题',
        description: '仅供试用',
        status: 'VERIFYING',
        risk_level: 'LOW',
        version: 4,
      },
    ]);
    const user = userEvent.setup();
    showProject();
    await user.click(
      await screen.findByRole('button', { name: '复测未通过，退回处理' }),
    );
    await user.type(
      screen.getByLabelText('复测条件与失败结果'),
      '连续试运行中重新出现误检',
    );
    await user.click(screen.getByRole('button', { name: '确认退回处理' }));
    expect(api.transitionIssue).toHaveBeenCalledWith('p1', 'i1', {
      to_status: 'RESOLVING',
      version: 4,
      verification_result: '连续试运行中重新出现误检',
    });
  });

  it('stores analysis and corrective action when sending an issue for verification', async () => {
    api.fetchIssues.mockResolvedValue([
      {
        id: 'i1',
        issue_no: 'LOCAL-ISS-001',
        title: '试用问题',
        description: '仅供试用',
        status: 'RESOLVING',
        risk_level: 'LOW',
        version: 4,
      },
    ]);
    const user = userEvent.setup();
    showProject();
    await user.click(
      await screen.findByRole('button', { name: '流转至 待验证' }),
    );
    await user.type(
      screen.getByRole('textbox', { name: '原因分析' }),
      '定位基准偏移',
    );
    await user.type(
      screen.getByRole('textbox', { name: '改善措施' }),
      '校准夹具',
    );
    await user.click(screen.getByRole('button', { name: '确认流转' }));

    expect(api.transitionIssue).toHaveBeenCalledWith('p1', 'i1', {
      to_status: 'VERIFYING',
      version: 4,
      root_cause: '定位基准偏移',
      solution: '校准夹具',
    });
  });
});
