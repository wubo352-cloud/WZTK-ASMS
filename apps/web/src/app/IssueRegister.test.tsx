import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IssueRegisterRow } from '@wztk/contracts';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IssueRegister } from './IssueRegister';

const fixtures = vi.hoisted(() => ({
  fetch: vi.fn(),
  download: vi.fn(),
}));

vi.mock('../shared/api/client', () => ({
  fetchIssueRegister: fixtures.fetch,
  errorMessage: () => '暂时无法读取问题',
}));
vi.mock('./issue-register-export', () => ({
  downloadIssueRegisterCsv: fixtures.download,
}));

const resolved: IssueRegisterRow = {
  id: 'issue-1',
  project_id: 'project-1',
  project_no: 'LOCAL-001',
  project_name: '试用装配设备',
  issue_no: 'ISS-001',
  title: '上料定位偏移',
  description: '切换工件时定位超差',
  category: 'MECHANICAL',
  risk_level: 'HIGH',
  status: 'CLOSED',
  reporter_name: '虚构记录人',
  owner_name: '虚构工程师',
  discovered_at: '2026-12-02T02:01:00Z',
  created_at: '2026-12-02T02:01:00Z',
  updated_at: '2026-12-02T03:04:00Z',
  due_on: '2026-12-03',
  closed_at: '2026-12-02T03:04:00Z',
  root_cause: '更换工装后基准未重新标定',
  solution: '重新标定并补充换型点检',
  verification_result: '复测尺寸合格',
};

const pending: IssueRegisterRow = {
  ...resolved,
  id: 'issue-2',
  project_id: 'project-2',
  project_no: 'LOCAL-002',
  project_name: '试用检测设备',
  issue_no: 'ISS-002',
  title: '扫码等待超时',
  category: 'SOFTWARE',
  risk_level: 'MEDIUM',
  status: 'OPEN',
  closed_at: undefined,
  root_cause: undefined,
  solution: undefined,
  verification_result: undefined,
};

function showRegister(entry = '/issues') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <IssueRegister />
    </MemoryRouter>,
  );
}

describe('IssueRegister', () => {
  beforeEach(() => {
    fixtures.fetch.mockReset().mockResolvedValue([resolved, pending]);
    fixtures.download.mockReset();
  });
  afterEach(cleanup);

  it('includes closed and open records and displays the retained resolution fields', async () => {
    const user = userEvent.setup();
    showRegister();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('上料定位偏移')).toBeVisible();
    expect(within(table).getByText('扫码等待超时')).toBeVisible();
    await user.click(within(table).getByLabelText('复盘明细 ISS-001'));
    expect(within(table).getByText('更换工装后基准未重新标定')).toBeVisible();
    expect(within(table).getByText('复测尺寸合格')).toBeVisible();
  });

  it('filters by project and keyword and exports the matching rows with review fields', async () => {
    const user = userEvent.setup();
    showRegister('/issues?project=project-1');
    const table = await screen.findByRole('table');
    expect(within(table).queryByText('扫码等待超时')).toBeNull();
    await user.type(
      screen.getByRole('searchbox', { name: '搜索问题' }),
      '定位',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '状态' }),
      'CLOSED',
    );
    await user.click(screen.getByRole('button', { name: '导出 CSV' }));
    const call = fixtures.download.mock.calls[0];
    expect(call?.[0]).toMatch(/^问题台账-.*\.csv$/);
    expect(call?.[1]).toHaveLength(2);
    expect(call?.[1][1]).toContain('更换工装后基准未重新标定');
    expect(call?.[1][1]).toContain('重新标定并补充换型点检');
    expect(call?.[1][1]).toContain('复测尺寸合格');
    expect(call?.[1][1]).toContain('2026-12-02 10:01');
    await user.selectOptions(
      screen.getByRole('combobox', { name: '风险' }),
      'LOW',
    );
    expect(screen.getByRole('button', { name: '导出 CSV' })).toBeDisabled();
  });

  it('exports every matching issue across pages', async () => {
    const user = userEvent.setup();
    fixtures.fetch.mockResolvedValue(
      Array.from({ length: 29 }, (_, index) => ({
        ...pending,
        id: `issue-${index}`,
        issue_no: `ISS-${index}`,
      })),
    );
    showRegister();
    await screen.findByRole('table');
    expect(screen.getByText('第 1 / 2 页')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '导出 CSV' }));
    expect(fixtures.download.mock.calls[0]?.[1]).toHaveLength(30);
  });
});
