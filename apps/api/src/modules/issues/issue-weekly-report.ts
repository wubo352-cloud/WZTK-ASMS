import type {
  IssueRegisterRow,
  IssueStatus,
  IssueWeeklyCounts,
  IssueWeeklyRow,
} from '@wztk/contracts';

import { invalid, isoDate } from '../../common/validation/request-validation';

const dayMs = 24 * 60 * 60 * 1000;
const shanghaiOffsetMs = 8 * 60 * 60 * 1000;
const maxDays = 366;

interface ReportPeriod {
  readonly start: string;
  readonly end: string;
  readonly lower: number;
  readonly upper: number;
}

interface IssueAuditEvent {
  readonly action: string;
  readonly from_status: IssueStatus | null;
  readonly to_status: IssueStatus | null;
  readonly created_at: Date;
}

export const weeklyIssueActions = [
  'CREATE',
  'TRANSITION',
  'CLOSE',
  'REOPEN',
] as const;

export function parseIssueReportPeriod(
  start: string,
  end: string,
  now = new Date(),
): ReportPeriod {
  const firstDay = isoDate(start, 'start');
  const lastDay = isoDate(end, 'end');
  const today = new Date(now.getTime() + shanghaiOffsetMs)
    .toISOString()
    .slice(0, 10);
  if (firstDay.getUTCFullYear() < 1000) invalid('start', '年份不能早于 1000');
  if (lastDay < firstDay) invalid('end', '结束日期不能早于开始日期');
  if (end > today) invalid('end', '结束日期不能晚于北京时间今天');
  if (lastDay.getTime() - firstDay.getTime() >= maxDays * dayMs) {
    invalid('end', `统计区间最长 ${maxDays} 天`);
  }

  return {
    start,
    end,
    lower: firstDay.getTime() - shanghaiOffsetMs,
    upper: lastDay.getTime() + dayMs - shanghaiOffsetMs,
  };
}

export function buildWeeklyIssueRow(
  row: IssueRegisterRow,
  events: readonly IssueAuditEvent[],
  period: ReportPeriod,
): IssueWeeklyRow {
  const createdAt = Date.parse(row.created_at);
  const initialEvent = events.find(({ action }) => action === 'CREATE');
  const initialStatus = initialEvent?.to_status ?? 'OPEN';
  const moves = events.flatMap((event) => {
    if (event.action === 'CREATE') return [];
    const to =
      event.to_status ??
      (event.action === 'CLOSE'
        ? 'CLOSED'
        : event.action === 'REOPEN'
          ? 'OPEN'
          : null);
    return to
      ? [{ at: event.created_at.getTime(), from: event.from_status, to }]
      : [];
  });

  let legacy = !initialEvent;
  const snapshotClose =
    row.status === 'CLOSED' && row.closed_at
      ? Date.parse(row.closed_at)
      : undefined;
  const lastNonClosedAt = moves.reduce(
    (latest, move) =>
      move.to !== 'CLOSED' ? Math.max(latest, move.at) : latest,
    -Infinity,
  );
  const hasFinalClosure = moves.some(
    (move) => move.to === 'CLOSED' && move.at >= lastNonClosedAt,
  );
  if (snapshotClose !== undefined && !hasFinalClosure) {
    if (snapshotClose < period.upper) {
      moves.push({ at: snapshotClose, from: null, to: 'CLOSED' });
      legacy = true;
    }
  } else if (
    legacy &&
    moves.length === 0 &&
    row.status !== 'OPEN' &&
    row.status !== 'CLOSED'
  ) {
    const updatedAt = Date.parse(row.updated_at);
    if (updatedAt < period.upper) {
      moves.push({ at: updatedAt, from: null, to: row.status });
    }
  }

  moves.sort((left, right) => left.at - right.at);
  let status = initialStatus;
  let openingStatus = status;
  const closedInPeriod: string[] = [];
  const reopenedInPeriod: string[] = [];
  for (let index = 0; index < moves.length; index += 1) {
    let move = moves[index]!;
    if (move.at >= period.upper) break;
    // Millisecond ties can be sorted by random IDs in SQL. When possible,
    // follow the recorded prior state instead of reversing close and reopen.
    if (move.from !== status) {
      for (
        let candidate = index + 1;
        moves[candidate]?.at === move.at;
        candidate += 1
      ) {
        const match = moves[candidate]!;
        if (match.from !== status) continue;
        moves[candidate] = move;
        moves[index] = match;
        move = match;
        break;
      }
    }
    if (move.from && move.from !== status) legacy = true;
    if (move.at < period.lower) {
      status = move.to;
      openingStatus = status;
      continue;
    }
    if (status !== 'CLOSED' && move.to === 'CLOSED') {
      closedInPeriod.push(new Date(move.at).toISOString());
    }
    if (status === 'CLOSED' && move.to !== 'CLOSED') {
      reopenedInPeriod.push(new Date(move.at).toISOString());
    }
    status = move.to;
  }

  return {
    ...row,
    initial_status: initialStatus,
    ...(createdAt < period.lower ? { opening_status: openingStatus } : {}),
    closing_status: status,
    reported_in_period: createdAt >= period.lower && createdAt < period.upper,
    closed_count: closedInPeriod.length,
    reopened_count: reopenedInPeriod.length,
    closed_in_period_at: closedInPeriod,
    reopened_in_period_at: reopenedInPeriod,
    legacy_history: legacy,
  };
}

export function summarizeIssueWeek(
  rows: readonly IssueWeeklyRow[],
): IssueWeeklyCounts {
  const totals = { opening: 0, created: 0, closed: 0, reopened: 0, closing: 0 };
  for (const row of rows) {
    if (row.opening_status && row.opening_status !== 'CLOSED')
      totals.opening += 1;
    if (row.reported_in_period) totals.created += 1;
    totals.closed += row.closed_count;
    totals.reopened += row.reopened_count;
    if (row.closing_status !== 'CLOSED') totals.closing += 1;
  }
  return totals;
}
