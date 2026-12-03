import type {
  DashboardSummary,
  ProjectDetail,
  ProjectStageSummary,
} from '@wztk/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

import { fetchDashboard, updateProjectStage } from '../shared/api/client';
import { DashboardPage } from './DashboardPage';
import { ProjectMilestones } from './ProjectManagement';

vi.mock('../shared/api/client', () => ({
  fetchDashboard: vi.fn(),
  updateProjectStage: vi.fn(),
  errorMessage: () => '操作失败',
}));

const stage = {
  id: 'stage-1',
  sequence: 1,
  name: '联机试运行',
  status: 'IN_PROGRESS',
  planned_end_on: '2026-12-02',
  expected_end_on: '2026-12-05',
  blocker: '等待下批样件',
  next_action: '项目经理确认样件到货日期',
  owner: { id: 'manager', display_name: '虚构项目经理' },
  version: 2,
} satisfies ProjectStageSummary;

const project = {
  id: 'project',
  project_no: 'P-1',
  name: '虚构现场项目',
  manager_id: 'manager',
  manager: { id: 'manager', display_name: '虚构项目经理' },
  customer_id: 'customer',
  customer: { id: 'customer', customer_code: 'C-1', name: '虚构客户' },
  status: 'NORMAL',
  risk_level: 'NONE',
  members: [],
  stages: [stage],
  version: 1,
} satisfies ProjectDetail;

const summary = {
  business_date: '2026-12-03',
  timezone: 'Asia/Shanghai',
  project_total: 1,
  normal_project_total: 1,
  risk_project_total: 0,
  abnormal_project_total: 0,
  today_report_total: 1,
  open_issue_total: 4,
  overdue_task_total: 0,
  project_status_counts: {
    NORMAL: 1,
    RISK: 0,
    ABNORMAL: 0,
    COMPLETED: 0,
    ARCHIVED: 0,
  },
  issue_status_counts: {
    OPEN: 0,
    ANALYZING: 2,
    RESOLVING: 1,
    VERIFYING: 1,
    CLOSED: 0,
  },
  report_activity: [],
  risk_projects: [],
  workflow_attention: {
    overdue_high_risk_issue_total: 2,
    awaiting_verification_total: 1,
    at_risk_stage_total: 1,
    at_risk_stages: [
      {
        id: stage.id,
        name: stage.name,
        project_id: project.id,
        project_no: project.project_no,
        project_name: project.name,
        planned_end_on: stage.planned_end_on,
        expected_end_on: stage.expected_end_on,
        blocker: stage.blocker,
        reason: 'OVERDUE',
      },
    ],
  },
} satisfies DashboardSummary;

it('shows milestone dates and blockers to read-only roles', () => {
  render(
    <ProjectMilestones
      project={project}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  expect(screen.getByRole('region', { name: '项目里程碑' })).toBeVisible();
  const article = screen.getByRole('article');
  expect(article).toHaveAttribute('id', 'stage-stage-1');
  expect(article).toHaveTextContent('等待下批样件');
  expect(article).toHaveTextContent('2026-12-05');
  expect(article).toHaveTextContent('虚构项目经理');
  expect(
    screen.queryByRole('button', { name: '编辑阶段' }),
  ).not.toBeInTheDocument();
});

it('sends revised forecast and milestone acceptance using the saved version', async () => {
  const user = userEvent.setup();
  const reload = vi.fn().mockResolvedValue(undefined);
  vi.mocked(updateProjectStage).mockResolvedValue(stage);
  render(<ProjectMilestones project={project} canManage onChanged={reload} />);
  await user.click(screen.getByRole('button', { name: '编辑阶段' }));
  await user.selectOptions(
    screen.getByRole('combobox', { name: '阶段状态' }),
    'DONE',
  );
  const evidence = screen.getByRole('textbox', { name: '验收依据' });
  expect(evidence).toBeRequired();
  await user.type(evidence, '虚构验收记录 1');
  await user.click(screen.getByRole('button', { name: '保存阶段' }));
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(updateProjectStage).toHaveBeenCalledWith(project.id, stage.id, {
    version: 2,
    status: 'DONE',
    owner_id: stage.owner.id,
    planned_end_on: stage.planned_end_on,
    expected_end_on: stage.expected_end_on,
    blocker: stage.blocker,
    next_action: stage.next_action,
    acceptance_evidence: '虚构验收记录 1',
  });
});

it('links each attention queue and the precise stage from the executive board', async () => {
  vi.mocked(fetchDashboard).mockResolvedValue(summary);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
  const attention = await screen.findByRole('region', { name: '管理待办' });
  const content = within(attention);
  expect(content.getByRole('link', { name: /未关闭问题/ })).toHaveAttribute(
    'href',
    '/issues?queue=open',
  );
  expect(content.getByRole('link', { name: /逾期高风险问题/ })).toHaveAttribute(
    'href',
    '/issues?queue=overdue-high-risk',
  );
  expect(content.getByRole('link', { name: /待验证问题/ })).toHaveAttribute(
    'href',
    '/issues?status=VERIFYING',
  );
  await user.click(content.getByText('有风险的项目阶段（1）'));
  expect(
    content.getByRole('link', { name: /虚构现场项目 · 联机试运行/ }),
  ).toHaveAttribute('href', '/projects/project#stage-stage-1');
});
