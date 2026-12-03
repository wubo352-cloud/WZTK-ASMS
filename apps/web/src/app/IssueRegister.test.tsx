import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IssueRegisterRow, IssueWeeklyReport } from '@wztk/contracts';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IssueRegister } from './IssueRegister';

const fixtures = vi.hoisted(() => ({
  fetch: vi.fn(),
  fetchWeek: vi.fn(),
  prepareWorkbook: vi.fn(),
  download:
    vi.fn<(filename: string, rows: readonly (readonly string[])[]) => void>(),
}));

vi.mock('../shared/api/client', () => ({
  fetchIssueRegister: fixtures.fetch,
  fetchIssueWeeklyReport: fixtures.fetchWeek,
  errorMessage: () => '暂时无法读取问题',
}));
vi.mock('./issue-register-export', () => ({
  downloadIssueRegisterCsv: fixtures.download,
}));
vi.mock('./issue-weekly-xlsx', () => ({
  prepareIssueWeeklyDownload: fixtures.prepareWorkbook,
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
  owner_id: 'my-account',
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
  owner_id: 'another-account',
  closed_at: undefined,
  root_cause: undefined,
  solution: undefined,
  verification_result: undefined,
};

const anotherProject: IssueRegisterRow = {
  ...resolved,
  id: 'issue-3',
  project_id: 'project-3',
  project_no: 'LOCAL-003',
  project_name: '试用输送设备',
  issue_no: 'ISS-003',
  title: '复核定位机构',
};

function showRegister(entry = '/issues') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <IssueRegister userId="my-account" />
    </MemoryRouter>,
  );
}

async function openExportPicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '导出 CSV' }));
  return within(screen.getByRole('region', { name: '选择导出项目' }));
}

function downloadedRows() {
  expect(fixtures.download).toHaveBeenCalledTimes(1);
  expect(fixtures.download.mock.lastCall?.[0]).toMatch(/^问题台账-.*\.csv$/);
  return fixtures.download.mock.lastCall?.[1].slice(1) ?? [];
}

describe('IssueRegister', () => {
  beforeEach(() => {
    fixtures.fetch.mockReset().mockResolvedValue([resolved, pending]);
    fixtures.download.mockReset();
    fixtures.fetchWeek.mockReset();
    fixtures.prepareWorkbook.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('includes closed and open records and displays the retained resolution fields', async () => {
    const user = userEvent.setup();
    showRegister();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('上料定位偏移')).toBeVisible();
    expect(within(table).getByText('扫码等待超时')).toBeVisible();
    expect(
      within(table).getByRole('link', { name: '扫码等待超时' }),
    ).toHaveAttribute(
      'href',
      '/projects/project-2?issue=issue-2#issue-issue-2',
    );
    await user.click(within(table).getByLabelText('复盘明细 ISS-001'));
    expect(within(table).getByText('更换工装后基准未重新标定')).toBeVisible();
    expect(within(table).getByText('复测尺寸合格')).toBeVisible();
  });

  it('combines Shanghai-date work filters with the current CSV export', async () => {
    vi.setSystemTime(new Date('2026-12-02T16:30:00Z'));
    const user = userEvent.setup();
    fixtures.fetch.mockResolvedValue([
      resolved,
      {
        ...pending,
        id: 'today',
        issue_no: 'ISS-TODAY',
        title: '本人今日到期',
        owner_id: 'my-account',
        due_on: '2026-12-03',
      },
      {
        ...pending,
        id: 'unassigned',
        issue_no: 'ISS-UNASSIGNED',
        title: '未分派且逾期',
        owner_id: undefined,
        owner_name: undefined,
        due_on: '2026-12-02',
      },
      {
        ...pending,
        id: 'verify-other',
        issue_no: 'ISS-VERIFY',
        title: '同名同事待验证',
        status: 'VERIFYING',
        due_on: '2026-12-04',
      },
    ]);
    const view = showRegister();
    const table = within(await screen.findByRole('table'));
    const shortcuts = within(
      screen.getByRole('group', { name: '问题快捷筛选' }),
    );
    expect(table.getByText('ISS-001')).toBeVisible();

    for (const [filter, included] of [
      ['我的待处理', 'ISS-TODAY'],
      ['未分派', 'ISS-UNASSIGNED'],
      ['今日到期', 'ISS-TODAY'],
      ['已逾期', 'ISS-UNASSIGNED'],
      ['待验证', 'ISS-VERIFY'],
    ] as const) {
      const button = shortcuts.getByRole('button', {
        name: new RegExp(`^${filter}$`),
      });
      await user.click(button);
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(table.getByText(included)).toBeVisible();
      expect(table.getAllByRole('row')).toHaveLength(2);
    }

    await user.click(shortcuts.getByRole('button', { name: '今日到期' }));
    const cardList = view.container.querySelector('.issue-queue-cards');
    expect(cardList?.textContent).toContain('虚构工程师');
    expect(cardList?.textContent).toContain('2026-12-03');
    expect(cardList?.textContent).toContain('待分析');
    expect(cardList?.querySelector('a')).toHaveAttribute(
      'href',
      '/projects/project-2?issue=today#issue-today',
    );
    const picker = await openExportPicker(user);
    expect(picker.queryByRole('checkbox', { name: /LOCAL-001/ })).toBeNull();
    await user.click(picker.getByRole('checkbox', { name: /LOCAL-002/ }));
    await user.click(picker.getByRole('button', { name: '确认导出' }));
    expect(downloadedRows().map((row) => row[2])).toEqual(['ISS-TODAY']);
  });

  it('uses closing events, not current status, for the closure-date filter and CSV', async () => {
    const user = userEvent.setup();
    fixtures.fetch.mockResolvedValue([
      resolved,
      {
        ...pending,
        closed_events_at: ['2026-12-02T16:01:00Z'],
        equipment: '示例压机',
        station: '装配工位',
      },
    ]);
    showRegister('/issues?project=project-2&queue=open');
    await screen.findByRole('table');
    await user.click(screen.getByText('按负责人、设备、工位或日期筛选'));
    await user.selectOptions(
      screen.getByRole('combobox', { name: '设备' }),
      '示例压机',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '工位' }),
      '装配工位',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '负责人' }),
      'another-account',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '时间口径' }),
      'closed',
    );
    fireEvent.change(screen.getByLabelText('筛选开始日期'), {
      target: { value: '2026-12-03' },
    });
    fireEvent.change(screen.getByLabelText('筛选结束日期'), {
      target: { value: '2026-12-03' },
    });

    expect(
      within(screen.getByRole('table')).getByText('ISS-002'),
    ).toBeVisible();
    const picker = await openExportPicker(user);
    expect(picker.queryByRole('checkbox', { name: /LOCAL-001/ })).toBeNull();
    expect(picker.getByRole('checkbox', { name: /LOCAL-002/ })).toBeChecked();
    await user.click(picker.getByRole('button', { name: '确认导出' }));
    expect(downloadedRows().map((row) => [row[2], ...row.slice(-2)])).toEqual([
      ['ISS-002', '示例压机', '装配工位'],
    ]);
  });

  it('previews historical end-state and exports only selected projects to XLSX', async () => {
    vi.setSystemTime(new Date('2026-12-02T16:30:00Z'));
    const week: IssueWeeklyReport = {
      start: '2026-11-27',
      end: '2026-12-03',
      timezone: 'Asia/Shanghai',
      projects: [
        {
          id: resolved.project_id,
          project_no: resolved.project_no,
          name: resolved.project_name,
        },
        {
          id: pending.project_id,
          project_no: pending.project_no,
          name: pending.project_name,
        },
      ],
      rows: [
        {
          ...resolved,
          initial_status: 'OPEN',
          opening_status: 'VERIFYING',
          closing_status: 'VERIFYING',
          reported_in_period: false,
          closed_count: 0,
          reopened_count: 0,
          closed_in_period_at: [],
          reopened_in_period_at: [],
          legacy_history: false,
        },
        {
          ...pending,
          initial_status: 'OPEN',
          closing_status: 'OPEN',
          reported_in_period: true,
          closed_count: 1,
          reopened_count: 1,
          closed_in_period_at: ['2026-12-03T04:00:00Z'],
          reopened_in_period_at: ['2026-12-03T05:00:00Z'],
          legacy_history: false,
        },
      ],
      totals: { opening: 1, created: 1, closed: 1, reopened: 1, closing: 2 },
    };
    fixtures.fetchWeek.mockResolvedValue(week);
    fixtures.prepareWorkbook.mockImplementation((filename: string) => ({
      filename,
      url: 'blob:weekly-download',
      retain: vi.fn(),
      release: vi.fn(),
    }));
    const user = userEvent.setup();
    showRegister('/issues?project=project-2');
    await user.click(screen.getByText('问题周报与 Excel 导出'));
    await user.click(screen.getByRole('button', { name: '生成周报预览' }));
    const choice = within(
      await screen.findByRole('group', { name: '周报项目' }),
    );
    expect(
      choice.getByRole('checkbox', { name: /LOCAL-001/ }),
    ).not.toBeChecked();
    expect(choice.getByRole('checkbox', { name: /LOCAL-002/ })).toBeChecked();
    await user.selectOptions(
      screen.getByRole('combobox', { name: '期末状态' }),
      'OPEN',
    );
    const download = await screen.findByRole('link', { name: '下载周报 XLSX' });
    expect(download).toHaveAttribute(
      'download',
      '问题周报-2026-11-27-2026-12-03.xlsx',
    );
    expect(download).toHaveAttribute('href', 'blob:weekly-download');
    expect(fixtures.fetchWeek).toHaveBeenCalledWith(
      week.start,
      week.end,
      expect.any(AbortSignal),
    );
    expect(fixtures.prepareWorkbook).toHaveBeenLastCalledWith(
      '问题周报-2026-11-27-2026-12-03.xlsx',
      expect.arrayContaining([
        expect.objectContaining({
          name: '问题明细',
          rows: [
            expect.any(Array),
            expect.arrayContaining([
              'ISS-002',
              '2026-12-03 12:00',
              '2026-12-03 13:00',
            ]),
          ],
        }),
      ]),
    );
  });

  it('requires the user to pick a project and exports only that project', async () => {
    const user = userEvent.setup();
    showRegister();
    await screen.findByRole('table');

    const picker = await openExportPicker(user);
    const assembly = picker.getByRole('checkbox', {
      name: /LOCAL-001.*试用装配设备/,
    });
    const inspection = picker.getByRole('checkbox', {
      name: /LOCAL-002.*试用检测设备/,
    });
    const confirm = picker.getByRole('button', { name: '确认导出' });

    expect(assembly).not.toBeChecked();
    expect(inspection).not.toBeChecked();
    expect(confirm).toBeDisabled();
    expect(fixtures.download).not.toHaveBeenCalled();

    await user.click(inspection);
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(downloadedRows().map((row) => row[2])).toEqual(['ISS-002']);
  });

  it('preselects the project from the URL and keeps every non-project filter for export', async () => {
    const user = userEvent.setup();
    fixtures.fetch.mockResolvedValue([
      resolved,
      pending,
      anotherProject,
      {
        ...anotherProject,
        id: 'issue-risk',
        issue_no: 'ISS-RISK',
        risk_level: 'LOW',
      },
      {
        ...anotherProject,
        id: 'issue-status',
        issue_no: 'ISS-STATUS',
        status: 'OPEN',
      },
      {
        ...anotherProject,
        id: 'issue-category',
        issue_no: 'ISS-CATEGORY',
        category: 'SOFTWARE',
      },
      {
        ...anotherProject,
        id: 'issue-keyword',
        issue_no: 'ISS-KEYWORD',
        title: '清点工件',
        description: '排查混料',
      },
    ]);
    showRegister('/issues?project=project-1');
    const table = await screen.findByRole('table');
    expect(within(table).queryByText('扫码等待超时')).toBeNull();
    expect(within(table).queryByText('复核定位机构')).toBeNull();
    await user.type(
      screen.getByRole('searchbox', { name: '搜索问题' }),
      '定位',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '状态' }),
      'CLOSED',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '风险' }),
      'HIGH',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: '类别' }),
      'MECHANICAL',
    );

    const picker = await openExportPicker(user);
    expect(
      picker.getByRole('checkbox', { name: /LOCAL-001.*试用装配设备/ }),
    ).toBeChecked();
    expect(picker.queryByRole('checkbox', { name: /LOCAL-002/ })).toBeNull();
    const conveyor = picker.getByRole('checkbox', {
      name: /LOCAL-003.*试用输送设备/,
    });
    expect(conveyor).not.toBeChecked();
    await user.click(conveyor);
    await user.click(picker.getByRole('button', { name: '确认导出' }));

    const rows = downloadedRows();
    expect(rows.map((row) => row[2]).sort()).toEqual(['ISS-001', 'ISS-003']);
    expect(rows.find((row) => row[2] === 'ISS-001')).toEqual(
      expect.arrayContaining([
        '更换工装后基准未重新标定',
        '重新标定并补充换型点检',
        '复测尺寸合格',
        '2026-12-02 10:01',
      ]),
    );
    expect(screen.getByRole('combobox', { name: '项目' })).toHaveValue(
      'project-1',
    );
  });

  it('exports all issues for multiple selected projects across pages', async () => {
    const user = userEvent.setup();
    fixtures.fetch.mockResolvedValue([
      resolved,
      ...Array.from({ length: 29 }, (_, index) => ({
        ...pending,
        id: `issue-page-${index}`,
        issue_no: `ISS-PAGE-${index}`,
      })),
      anotherProject,
    ]);
    showRegister();
    const table = await screen.findByRole('table');
    expect(screen.getByText('第 1 / 2 页')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText('第 2 / 2 页')).toBeVisible();
    expect(within(table).queryByText('ISS-PAGE-0')).toBeNull();

    const picker = await openExportPicker(user);
    await user.click(
      picker.getByRole('checkbox', { name: /LOCAL-001.*试用装配设备/ }),
    );
    await user.click(
      picker.getByRole('checkbox', { name: /LOCAL-002.*试用检测设备/ }),
    );
    await user.click(picker.getByRole('button', { name: '确认导出' }));

    expect(
      downloadedRows()
        .map((row) => row[2])
        .sort(),
    ).toEqual(
      [
        'ISS-001',
        ...Array.from({ length: 29 }, (_, index) => `ISS-PAGE-${index}`),
      ].sort(),
    );
  });
});
