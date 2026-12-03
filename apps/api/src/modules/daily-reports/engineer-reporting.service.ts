import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  DepartmentKpiRow,
  EngineerDailyReportRow,
  EngineerDirectoryEntry,
  EngineerReportingData,
  PersonnelDepartmentCode,
  PersonnelReportScope,
  UserSummary,
} from '@wztk/contracts';

import {
  enumValue,
  invalid,
  isoDate,
  optionalText,
} from '../../common/validation/request-validation';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { PermissionCodes } from '../authorization/authorization.constants';
import { AuthorizationService } from '../authorization/authorization.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { dateOnly } from '../projects/projects.service';
import { reportInclude, toDailyReportSummary } from './daily-reports.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MAX_REPORTING_DAYS = 366;
const MAX_EXPORT_REPORTS = 3000;
const MAX_EXPORT_EMPLOYEES = 5000;

const departmentFilters = [
  'EXECUTIVE',
  'PROJECT',
  'R_AND_D',
  'PC',
  'PLC',
  'AFTER_SALES',
  'UNCLASSIFIED',
] as const satisfies readonly (PersonnelDepartmentCode | 'UNCLASSIFIED')[];

const engineerFilter: Prisma.UserWhereInput = {
  deleted_at: null,
  OR: [
    {
      position_code: {
        in: ['PC_ENGINEER', 'PLC_ENGINEER', 'AFTER_SALES_ENGINEER'],
      },
    },
    { position_code: null, role: { code: 'ENGINEER' } },
  ],
};

const legacyReportScopes = {
  SYSTEM_ADMIN: 'COMPANY',
  EXECUTIVE_VIEWER: 'COMPANY',
  AFTER_SALES_SUPERVISOR: 'COMPANY',
  PROJECT_MANAGER: 'PROJECTS',
  ENGINEER: 'SELF',
} as const satisfies Record<UserSummary['role_code'], PersonnelReportScope>;

interface ReportingFilters {
  readonly start_date?: unknown;
  readonly end_date?: unknown;
  readonly employee_id?: unknown;
  readonly department_code?: unknown;
  readonly directory_only?: unknown;
}

@Injectable()
export class EngineerReportingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
    private readonly authorization: AuthorizationService,
  ) {}

  async read(
    user: UserSummary,
    query: ReportingFilters,
    now = new Date(),
  ): Promise<EngineerReportingData> {
    this.authorization.assertPermission(
      user,
      PermissionCodes.DAILY_REPORT_READ,
    );
    const start = isoDate(query.start_date, 'start_date');
    const end = isoDate(query.end_date, 'end_date');
    const today = dateOnly(new Date(now.getTime() + SHANGHAI_OFFSET_MS));
    const businessDay = new Date(`${today}T00:00:00.000Z`);
    if (start.getUTCFullYear() < 1000)
      invalid('start_date', '年份不能早于 1000');
    if (end < start) invalid('end_date', '结束日期不能早于开始日期');
    if (end > businessDay) invalid('end_date', '结束日期不能晚于北京时间今天');
    if (end.getTime() - start.getTime() >= MAX_REPORTING_DAYS * DAY_MS) {
      invalid('end_date', `每次最多统计 ${MAX_REPORTING_DAYS} 天`);
    }
    const employeeId = optionalText(query.employee_id, 'employee_id', 36);
    const directoryOnly =
      query.directory_only === undefined
        ? false
        : enumValue(query.directory_only, 'directory_only', [
            'true',
            'false',
          ] as const) === 'true';
    const department =
      query.department_code === undefined || query.department_code === ''
        ? undefined
        : enumValue(
            query.department_code,
            'department_code',
            departmentFilters,
          );
    const departmentCode = department === 'UNCLASSIFIED' ? null : department;

    const scope = user.report_scope ?? legacyReportScopes[user.role_code];
    const project =
      scope === 'PROJECTS'
        ? this.projectScope.buildProjectFilter(user, 'READ', now)
        : { deleted_at: null };
    const reportWhere = {
      deleted_at: null,
      report_date: { gte: start, lte: end },
      project,
    } satisfies Prisma.DailyReportWhereInput;
    const directoryScope = this.directoryScope(user, scope);
    const activeOptions: Prisma.UserWhereInput =
      scope === 'PROJECTS'
        ? {
            status: 'ACTIVE',
            project_memberships: {
              some: {
                deleted_at: null,
                joined_on: { lte: businessDay },
                OR: [{ left_on: null }, { left_on: { gte: businessDay } }],
                project,
              },
            },
          }
        : { status: 'ACTIVE' };

    return this.database.$transaction(
      async (transaction) => {
        const people = await transaction.user.findMany({
          where: {
            AND: [engineerFilter, directoryScope],
            OR: [activeOptions, { daily_reports: { some: reportWhere } }],
          },
          orderBy: [{ display_name: 'asc' }, { id: 'asc' }],
          take: MAX_EXPORT_EMPLOYEES + 1,
          select: {
            id: true,
            employee_no: true,
            display_name: true,
            department_code: true,
            position_code: true,
          },
        });
        if (people.length > MAX_EXPORT_EMPLOYEES) {
          invalid(
            'employee_id',
            '可查询人员超过 5000 人，请联系管理员核对统计范围',
          );
        }
        const directory: EngineerDirectoryEntry[] = people.map(
          ({ id, display_name, ...organization }) => ({
            employee_id: id,
            employee_name: display_name,
            ...organization,
          }),
        );
        const metadata = {
          start_date: dateOnly(start),
          end_date: dateOnly(end),
          timezone: 'Asia/Shanghai' as const,
          employee_options: directory,
          department_options: [
            ...new Set(directory.map((person) => person.department_code)),
          ].sort(),
        };
        if (directoryOnly)
          return { ...metadata, employees: [], departments: [], reports: [] };
        if (
          employeeId &&
          !directory.some((person) => person.employee_id === employeeId)
        ) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: '无权统计该人员的日报',
          });
        }
        const selected = directory.filter(
          (person) =>
            (!employeeId || person.employee_id === employeeId) &&
            (departmentCode === undefined ||
              person.department_code === departmentCode),
        );
        const byId = new Map(
          selected.map((person) => [person.employee_id, person]),
        );
        const records =
          selected.length === 0
            ? []
            : await transaction.dailyReport.findMany({
                where: { ...reportWhere, author_id: { in: [...byId.keys()] } },
                orderBy: [
                  { report_date: 'desc' },
                  { submitted_at: 'desc' },
                  { id: 'asc' },
                ],
                include: {
                  ...reportInclude,
                  project: { select: { project_no: true, name: true } },
                  stage: { select: { name: true } },
                },
                take: MAX_EXPORT_REPORTS + 1,
              });
        if (records.length > MAX_EXPORT_REPORTS) {
          invalid(
            'end_date',
            '结果超过 3000 条日报，请缩小日期、人员或部门范围',
          );
        }
        const reports = records.map((row) => {
          const person = byId.get(row.author_id)!;
          const summary = toDailyReportSummary(row);
          return {
            ...summary,
            employee_no: person.employee_no,
            project_no: row.project.project_no,
            project_name: row.project.name,
            stage_name: row.stage.name,
            department_code: person.department_code,
            position_code: person.position_code,
            linked_issues: (summary.linked_issues ?? []).map(
              ({ id, issue_no }) => ({ id, issue_no }),
            ),
          } satisfies EngineerDailyReportRow;
        });
        return {
          ...metadata,
          ...aggregate(selected, reports),
          reports,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  private directoryScope(
    user: UserSummary,
    scope: PersonnelReportScope,
  ): Prisma.UserWhereInput {
    if (scope === 'SELF') return { id: user.id };
    if (scope !== 'DEPARTMENT') return {};
    if (!user.department_code) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '请联系管理员设置统计所属部门',
      });
    }
    return { department_code: user.department_code };
  }
}

function newFacts() {
  return {
    reportedDays: new Set<string>(),
    projectIds: new Set<string>(),
    issueIds: new Set<string>(),
    reportCount: 0,
    problemReportCount: 0,
    onsiteReportCount: 0,
  };
}

function countReport(
  facts: ReturnType<typeof newFacts>,
  report: EngineerDailyReportRow,
) {
  facts.reportCount++;
  facts.reportedDays.add(`${report.author_id}:${report.report_date}`);
  facts.projectIds.add(report.project_id);
  for (const issue of report.linked_issues) facts.issueIds.add(issue.id);
  if (report.problem_flag) facts.problemReportCount++;
  if (report.work_type === 'ONSITE') facts.onsiteReportCount++;
}

function summarize(facts: ReturnType<typeof newFacts>) {
  return {
    report_count: facts.reportCount,
    reported_days: facts.reportedDays.size,
    project_count: facts.projectIds.size,
    problem_report_count: facts.problemReportCount,
    linked_issue_count: facts.issueIds.size,
    onsite_report_count: facts.onsiteReportCount,
  };
}

function aggregate(
  directory: readonly EngineerDirectoryEntry[],
  reports: readonly EngineerDailyReportRow[],
) {
  const employeeFacts = new Map(
    directory.map((person) => [person.employee_id, newFacts()]),
  );
  const departmentFacts = new Map(
    [...new Set(directory.map((person) => person.department_code))]
      .sort()
      .map((department) => [
        department,
        {
          facts: newFacts(),
          employee_count: 0,
          reporter_count: 0,
        },
      ]),
  );
  for (const report of reports) {
    countReport(employeeFacts.get(report.author_id)!, report);
    countReport(departmentFacts.get(report.department_code)!.facts, report);
  }
  const employees = directory.map((person) => {
    const facts = summarize(employeeFacts.get(person.employee_id)!);
    const department = departmentFacts.get(person.department_code)!;
    department.employee_count++;
    if (facts.report_count > 0) department.reporter_count++;
    return { ...person, ...facts };
  });
  const departments: DepartmentKpiRow[] = [...departmentFacts].map(
    ([department_code, record]) => ({
      department_code,
      employee_count: record.employee_count,
      reporter_count: record.reporter_count,
      ...summarize(record.facts),
    }),
  );
  return { employees, departments };
}
