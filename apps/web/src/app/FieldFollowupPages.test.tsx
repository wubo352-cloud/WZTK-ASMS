import type {
  IssueLesson,
  IssueReminder,
  MilestoneAcceptance,
} from '@wztk/contracts';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FieldFollowupPage, IssueLessonsPage } from './FieldFollowupPages';

const api = vi.hoisted(() => ({
  errorMessage: vi.fn(),
  fetchAcceptanceArchive: vi.fn(),
  fetchIssueLessons: vi.fn(),
  fetchIssueReminders: vi.fn(),
  markIssueReminderRead: vi.fn(),
}));
vi.mock('../shared/api/client', () => api);

const reminder: IssueReminder = {
  id: 'issue:VERIFY_FAILED:log',
  kind: 'VERIFY_FAILED',
  issue_id: 'issue',
  issue_no: 'ISS-0177',
  title: '定位工装复测异常',
  project_id: 'assembly',
  project_no: 'P001',
  project_name: '一号线',
  risk_level: 'HIGH',
  status: 'RESOLVING',
};

const lesson: IssueLesson = {
  issue_id: 'before',
  issue_no: 'ISS-0102',
  title: '装夹定位偏差',
  description: '空载循环偶发偏移。',
  category: 'MECHANICAL',
  equipment: '装配机',
  station: '定位站',
  alarm_code: 'E101',
  project_id: 'older',
  project_no: 'P002',
  project_name: '二号线',
  root_cause: '更换工装后基准未重新标定',
  verification_result: '复测尺寸合格',
};
const milestone: MilestoneAcceptance = {
  stage_id: 'acceptance-stage',
  stage_name: '试产验收',
  project_id: 'assembly',
  project_no: 'P001',
  project_name: '一号线',
  acceptance_evidence: '客户签字记录 004',
};
const meta = { request_id: 'request', page: 1, page_size: 20, total: 1 };

describe('field follow-up pages', () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.resetAllMocks();
    api.fetchIssueReminders.mockResolvedValue([reminder]);
    api.fetchIssueLessons.mockResolvedValue({ data: [lesson], meta });
    api.fetchAcceptanceArchive.mockResolvedValue({ data: [milestone], meta });
  });

  it('links to the exact issue and retains read reminders under the all checkbox', async () => {
    const user = userEvent.setup();
    api.markIssueReminderRead.mockResolvedValue({
      id: reminder.id,
      read_at: '2026-12-03T10:00:00Z',
    });
    render(
      <MemoryRouter>
        <FieldFollowupPage />
      </MemoryRouter>,
    );

    const issue = await screen.findByRole('link', { name: '定位工装复测异常' });
    expect(issue).toHaveAttribute(
      'href',
      '/projects/assembly?issue=issue#issue-issue',
    );
    await user.click(
      screen.getByRole('button', { name: /复测退回 ISS-0177 标为已读/ }),
    );
    expect(await screen.findByText('当前没有未读提醒。')).toBeVisible();
    expect(api.markIssueReminderRead).toHaveBeenCalledWith(reminder.id);
    await user.click(screen.getByRole('checkbox', { name: '仅看未读' }));
    expect(screen.getByText('已读', { exact: true })).toBeVisible();
    expect(screen.getByRole('link', { name: reminder.title })).toBeVisible();
  });

  it('opens a personal assignment directly without opening the parent project', async () => {
    const user = userEvent.setup();
    const onAssignmentRead = vi.fn();
    const title = '跨部门设备报警';
    api.fetchIssueReminders.mockResolvedValue([
      { ...reminder, title, kind: 'ASSIGNED', personal: true },
    ]);
    api.markIssueReminderRead.mockResolvedValue({
      id: reminder.id,
      read_at: '2026-12-03T10:00:00Z',
    });
    render(
      <MemoryRouter>
        <FieldFollowupPage onAssignmentRead={onAssignmentRead} />
      </MemoryRouter>,
    );
    expect(await screen.findByText('已分派给我')).toBeVisible();
    expect(await screen.findByRole('link', { name: title })).toHaveAttribute(
      'href',
      '/assigned-issues/assembly/issue',
    );
    await user.click(
      screen.getByRole('button', { name: /已分派给我 ISS-0177 标为已读/ }),
    );
    expect(onAssignmentRead).toHaveBeenCalledOnce();
  });

  it('updates an open inbox on focus and preserves read status through a stale response', async () => {
    const user = userEvent.setup();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const assignment: IssueReminder = {
      ...reminder,
      id: 'issue:ASSIGNED:log',
      kind: 'ASSIGNED',
      personal: true,
    };
    let releasePoll: (value: IssueReminder[]) => void = () => undefined;
    const stalePoll = new Promise<IssueReminder[]>((resolve) => {
      releasePoll = resolve;
    });
    api.fetchIssueReminders
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([assignment])
      .mockReturnValueOnce(stalePoll);
    api.markIssueReminderRead.mockResolvedValue({
      id: assignment.id,
      read_at: '2026-12-03T10:00:00Z',
    });
    try {
      render(
        <MemoryRouter>
          <FieldFollowupPage />
        </MemoryRouter>,
      );
      expect(await screen.findByText('当前没有未读提醒。')).toBeVisible();
      fireEvent.focus(window);
      expect(await screen.findByText('已分派给我')).toBeVisible();

      fireEvent.focus(window);
      expect(api.fetchIssueReminders).toHaveBeenCalledTimes(3);
      await user.click(
        screen.getByRole('button', { name: /已分派给我 ISS-0177 标为已读/ }),
      );
      expect(await screen.findByText('当前没有未读提醒。')).toBeVisible();
      await act(async () => releasePoll([assignment]));
      expect(screen.getByText('当前没有未读提醒。')).toBeVisible();
    } finally {
      hidden.mockRestore();
    }
  });

  it('searches verified cases and switches to the linked milestone archive', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <IssueLessonsPage />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('link', { name: lesson.title }),
    ).toHaveAttribute('href', '/projects/older?issue=before#issue-before');
    expect(
      screen.getByText(/设备 装配机.*工位 定位站.*报警码 E101/),
    ).toBeVisible();
    await user.click(screen.getByText('查看原因、措施与验证结果'));
    expect(screen.getByText(lesson.verification_result)).toBeVisible();
    await user.type(screen.getByRole('searchbox', { name: '关键词' }), '定位');
    await user.selectOptions(
      screen.getByRole('combobox', { name: '问题类别' }),
      'MECHANICAL',
    );
    await user.click(screen.getByRole('button', { name: '搜索' }));
    expect(api.fetchIssueLessons).toHaveBeenLastCalledWith(
      { page: 1, keyword: '定位', category: 'MECHANICAL' },
      expect.anything(),
    );
    await user.click(screen.getByRole('button', { name: '里程碑验收' }));
    expect(
      await screen.findByRole('link', { name: milestone.stage_name }),
    ).toHaveAttribute('href', '/projects/assembly#stage-acceptance-stage');
    expect(screen.getByText(milestone.acceptance_evidence)).toBeVisible();
  });
});
