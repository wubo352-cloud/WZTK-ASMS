import { createHash } from 'node:crypto';

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CreateIssueRequest,
  IssueAssignmentRequest,
  IssueCategory,
  IssueHistoryEvent,
  IssueRegisterRow,
  IssueStatus,
  IssueSummary,
  IssueTransitionRequest,
  IssueWeeklyReport,
  RiskLevel,
  UserSummary,
} from '@wztk/contracts';

import {
  enumValue,
  invalid,
  isoDate,
  optionalText,
  requiredText,
} from '../../common/validation/request-validation';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuthorizationService } from '../authorization/authorization.service';
import { PermissionCodes } from '../authorization/authorization.constants';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { dateOnly } from '../projects/projects.service';
import { IssueTransitionPolicy } from './issue-transition.policy';
import { optionalIssueDiscoveryTime } from './issue-discovery-time';
import {
  buildWeeklyIssueRow,
  parseIssueReportPeriod,
  summarizeIssueWeek,
  weeklyIssueActions,
} from './issue-weekly-report';

const CATEGORIES: readonly IssueCategory[] = [
  'MECHANICAL',
  'ELECTRICAL',
  'SOFTWARE',
  'PROCESS',
  'QUALITY',
  'OTHER',
];
const RISK_LEVELS: readonly RiskLevel[] = [
  'NONE',
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
];
const ISSUE_STATUSES: readonly IssueStatus[] = [
  'OPEN',
  'ANALYZING',
  'RESOLVING',
  'VERIFYING',
  'CLOSED',
];

const issueRegisterSelect = {
  id: true,
  project_id: true,
  project: { select: { project_no: true, name: true } },
  issue_no: true,
  title: true,
  description: true,
  equipment: true,
  station: true,
  alarm_code: true,
  category: true,
  risk_level: true,
  status: true,
  creator: { select: { display_name: true } },
  owner_id: true,
  owner: { select: { display_name: true } },
  discovered_at: true,
  created_at: true,
  updated_at: true,
  due_on: true,
  closed_at: true,
  root_cause: true,
  solution: true,
  verification_result: true,
} as const satisfies Prisma.IssueSelect;

const issueLogSelect = {
  id: true,
  action: true,
  from_status: true,
  to_status: true,
  comment: true,
  actor_id: true,
  actor: { select: { display_name: true } },
  created_at: true,
} as const satisfies Prisma.IssueLogSelect;

const issueHistoryActions = [
  'CREATE',
  'UPDATE',
  'TRANSITION',
  'CLOSE',
  'REOPEN',
] as const;

@Injectable()
export class IssuesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
    private readonly authorization: AuthorizationService,
    private readonly transitionPolicy: IssueTransitionPolicy,
  ) {}

  async list(
    user: UserSummary,
    projectId: string,
  ): Promise<readonly IssueSummary[]> {
    await this.projectScope.assertProjectAccess(user, projectId, 'READ');
    const issues = await this.database.issue.findMany({
      where: { project_id: projectId, deleted_at: null },
      orderBy: [{ status: 'asc' }, { updated_at: 'desc' }],
      include: {
        logs: {
          where: { action: { in: ['TRANSITION', 'CLOSE', 'REOPEN'] } },
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
          take: 1,
          select: issueLogSelect,
        },
      },
    });
    return issues.map((issue) => {
      const latest = issue.logs[0];
      return {
        ...toSummary(issue),
        ...(latest ? { latest_event: toHistoryEvent(latest) } : {}),
      };
    });
  }

  async register(user: UserSummary): Promise<readonly IssueRegisterRow[]> {
    const issues = await this.database.issue.findMany({
      where: {
        deleted_at: null,
        project: this.projectScope.buildProjectFilter(user, 'READ'),
      },
      orderBy: [{ discovered_at: 'desc' }, { id: 'desc' }],
      select: {
        ...issueRegisterSelect,
        logs: {
          where: { OR: [{ action: 'CLOSE' }, { to_status: 'CLOSED' }] },
          orderBy: { created_at: 'asc' },
          select: { created_at: true },
        },
      },
    });
    return issues.map((issue) => {
      const closures = issue.logs.map((log) => log.created_at.toISOString());
      return toRegisterRow(issue, closures);
    });
  }

  async weekly(
    user: UserSummary,
    start: string,
    end: string,
  ): Promise<IssueWeeklyReport> {
    const period = parseIssueReportPeriod(start, end);
    const projectFilter = this.projectScope.buildProjectFilter(user, 'READ');
    const [projects, issues] = await this.database.$transaction(
      [
        this.database.project.findMany({
          where: projectFilter,
          select: { id: true, project_no: true, name: true },
          orderBy: [{ project_no: 'asc' }, { id: 'asc' }],
        }),
        this.database.issue.findMany({
          where: {
            deleted_at: null,
            created_at: { lt: new Date(period.upper) },
            project: projectFilter,
          },
          orderBy: [{ discovered_at: 'desc' }, { id: 'desc' }],
          select: {
            ...issueRegisterSelect,
            logs: {
              where: {
                action: { in: [...weeklyIssueActions] },
                created_at: { lt: new Date(period.upper) },
              },
              orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
              select: {
                action: true,
                from_status: true,
                to_status: true,
                created_at: true,
              },
            },
          },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const rows = issues.map((issue) =>
      buildWeeklyIssueRow(toRegisterRow(issue), issue.logs, period),
    );
    return {
      start,
      end,
      timezone: 'Asia/Shanghai',
      projects,
      rows,
      totals: summarizeIssueWeek(rows),
    };
  }

  async history(
    user: UserSummary,
    projectId: string,
    issueId: string,
  ): Promise<readonly IssueHistoryEvent[]> {
    await this.projectScope.assertProjectAccess(user, projectId, 'READ');
    const issue = await this.database.issue.findFirst({
      where: { id: issueId, project_id: projectId, deleted_at: null },
      select: {
        logs: {
          where: { action: { in: [...issueHistoryActions] } },
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
          select: issueLogSelect,
        },
      },
    });
    if (!issue) issueNotFound();
    return issue.logs.map(toHistoryEvent);
  }

  async create(
    user: UserSummary,
    projectId: string,
    body: CreateIssueRequest,
  ): Promise<IssueSummary> {
    if (!body || typeof body !== 'object') {
      invalid('body', '必须提供问题内容');
    }
    await this.projectScope.assertProjectBusinessWrite(user, projectId);
    if (body.project_id !== projectId) {
      invalid('project_id', '必须与路径中的项目一致');
    }
    const input = this.validateCreate(body);
    const existingIssue = async (
      database: Pick<Prisma.TransactionClient, 'issue'>,
    ) => {
      const issue = await database.issue.findUnique({
        where: { client_request_id: input.client_request_id },
      });
      if (!issue) return undefined;
      if (
        issue.deleted_at ||
        issue.project_id !== projectId ||
        issue.creator_id !== user.id ||
        issue.source_daily_report_id !== (input.daily_report_id ?? null)
      ) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message: 'client_request_id 已被使用',
        });
      }
      return toSummary(issue);
    };

    try {
      return await this.database.$transaction(async (transaction) => {
        const existing = await existingIssue(transaction);
        if (existing) return existing;
        if (input.owner_id) {
          await assertActiveOwner(transaction, projectId, input.owner_id);
        }
        if (input.daily_report_id) {
          const report = await transaction.dailyReport.findFirst({
            where: {
              id: input.daily_report_id,
              project_id: projectId,
              deleted_at: null,
            },
            select: { author_id: true },
          });
          if (!report) invalid('daily_report_id', '日报必须属于当前项目且有效');
          if (
            report.author_id !== user.id &&
            ![
              'SYSTEM_ADMIN',
              'AFTER_SALES_SUPERVISOR',
              'PROJECT_MANAGER',
            ].includes(user.role_code)
          ) {
            throw new ForbiddenException({
              code: 'FORBIDDEN',
              message: '无权从这份日报创建问题',
            });
          }
        }

        const { daily_report_id, ...issueFields } = input;
        const created = await transaction.issue.create({
          data: {
            ...issueFields,
            project_id: projectId,
            creator_id: user.id,
            issue_no: this.issueNumber(input.client_request_id),
            created_by: user.id,
            updated_by: user.id,
            ...(daily_report_id
              ? {
                  source_daily_report_id: daily_report_id,
                  report_links: {
                    create: { daily_report_id, created_by: user.id },
                  },
                }
              : {}),
            logs: {
              create: {
                actor_id: user.id,
                action: 'CREATE',
                to_status: 'OPEN',
                comment: '创建问题',
              },
            },
          },
        });
        if (daily_report_id) {
          const updatedReport = await transaction.dailyReport.updateMany({
            where: {
              id: daily_report_id,
              project_id: projectId,
              deleted_at: null,
            },
            data: {
              problem_flag: true,
              version: { increment: 1 },
              updated_by: user.id,
            },
          });
          if (updatedReport.count !== 1) {
            invalid('daily_report_id', '日报必须属于当前项目且有效');
          }
        }
        return toSummary(created);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await existingIssue(this.database);
        if (existing) return existing;
      }
      throw error;
    }
  }

  async assign(
    user: UserSummary,
    projectId: string,
    issueId: string,
    body: IssueAssignmentRequest,
  ): Promise<IssueSummary> {
    if (!body || typeof body !== 'object') {
      invalid('body', '必须提供分派内容');
    }
    this.transitionPolicy.assertCanAssign(user.role_code);
    await this.projectScope.assertProjectBusinessWrite(user, projectId);
    assertVersion(body.version);
    const ownerId = requiredText(body.owner_id, 'owner_id', 36);
    const dueOn = isoDate(body.due_on, 'due_on');
    const nextStep = requiredText(body.next_step, 'next_step', 1000);
    const reason = requiredText(body.reason, 'reason', 1000);

    return this.database.$transaction(async (transaction) => {
      const issue = await findIssueForUpdate(
        transaction,
        projectId,
        issueId,
        body.version,
      );
      if (issue.status === 'CLOSED') {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message: '已关闭的问题需重新打开后再分派',
        });
      }
      await assertActiveOwner(transaction, projectId, ownerId);
      const changed = await transaction.issue.updateMany({
        where: { id: issue.id, version: body.version, deleted_at: null },
        data: {
          owner_id: ownerId,
          due_on: dueOn,
          next_step: nextStep,
          updated_by: user.id,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) issueConflict();
      const updated = await transaction.issue.findUniqueOrThrow({
        where: { id: issue.id },
      });
      const log = await transaction.issueLog.create({
        data: {
          issue_id: issue.id,
          actor_id: user.id,
          action: 'UPDATE',
          comment: reason,
        },
        select: issueLogSelect,
      });
      return { ...toSummary(updated), latest_event: toHistoryEvent(log) };
    });
  }

  async transition(
    user: UserSummary,
    projectId: string,
    issueId: string,
    body: IssueTransitionRequest,
  ): Promise<IssueSummary> {
    if (!body || typeof body !== 'object') {
      invalid('body', '必须提供流转内容');
    }
    await this.projectScope.assertProjectBusinessWrite(user, projectId);
    this.authorization.assertPermission(
      user.role_code,
      PermissionCodes.ISSUE_TRANSITION,
    );
    const toStatus = enumValue(body.to_status, 'to_status', ISSUE_STATUSES);
    assertVersion(body.version);

    return this.database.$transaction(async (transaction) => {
      const issue = await findIssueForUpdate(
        transaction,
        projectId,
        issueId,
        body.version,
      );

      this.transitionPolicy.assertAllowed(
        user.role_code,
        issue.status,
        toStatus,
      );
      if (issue.status === 'ANALYZING' && toStatus === 'RESOLVING') {
        if (!issue.owner_id || !issue.due_on || !issue.next_step?.trim()) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message: '进入处理中前，请先指定负责人、计划处理日期和下一步',
          });
        }
        await assertActiveOwner(transaction, projectId, issue.owner_id);
      }

      const verifying = issue.status === 'VERIFYING';
      if (verifying) {
        this.authorization.assertPermission(
          user.role_code,
          PermissionCodes.ISSUE_CLOSE,
        );
      }
      const verificationResult = verifying
        ? requiredText(body.verification_result, 'verification_result', 10000)
        : optionalText(body.verification_result, 'verification_result', 10000);

      let auditComment = optionalText(body.comment, 'comment', 1000);
      if (issue.status === 'CLOSED') {
        this.authorization.assertPermission(
          user.role_code,
          PermissionCodes.ISSUE_REOPEN,
        );
        auditComment = requiredText(body.reopen_reason, 'reopen_reason', 1000);
      } else if (verifying) {
        auditComment = verificationResult;
      }

      const changed = await transaction.issue.updateMany({
        where: { id: issue.id, version: body.version, deleted_at: null },
        data: {
          status: toStatus,
          version: { increment: 1 },
          ...(body.root_cause === undefined
            ? {}
            : {
                root_cause: optionalText(body.root_cause, 'root_cause', 10000),
              }),
          ...(body.solution === undefined
            ? {}
            : { solution: optionalText(body.solution, 'solution', 10000) }),
          verification_result: verificationResult,
          closed_at: toStatus === 'CLOSED' ? new Date() : null,
          updated_by: user.id,
        },
      });
      if (changed.count !== 1) issueConflict();
      const updated = await transaction.issue.findUniqueOrThrow({
        where: { id: issue.id },
      });
      const log = await transaction.issueLog.create({
        data: {
          issue_id: issue.id,
          actor_id: user.id,
          action:
            issue.status === 'CLOSED'
              ? 'REOPEN'
              : toStatus === 'CLOSED'
                ? 'CLOSE'
                : 'TRANSITION',
          from_status: issue.status,
          to_status: toStatus,
          comment: auditComment,
        },
        select: issueLogSelect,
      });
      return { ...toSummary(updated), latest_event: toHistoryEvent(log) };
    });
  }

  private validateCreate(body: CreateIssueRequest) {
    return {
      daily_report_id: optionalText(
        body.daily_report_id,
        'daily_report_id',
        36,
      ),
      owner_id: optionalText(body.owner_id, 'owner_id', 36),
      title: requiredText(body.title, 'title', 160),
      description: requiredText(body.description, 'description', 10000),
      equipment: optionalText(body.equipment, 'equipment', 120),
      station: optionalText(body.station, 'station', 120),
      alarm_code: optionalText(body.alarm_code, 'alarm_code', 80),
      discovered_at: optionalIssueDiscoveryTime(body.discovered_at),
      category: enumValue(body.category, 'category', CATEGORIES),
      risk_level:
        body.risk_level === undefined
          ? ('MEDIUM' as const)
          : enumValue(body.risk_level, 'risk_level', RISK_LEVELS),
      due_on: body.due_on ? isoDate(body.due_on, 'due_on') : undefined,
      root_cause: optionalText(body.root_cause, 'root_cause', 10000),
      solution: optionalText(body.solution, 'solution', 10000),
      verification_result: optionalText(
        body.verification_result,
        'verification_result',
        10000,
      ),
      client_request_id: requiredText(
        body.client_request_id,
        'client_request_id',
        80,
      ),
    };
  }

  private issueNumber(clientRequestId: string): string {
    return `ISS-${createHash('sha256').update(clientRequestId).digest('hex').slice(0, 12).toUpperCase()}`;
  }
}

function assertVersion(version: number): void {
  if (!Number.isInteger(version) || version < 1) {
    invalid('version', '必须为正整数');
  }
}

function issueConflict(): never {
  throw new ConflictException({
    code: 'VERSION_CONFLICT',
    message: '问题已被其他用户更新，请刷新后重试',
  });
}

function issueNotFound(): never {
  throw new NotFoundException({ code: 'NOT_FOUND', message: '问题不存在' });
}

async function findIssueForUpdate(
  database: Pick<Prisma.TransactionClient, 'issue'>,
  projectId: string,
  issueId: string,
  version: number,
) {
  const issue = await database.issue.findFirst({
    where: { id: issueId, project_id: projectId, deleted_at: null },
  });
  if (!issue) issueNotFound();
  if (issue.version !== version) issueConflict();
  return issue;
}

async function assertActiveOwner(
  database: Pick<Prisma.TransactionClient, 'projectMember'>,
  projectId: string,
  ownerId: string,
): Promise<void> {
  const today = new Date(
    `${dateOnly(new Date(Date.now() + 8 * 60 * 60 * 1000))}T00:00:00.000Z`,
  );
  const owner = await database.projectMember.findFirst({
    where: {
      project_id: projectId,
      user_id: ownerId,
      deleted_at: null,
      joined_on: { lte: today },
      OR: [{ left_on: null }, { left_on: { gte: today } }],
      user: { deleted_at: null, status: 'ACTIVE' },
    },
    select: { id: true },
  });
  if (!owner) invalid('owner_id', '负责人必须是当前项目的有效成员');
}

function toHistoryEvent(
  log: Prisma.IssueLogGetPayload<{ select: typeof issueLogSelect }>,
): IssueHistoryEvent {
  const verificationFailed =
    log.action === 'TRANSITION' &&
    log.from_status === 'VERIFYING' &&
    log.to_status === 'RESOLVING';
  let action: IssueHistoryEvent['action'] = 'TRANSITION';
  if (log.action === 'UPDATE') action = 'ASSIGN';
  if (verificationFailed) action = 'VERIFY_FAILED';
  if (
    log.action === 'CREATE' ||
    log.action === 'CLOSE' ||
    log.action === 'REOPEN'
  ) {
    action = log.action;
  }
  return {
    id: log.id,
    action,
    actor_id: log.actor_id,
    actor_name: log.actor.display_name,
    created_at: log.created_at.toISOString(),
    ...(log.from_status ? { from_status: log.from_status } : {}),
    ...(log.to_status ? { to_status: log.to_status } : {}),
    ...(log.comment ? { comment: log.comment } : {}),
    ...(verificationFailed && log.comment
      ? { verification_result: log.comment }
      : {}),
  };
}

function toRegisterRow(
  issue: Prisma.IssueGetPayload<{ select: typeof issueRegisterSelect }>,
  closures: readonly string[] = [],
): IssueRegisterRow {
  return {
    id: issue.id,
    project_id: issue.project_id,
    project_no: issue.project.project_no,
    project_name: issue.project.name,
    issue_no: issue.issue_no,
    title: issue.title,
    description: issue.description,
    ...(issue.equipment ? { equipment: issue.equipment } : {}),
    ...(issue.station ? { station: issue.station } : {}),
    ...(issue.alarm_code ? { alarm_code: issue.alarm_code } : {}),
    category: issue.category,
    risk_level: issue.risk_level,
    status: issue.status,
    reporter_name: issue.creator.display_name,
    ...(issue.owner_id ? { owner_id: issue.owner_id } : {}),
    ...(issue.owner ? { owner_name: issue.owner.display_name } : {}),
    discovered_at: issue.discovered_at.toISOString(),
    created_at: issue.created_at.toISOString(),
    updated_at: issue.updated_at.toISOString(),
    ...(issue.due_on ? { due_on: dateOnly(issue.due_on) } : {}),
    ...(issue.closed_at ? { closed_at: issue.closed_at.toISOString() } : {}),
    ...(closures.length ? { closed_events_at: closures } : {}),
    ...(issue.root_cause !== null ? { root_cause: issue.root_cause } : {}),
    ...(issue.solution !== null ? { solution: issue.solution } : {}),
    ...(issue.verification_result !== null
      ? { verification_result: issue.verification_result }
      : {}),
  };
}

function toSummary(issue: {
  id: string;
  issue_no: string;
  project_id: string;
  creator_id: string;
  owner_id: string | null;
  title: string;
  description: string;
  equipment: string | null;
  station: string | null;
  alarm_code: string | null;
  discovered_at: Date;
  status: IssueStatus;
  category: IssueCategory;
  risk_level: RiskLevel;
  due_on: Date | null;
  next_step: string | null;
  root_cause: string | null;
  solution: string | null;
  verification_result: string | null;
  version: number;
}): IssueSummary {
  return {
    id: issue.id,
    issue_no: issue.issue_no,
    project_id: issue.project_id,
    creator_id: issue.creator_id,
    ...(issue.owner_id ? { owner_id: issue.owner_id } : {}),
    title: issue.title,
    description: issue.description,
    ...(issue.equipment ? { equipment: issue.equipment } : {}),
    ...(issue.station ? { station: issue.station } : {}),
    ...(issue.alarm_code ? { alarm_code: issue.alarm_code } : {}),
    ...(issue.discovered_at
      ? { discovered_at: issue.discovered_at.toISOString() }
      : {}),
    status: issue.status,
    category: issue.category,
    risk_level: issue.risk_level,
    ...(issue.due_on ? { due_on: dateOnly(issue.due_on) } : {}),
    ...(issue.next_step ? { next_step: issue.next_step } : {}),
    ...(issue.root_cause ? { root_cause: issue.root_cause } : {}),
    ...(issue.solution ? { solution: issue.solution } : {}),
    ...(issue.verification_result
      ? { verification_result: issue.verification_result }
      : {}),
    version: issue.version,
  };
}
