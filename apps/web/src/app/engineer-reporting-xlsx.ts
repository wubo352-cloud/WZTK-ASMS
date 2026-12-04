import type {
  EngineerReportingData,
  PersonnelDepartmentCode,
  ReportWorkType,
} from '@wztk/contracts';

import type { XlsxSheet } from './issue-weekly-xlsx';
import { departmentLabels, positionLabels } from './personnel-labels';

const workTypes: Record<ReportWorkType, string> = {
  ONSITE: '现场',
  REMOTE: '远程',
  TRAVEL: '出差',
  SUPPORT: '支持',
  OTHER: '其他',
};

const metrics = [
  ['report_count', '日报份数'],
  ['reported_days', '填报天数'],
  ['project_count', '涉及项目数'],
  ['problem_report_count', '有问题日报数'],
  ['linked_issue_count', '关联问题数'],
  ['onsite_report_count', '现场日报数'],
] as const;

export function departmentName(code: PersonnelDepartmentCode | null) {
  return code ? departmentLabels[code] : '未设置部门';
}

const submittedDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function buildReportDetailSheet(data: EngineerReportingData): XlsxSheet {
  return {
    name: '日报明细',
    columnWidths: [
      16, 18, 16, 16, 18, 24, 26, 24, 14, 52, 14, 15, 44, 44, 28, 24,
    ],
    rows: [
      [
        '日报日期',
        '工程师',
        '工号',
        '部门',
        '岗位',
        '项目编号',
        '项目名称',
        '阶段',
        '工作类型',
        '工作内容',
        '进度（%）',
        '有无问题',
        '客户反馈',
        '明日计划',
        '关联问题编号',
        '提交时间（北京时间）',
      ],
      ...data.reports.map((report) => [
        report.report_date,
        report.author_display_name ?? '',
        report.employee_no,
        departmentName(report.department_code),
        report.position_code ? positionLabels[report.position_code] : '',
        report.project_no,
        report.project_name,
        report.stage_name,
        workTypes[report.work_type],
        report.content,
        report.progress_percent ?? '',
        report.problem_flag ? '有' : '无',
        report.customer_feedback ?? '',
        report.tomorrow_plan,
        report.linked_issues?.map(({ issue_no }) => issue_no).join('、') ?? '',
        submittedDateTime.format(new Date(report.submitted_at)),
      ]),
    ],
  };
}

export function buildKpiSheets(data: EngineerReportingData): XlsxSheet[] {
  const dateRange = [data.start_date, data.end_date];
  return [
    {
      name: '工程师KPI',
      columnWidths: [16, 16, 18, 16, 16, 18, 14, 15, 16, 17, 15, 15],
      rows: [
        [
          '开始日期',
          '结束日期',
          '工程师',
          '工号',
          '部门',
          '岗位',
          ...metrics.map(([, label]) => label),
        ],
        ...data.employees.map((row) => [
          ...dateRange,
          row.employee_name,
          row.employee_no,
          departmentName(row.department_code),
          row.position_code ? positionLabels[row.position_code] : '',
          ...metrics.map(([key]) => row[key]),
        ]),
      ],
    },
    {
      name: '部门汇总',
      columnWidths: [16, 16, 16, 16, 17, 14, 16, 16, 17, 15, 15],
      rows: [
        [
          '开始日期',
          '结束日期',
          '部门',
          '统计人数',
          '有填报人数',
          ...metrics.map(([key, label]) =>
            key === 'reported_days' ? '填报人天' : label,
          ),
        ],
        ...data.departments.map((row) => [
          ...dateRange,
          departmentName(row.department_code),
          row.employee_count,
          row.reporter_count,
          ...metrics.map(([key]) => row[key]),
        ]),
      ],
    },
    buildReportDetailSheet(data),
  ];
}
