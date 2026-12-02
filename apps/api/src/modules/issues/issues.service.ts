import { createHash } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  CreateIssueRequest,
  IssueCategory,
  IssueRegisterRow,
  IssueStatus,
  IssueSummary,
  IssueTransitionRequest,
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
  category: true,
  risk_level: true,
  status: true,
  creator: { select: { display_name: true } },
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
    });
    return issues.map(toSummary);
  }

  async register(user: UserSummary): Promise<readonly IssueRegisterRow[]> {
    const issues = await this.database.issue.findMany({
      where: {
        deleted_at: null,
        project: this.projectScope.buildProjectFilter(user, 'READ'),
      },
      orderBy: [{ discovered_at: 'desc' }, { id: 'desc' }],
      select: issueRegisterSelect,
    });
    return issues.map(toRegisterRow);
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
    if (input.owner_id) {
      const today = new Date(
        `${new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`,
      );
      const owner = await this.database.projectMember.findFirst({
        where: {
          project_id: projectId,
          user_id: input.owner_id,
          deleted_at: null,
          joined_on: { lte: today },
          OR: [{ left_on: null }, { left_on: { gte: today } }],
          user: { deleted_at: null, status: 'ACTIVE' },
        },
        select: { id: true },
      });
      if (!owner) {
        invalid('owner_id', '负责人必须是当前项目的有效成员');
      }
    }
    const existing = await this.database.issue.findUnique({
      where: { client_request_id: input.client_request_id },
    });
    if (existing) {
      if (
        !existing.deleted_at &&
        existing.project_id === projectId &&
        existing.creator_id === user.id
      ) {
        return toSummary(existing);
      }
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: 'client_request_id 已被使用',
      });
    }

    const created = await this.database.issue.create({
      data: {
        project_id: projectId,
        creator_id: user.id,
        owner_id: input.owner_id,
        issue_no: this.issueNumber(input.client_request_id),
        title: input.title,
        description: input.description,
        category: input.category,
        risk_level: input.risk_level,
        due_on: input.due_on,
        root_cause: input.root_cause,
        solution: input.solution,
        verification_result: input.verification_result,
        client_request_id: input.client_request_id,
        created_by: user.id,
        updated_by: user.id,
        logs: {
          create: {
            actor_id: user.id,
            action: 'CREATE',
            to_status: 'OPEN',
            comment: '本地试用流程创建问题',
          },
        },
      },
    });
    return toSummary(created);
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
    if (!Number.isInteger(body.version) || body.version < 1) {
      invalid('version', '必须为正整数');
    }

    const result = await this.database.$transaction(async (transaction) => {
      const issue = await transaction.issue.findFirst({
        where: { id: issueId, project_id: projectId, deleted_at: null },
      });
      if (!issue) {
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: '问题不存在',
        });
      }
      if (issue.version !== body.version) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message: '问题已被其他用户更新，请刷新后重试',
        });
      }

      this.transitionPolicy.assertAllowed(
        user.role_code,
        issue.status,
        toStatus,
      );
      if (toStatus === 'CLOSED') {
        this.authorization.assertPermission(
          user.role_code,
          PermissionCodes.ISSUE_CLOSE,
        );
        requiredText(body.verification_result, 'verification_result', 10000);
      }
      if (issue.status === 'CLOSED') {
        this.authorization.assertPermission(
          user.role_code,
          PermissionCodes.ISSUE_REOPEN,
        );
        requiredText(body.reopen_reason, 'reopen_reason', 1000);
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
          ...(body.verification_result === undefined
            ? {}
            : {
                verification_result: optionalText(
                  body.verification_result,
                  'verification_result',
                  10000,
                ),
              }),
          closed_at: toStatus === 'CLOSED' ? new Date() : null,
          updated_by: user.id,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message: '问题已被其他用户更新，请刷新后重试',
        });
      }
      const updated = await transaction.issue.findUniqueOrThrow({
        where: { id: issue.id },
      });
      await transaction.issueLog.create({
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
          comment:
            optionalText(body.comment, 'comment', 1000) ??
            optionalText(body.reopen_reason, 'reopen_reason', 1000),
        },
      });
      return updated;
    });

    return toSummary(result);
  }

  private validateCreate(body: CreateIssueRequest) {
    return {
      owner_id: optionalText(body.owner_id, 'owner_id', 36),
      title: requiredText(body.title, 'title', 160),
      description: requiredText(body.description, 'description', 10000),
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

function toRegisterRow(
  issue: Prisma.IssueGetPayload<{ select: typeof issueRegisterSelect }>,
): IssueRegisterRow {
  return {
    id: issue.id,
    project_id: issue.project_id,
    project_no: issue.project.project_no,
    project_name: issue.project.name,
    issue_no: issue.issue_no,
    title: issue.title,
    description: issue.description,
    category: issue.category,
    risk_level: issue.risk_level,
    status: issue.status,
    reporter_name: issue.creator.display_name,
    ...(issue.owner ? { owner_name: issue.owner.display_name } : {}),
    discovered_at: issue.discovered_at.toISOString(),
    created_at: issue.created_at.toISOString(),
    updated_at: issue.updated_at.toISOString(),
    ...(issue.due_on ? { due_on: dateOnly(issue.due_on) } : {}),
    ...(issue.closed_at ? { closed_at: issue.closed_at.toISOString() } : {}),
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
  status: IssueStatus;
  category: IssueCategory;
  risk_level: RiskLevel;
  due_on: Date | null;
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
    status: issue.status,
    category: issue.category,
    risk_level: issue.risk_level,
    ...(issue.due_on ? { due_on: dateOnly(issue.due_on) } : {}),
    ...(issue.root_cause ? { root_cause: issue.root_cause } : {}),
    ...(issue.solution ? { solution: issue.solution } : {}),
    ...(issue.verification_result
      ? { verification_result: issue.verification_result }
      : {}),
    version: issue.version,
  };
}
