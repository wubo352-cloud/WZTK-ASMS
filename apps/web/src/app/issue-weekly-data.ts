import type {
  IssueStatus,
  IssueWeeklyCounts,
  IssueWeeklyReport,
  IssueWeeklyRow,
} from '@wztk/contracts';

import { issueCategories } from './issue-labels';
import {
  formatIssueDateTime,
  issueRisks,
  issueStatuses,
} from './issue-register-labels';
import type { XlsxSheet } from './issue-weekly-xlsx';

export function weeklyCounts(
  rows: readonly IssueWeeklyRow[],
): IssueWeeklyCounts {
  return rows.reduce(
    (counts, row) => {
      if (row.opening_status && row.opening_status !== 'CLOSED')
        counts.opening += 1;
      if (row.reported_in_period) counts.created += 1;
      counts.closed += row.closed_count;
      counts.reopened += row.reopened_count;
      if (row.closing_status !== 'CLOSED') counts.closing += 1;
      return counts;
    },
    { opening: 0, created: 0, closed: 0, reopened: 0, closing: 0 },
  );
}

const countHeaders = [
  '期初未关闭',
  '本期新提报',
  '本期重开次数',
  '本期关闭次数',
  '期末未关闭',
];
const asCounts = ({
  opening,
  created,
  reopened,
  closed,
  closing,
}: IssueWeeklyCounts) => [opening, created, reopened, closed, closing];

export function selectedWeeklyRows(
  report: IssueWeeklyReport,
  projectIds: ReadonlySet<string>,
  closingStatus: IssueStatus | '',
): readonly IssueWeeklyRow[] {
  return report.rows.filter(
    (row) =>
      projectIds.has(row.project_id) &&
      (!closingStatus || row.closing_status === closingStatus),
  );
}

export function buildIssueWeeklySheets(
  report: IssueWeeklyReport,
  projectIds: ReadonlySet<string>,
  closingStatus: IssueStatus | '',
): readonly XlsxSheet[] {
  const rows = selectedWeeklyRows(report, projectIds, closingStatus);
  const projects = report.projects.filter((project) =>
    projectIds.has(project.id),
  );
  const projectRows = new Map<string, IssueWeeklyRow[]>();
  for (const row of rows) {
    const grouped = projectRows.get(row.project_id) ?? [];
    grouped.push(row);
    projectRows.set(row.project_id, grouped);
  }

  return [
    {
      name: '周报摘要',
      columnWidths: [20, 22, 18, 16, 16],
      rows: [
        ['问题周报', report.start, report.end],
        [
          '时间口径',
          '北京时间，含开始日和结束日。初报按系统创建时间计算，期末按结束日 24:00 前的流转记录取值。',
        ],
        ['期末状态筛选', closingStatus ? issueStatuses[closingStatus] : '全部'],
        [
          '统计关系',
          '期初未关闭 + 本期新提报 + 本期重开次数 − 本期关闭次数 = 期末未关闭',
        ],
        [
          '数值范围',
          '按所选项目和期末状态筛选。关闭和重开按次数统计，同一问题可多次发生。',
        ],
        [
          '历史口径',
          '历史缺口按已存快照及可用记录推算。责任人、风险、处理计划及文字说明为当前值。',
        ],
        ['项目数', projects.length, '明细条数', rows.length],
        countHeaders,
        asCounts(weeklyCounts(rows)),
      ],
    },
    {
      name: '项目汇总',
      columnWidths: [24, 36, 16, 16, 18, 18, 16, 16, 16, 16, 16, 16],
      rows: [
        [
          '项目编号',
          '项目名称',
          ...countHeaders,
          ...Object.values(issueStatuses).map((label) => `期末 · ${label}`),
        ],
        ...projects.map((project) => {
          const items = projectRows.get(project.id) ?? [];
          return [
            project.project_no,
            project.name,
            ...asCounts(weeklyCounts(items)),
            ...Object.keys(issueStatuses).map((status) =>
              items.reduce(
                (total, row) => total + Number(row.closing_status === status),
                0,
              ),
            ),
          ];
        }),
      ],
    },
    {
      name: '问题明细',
      columnWidths: [
        24, 36, 22, 40, 26, 26, 22, 22, 14, 12, 14, 14, 14, 14, 14, 16, 18, 18,
        31, 31, 16, 16, 23, 42, 42, 42, 42, 32,
      ],
      rows: [
        [
          '项目编号',
          '项目名称',
          '问题编号',
          '问题标题',
          '发现时间（北京时间）',
          '初报时间（北京时间）',
          '设备',
          '工位',
          '告警码',
          '分类',
          '当前风险',
          '初报状态',
          '期初状态',
          '期末状态',
          '当前状态',
          '本期新提报',
          '本期重开次数',
          '本期关闭次数',
          '本期重开时间（北京时间）',
          '本期关闭时间（北京时间）',
          '记录人',
          '当前负责人',
          '当前计划处理日期',
          '问题现象',
          '原因分析',
          '改善措施',
          '最近验证结果',
          '历史口径',
        ],
        ...rows.map((row) => [
          row.project_no,
          row.project_name,
          row.issue_no,
          row.title,
          formatIssueDateTime(row.discovered_at),
          formatIssueDateTime(row.created_at),
          row.equipment ?? '',
          row.station ?? '',
          row.alarm_code ?? '',
          issueCategories[row.category],
          issueRisks[row.risk_level],
          issueStatuses[row.initial_status],
          row.opening_status ? issueStatuses[row.opening_status] : '尚未提报',
          issueStatuses[row.closing_status],
          issueStatuses[row.status],
          Number(row.reported_in_period),
          row.reopened_count,
          row.closed_count,
          row.reopened_in_period_at.map(formatIssueDateTime).join('\n'),
          row.closed_in_period_at.map(formatIssueDateTime).join('\n'),
          row.reporter_name ?? '',
          row.owner_name ?? '',
          row.due_on ?? '',
          row.description,
          row.root_cause ?? '',
          row.solution ?? '',
          row.verification_result ?? '',
          row.legacy_history ? '历史不完整，按可用记录推算' : '审计记录',
        ]),
      ],
    },
  ];
}
