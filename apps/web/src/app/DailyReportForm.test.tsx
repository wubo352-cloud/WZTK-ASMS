import type {
  DailyReportSummary,
  IssueSummary,
  ProjectDetail,
} from '@wztk/contracts';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createReport } from '../shared/api/client';
import { DailyReportForm } from './DailyReportForm';

vi.mock('../shared/api/client', () => ({
  createReport: vi.fn(),
  errorMessage: () => '测试连接中断',
}));

const project = {
  id: 'project-1',
  project_no: 'P001',
  name: '虚构调试项目',
  customer_id: 'customer',
  manager_id: 'manager',
  status: 'NORMAL',
  risk_level: 'NONE',
  version: 1,
  customer: { id: 'customer', customer_code: 'C01', name: '虚构客户' },
  manager: { id: 'manager', display_name: '项目经理' },
  members: [],
  stages: [
    { id: 'stage-1', name: '已验收阶段', sequence: 1, status: 'DONE' },
    { id: 'stage-2', name: '联机试运行', sequence: 2, status: 'IN_PROGRESS' },
  ],
} satisfies ProjectDetail;

const issue = {
  id: 'issue-1',
  issue_no: 'ISS-001',
  project_id: project.id,
  creator_id: 'engineer',
  title: '送料感应异常',
  description: '送料感应偶发异常',
  status: 'OPEN',
  category: 'ELECTRICAL',
  risk_level: 'MEDIUM',
  version: 1,
} satisfies IssueSummary;

const report = {
  id: 'report-1',
  project_id: project.id,
  stage_id: 'stage-2',
  author_id: 'engineer',
  report_date: '2026-12-02',
  work_type: 'ONSITE',
  content: '完成传感器复测',
  problem_flag: true,
  tomorrow_plan: '重复三次并记录',
  submitted_at: '2026-12-02T09:00:00.000Z',
  version: 1,
} satisfies DailyReportSummary;

const api = vi.mocked(createReport);

function showForm(userId = 'engineer') {
  const onCreated = vi.fn();
  const onStartIssue = vi.fn();
  const view = render(
    <DailyReportForm
      project={project}
      userId={userId}
      issues={[issue]}
      lastReport={report}
      onCreated={onCreated}
      onStartIssue={onStartIssue}
    />,
  );
  return { ...view, onCreated, onStartIssue, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
  api.mockReset();
  api.mockResolvedValue(report);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DailyReportForm drafts', () => {
  it('prefills the active stage, keeps progress optional, and restores a draft only for its owner', async () => {
    const first = showForm();
    await first.user.click(screen.getByRole('button', { name: '+ 新建日报' }));
    expect(screen.getByRole('combobox', { name: '项目阶段' })).toHaveValue(
      'stage-2',
    );
    expect(screen.getByRole('spinbutton', { name: '完成进度' })).toHaveValue(
      null,
    );

    await first.user.click(
      screen.getByRole('button', { name: '将上一份的明日计划带入今日工作' }),
    );
    await first.user.type(
      screen.getByRole('textbox', { name: '明日计划' }),
      '安排客户复验',
    );
    expect(screen.getByRole('status')).toHaveTextContent('草稿已保存在此设备');
    first.unmount();

    const other = showForm('other');
    await other.user.click(screen.getByRole('button', { name: '+ 新建日报' }));
    expect(screen.getByRole('textbox', { name: '今日工作' })).toHaveValue('');
    other.unmount();

    const reopened = showForm();
    await reopened.user.click(
      screen.getByRole('button', { name: '继续填写日报' }),
    );
    expect(screen.getByRole('textbox', { name: '今日工作' })).toHaveValue(
      report.tomorrow_plan,
    );
    expect(screen.getByRole('textbox', { name: '明日计划' })).toHaveValue(
      '安排客户复验',
    );
  });

  it('retries the same request and issue selections after a lost response and clears the successful draft', async () => {
    api.mockRejectedValueOnce(new Error('connection lost'));
    const first = showForm();
    await first.user.click(screen.getByRole('button', { name: '+ 新建日报' }));
    await first.user.type(
      screen.getByRole('textbox', { name: '今日工作' }),
      '检查控制回路',
    );
    await first.user.type(
      screen.getByRole('textbox', { name: '明日计划' }),
      '观察重复错误',
    );
    await first.user.click(screen.getByRole('checkbox', { name: '存在问题' }));
    await first.user.click(screen.getByText('关联本项目已有问题（已选 0 项）'));
    await first.user.click(
      screen.getByRole('checkbox', { name: 'ISS-001 · 送料感应异常' }),
    );
    await first.user.click(screen.getByRole('button', { name: '提交日报' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('测试连接中断');
    const firstPayload = api.mock.calls[0]?.[1];
    expect(firstPayload).toMatchObject({
      issue_ids: [issue.id],
      problem_flag: true,
    });
    expect(firstPayload?.progress_percent).toBeUndefined();
    first.unmount();

    const reopened = showForm();
    expect(screen.getByRole('textbox', { name: '今日工作' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('上次提交结果待确认');
    await reopened.user.click(screen.getByRole('button', { name: '提交日报' }));
    await waitFor(() =>
      expect(reopened.onCreated).toHaveBeenCalledWith(report),
    );
    expect(api.mock.calls[1]?.[1]).toEqual(firstPayload);
    reopened.unmount();

    showForm();
    expect(screen.getByRole('button', { name: '+ 新建日报' })).toBeVisible();
  });

  it('retains current inputs if local storage rejects writes and submits before opening the issue form', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const form = showForm();
    await form.user.click(screen.getByRole('button', { name: '+ 新建日报' }));
    await form.user.type(
      screen.getByRole('textbox', { name: '今日工作' }),
      '检查接口',
    );
    await form.user.type(
      screen.getByRole('textbox', { name: '明日计划' }),
      '复查记录',
    );
    await form.user.click(screen.getByRole('checkbox', { name: '存在问题' }));
    expect(screen.getByRole('status')).toHaveTextContent('浏览器无法保存草稿');
    expect(screen.getByRole('textbox', { name: '今日工作' })).toHaveValue(
      '检查接口',
    );

    await form.user.click(
      screen.getByRole('button', { name: '提交日报并继续录入问题' }),
    );
    await waitFor(() => expect(form.onStartIssue).toHaveBeenCalledWith(report));
    expect(api).toHaveBeenCalledWith(
      project.id,
      expect.objectContaining({
        content: '检查接口',
        problem_flag: true,
      }),
    );
  });
});
