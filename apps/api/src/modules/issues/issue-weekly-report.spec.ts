import type { IssueRegisterRow, IssueStatus } from '@wztk/contracts';

import {
  buildWeeklyIssueRow,
  parseIssueReportPeriod,
  summarizeIssueWeek,
} from './issue-weekly-report';

const now = new Date('2026-12-12T09:00:00.000Z');
const issue: IssueRegisterRow = {
  id: 'issue',
  project_id: 'project',
  project_no: 'TEST-01',
  project_name: '测试项目',
  issue_no: 'TEST-ISS-01',
  title: '虚构问题',
  description: '测试',
  category: 'SOFTWARE',
  risk_level: 'LOW',
  created_at: '2026-12-01T03:00:00.000Z',
  discovered_at: '2026-12-01T03:00:00.000Z',
  updated_at: '2026-12-12T03:00:00.000Z',
  status: 'OPEN',
};

function event(
  action: string,
  from: IssueStatus | null,
  to: IssueStatus,
  date: string,
) {
  return {
    action,
    from_status: from,
    to_status: to,
    created_at: new Date(date),
  };
}

describe('Shanghai weekly problem report', () => {
  it('uses inclusive Shanghai days and rejects reversed, future, or invalid spans', () => {
    expect(
      parseIssueReportPeriod('2026-12-07', '2026-12-12', now),
    ).toMatchObject({
      lower: Date.parse('2026-12-06T16:00:00.000Z'),
      upper: Date.parse('2026-12-12T16:00:00.000Z'),
    });
    expect(() =>
      parseIssueReportPeriod('2026-12-12', '2026-12-07', now),
    ).toThrow();
    expect(() =>
      parseIssueReportPeriod('2026-12-07', '2026-12-13', now),
    ).toThrow();
    expect(() =>
      parseIssueReportPeriod('2026-02-30', '2026-12-07', now),
    ).toThrow();
  });

  it('counts a close and reopen on the same day and keeps initial, period end, and current status separate', () => {
    const history = [
      event('CREATE', null, 'OPEN', issue.created_at),
      event('TRANSITION', 'OPEN', 'ANALYZING', '2026-12-03T01:00:00.000Z'),
      event('TRANSITION', 'ANALYZING', 'RESOLVING', '2026-12-03T02:00:00.000Z'),
      event('TRANSITION', 'RESOLVING', 'VERIFYING', '2026-12-05T01:00:00.000Z'),
      event('CLOSE', 'VERIFYING', 'CLOSED', '2026-12-06T16:00:00.000Z'),
      event('REOPEN', 'CLOSED', 'OPEN', '2026-12-07T01:00:00.000Z'),
      event('TRANSITION', 'OPEN', 'ANALYZING', '2026-12-09T01:00:00.000Z'),
    ];
    const row = buildWeeklyIssueRow(
      { ...issue, status: 'ANALYZING' },
      history,
      parseIssueReportPeriod('2026-12-07', '2026-12-08', now),
    );
    expect(row).toMatchObject({
      initial_status: 'OPEN',
      opening_status: 'VERIFYING',
      closing_status: 'OPEN',
      status: 'ANALYZING',
      closed_count: 1,
      reopened_count: 1,
      reported_in_period: false,
      legacy_history: false,
    });
    expect(summarizeIssueWeek([row])).toEqual({
      opening: 1,
      created: 0,
      closed: 1,
      reopened: 1,
      closing: 1,
    });
  });

  it('uses the recorded prior state to order a close and reopen at the same millisecond', () => {
    const at = '2026-12-07T00:00:00.000Z';
    const row = buildWeeklyIssueRow(
      issue,
      [
        event('CREATE', null, 'OPEN', issue.created_at),
        event('TRANSITION', 'OPEN', 'VERIFYING', '2026-12-05T01:00:00.000Z'),
        event('REOPEN', 'CLOSED', 'OPEN', at),
        event('CLOSE', 'VERIFYING', 'CLOSED', at),
      ],
      parseIssueReportPeriod('2026-12-07', '2026-12-07', now),
    );
    expect(row).toMatchObject({
      closing_status: 'OPEN',
      closed_in_period_at: [at],
      reopened_in_period_at: [at],
      legacy_history: false,
    });
  });

  it('counts reported issues by creation time and uses a dated legacy closed snapshot without counting a duplicate', () => {
    const createdAt = '2026-12-06T16:00:00.000Z';
    const closedAt = '2026-12-08T15:59:59.999Z';
    const period = parseIssueReportPeriod('2026-12-07', '2026-12-08', now);
    const row = buildWeeklyIssueRow(
      {
        ...issue,
        status: 'CLOSED',
        created_at: createdAt,
        closed_at: closedAt,
      },
      [],
      period,
    );
    expect(row).toMatchObject({
      closed_count: 1,
      reported_in_period: true,
      closing_status: 'CLOSED',
      legacy_history: true,
    });
    expect(row.opening_status).toBeUndefined();
    expect(summarizeIssueWeek([row])).toEqual({
      opening: 0,
      created: 1,
      closed: 1,
      reopened: 0,
      closing: 0,
    });

    const audited = buildWeeklyIssueRow(
      row,
      [
        event('CREATE', null, 'OPEN', createdAt),
        event('CLOSE', 'OPEN', 'CLOSED', closedAt),
      ],
      period,
    );
    expect(audited.closed_count).toBe(1);
  });
});
