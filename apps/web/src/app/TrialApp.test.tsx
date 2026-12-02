import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ProjectDetail, UserSummary } from '@wztk/contracts';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrialApp } from './TrialApp';

const api = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  fetchProjects: vi.fn(),
  fetchProject: vi.fn(),
  fetchProjectMemberOptions: vi.fn(),
  addProjectMember: vi.fn(),
  addProjectMemberByName: vi.fn(),
  fetchReports: vi.fn(),
  fetchIssues: vi.fn(),
  createReport: vi.fn(),
  createIssue: vi.fn(),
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

describe('TrialApp local forms', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.restoreSession.mockResolvedValue(manager);
    api.fetchProjects.mockResolvedValue([project]);
    api.fetchProject.mockResolvedValue(project);
    api.fetchProjectMemberOptions.mockResolvedValue([]);
    api.addProjectMember.mockResolvedValue({});
    api.addProjectMemberByName.mockResolvedValue({});
    api.fetchReports.mockResolvedValue([]);
    api.fetchIssues.mockResolvedValue([]);
    api.createReport.mockResolvedValue({ id: 'r1' });
    api.createIssue.mockResolvedValue({ id: 'i1' });
    api.transitionIssue.mockResolvedValue({ id: 'i1' });
  });

  afterEach(() => cleanup());

  function showProject() {
    return render(
      <MemoryRouter initialEntries={['/projects/p1']}>
        <TrialApp />
      </MemoryRouter>,
    );
  }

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
    await user.click(await screen.findByText('项目设置、阶段和成员'));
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
    await user.click(await screen.findByText('项目设置、阶段和成员'));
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
    await user.click(screen.getByRole('button', { name: '提交问题' }));

    await waitFor(() => expect(api.createIssue).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '提交问题' })).toBeNull(),
    );
    expect(screen.queryByText('提交失败')).toBeNull();
  });

  it('does not offer an engineer the Dashboard route', async () => {
    api.restoreSession.mockResolvedValue({
      ...manager,
      role_code: 'ENGINEER',
    });
    showProject();
    await screen.findByRole('heading', { name: project.name });

    expect(screen.queryByRole('link', { name: 'Dashboard' })).toBeNull();
  });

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
