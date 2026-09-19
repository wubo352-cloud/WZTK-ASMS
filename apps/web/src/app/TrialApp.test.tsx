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
  fetchReports: vi.fn(),
  fetchIssues: vi.fn(),
  createReport: vi.fn(),
  createIssue: vi.fn(),
}));

vi.mock('../shared/api/client', () => ({
  ...api,
  errorMessage: () => '提交失败',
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
    api.fetchReports.mockResolvedValue([]);
    api.fetchIssues.mockResolvedValue([]);
    api.createReport.mockResolvedValue({ id: 'r1' });
    api.createIssue.mockResolvedValue({ id: 'i1' });
  });

  afterEach(() => cleanup());

  function showProject() {
    return render(
      <MemoryRouter initialEntries={['/projects/p1']}>
        <TrialApp />
      </MemoryRouter>,
    );
  }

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
});
