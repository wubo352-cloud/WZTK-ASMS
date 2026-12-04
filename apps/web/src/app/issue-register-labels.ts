import type { IssueStatus, RiskLevel } from '@wztk/contracts';

export const issueStatuses: Readonly<Record<IssueStatus, string>> = {
  OPEN: '待分析',
  ANALYZING: '分析中',
  RESOLVING: '处理中',
  VERIFYING: '待验证',
  CLOSED: '已关闭',
};

export const issueRisks: Readonly<Record<RiskLevel, string>> = {
  NONE: '无',
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
  CRITICAL: '严重',
};

const localDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const localTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function shanghaiDate(value: Date | string): string {
  return localDate.format(typeof value === 'string' ? new Date(value) : value);
}

export function formatIssueDateTime(value?: string): string {
  return value ? localTime.format(new Date(value)) : '';
}
