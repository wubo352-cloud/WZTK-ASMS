import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AddProjectStageRequest,
  CreateNamedProjectMemberRequest,
  CreateProjectCustomerRequest,
  CreateProjectRequest,
  ProjectCreateOptions,
  ProjectCustomerOption,
  ProjectDetail,
  ProjectMemberSummary,
  ProjectStageSummary,
  ProjectSummary,
  ProjectUserOption,
  UpdateProjectStatusRequest,
  UserSummary,
} from '@wztk/contracts';
import { createHash } from 'node:crypto';

import {
  enumValue,
  invalid,
  isoDate,
  optionalText,
  requiredText,
} from '../../common/validation/request-validation';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';

const ASSIGNABLE_MANAGER_ROLES = [
  'PROJECT_MANAGER',
  'AFTER_SALES_SUPERVISOR',
] as const;
const PROJECT_STATUSES = [
  'NORMAL',
  'RISK',
  'ABNORMAL',
  'COMPLETED',
  'ARCHIVED',
] as const;
const RISK_LEVELS = ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MANUAL_MEMBER_PASSWORD_HASH = '!disabled-project-roster';
const DUPLICATE_MEMBER_NAME =
  '该项目已录入同名成员，请检查项目名单。如果是另一位已有账号的成员，请按工号选择。';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
  ) {}

  async list(user: UserSummary): Promise<readonly ProjectSummary[]> {
    const projects = await this.database.project.findMany({
      where: this.projectScope.buildProjectFilter(user, 'READ'),
      orderBy: [{ risk_level: 'desc' }, { updated_at: 'desc' }],
      select: projectSummarySelect,
    });

    return projects.map(toProjectSummary);
  }

  async detail(user: UserSummary, projectId: string): Promise<ProjectDetail> {
    await this.projectScope.assertProjectAccess(user, projectId, 'READ');

    const project = await this.database.project.findFirst({
      where: { id: projectId, deleted_at: null },
      select: projectDetailSelect,
    });

    if (!project) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: '项目不存在' });
    }

    return toProjectDetail(project);
  }

  async createOptions(user: UserSummary): Promise<ProjectCreateOptions> {
    assertCanCreateProject(user);
    const [customers, managers] = await Promise.all([
      this.database.customer.findMany({
        where: { deleted_at: null },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: customerOptionSelect,
      }),
      this.database.user.findMany({
        where: activeUsersWithRoles(ASSIGNABLE_MANAGER_ROLES),
        orderBy: [{ display_name: 'asc' }, { id: 'asc' }],
        select: userOptionSelect,
      }),
    ]);
    return { customers, managers };
  }

  async createCustomer(
    user: UserSummary,
    body: CreateProjectCustomerRequest,
  ): Promise<ProjectCustomerOption> {
    assertCanCreateProject(user);
    assertRequestBody(body);
    const customerCode = requiredText(body.customer_code, 'customer_code', 60);
    const name = requiredText(body.name, 'name', 120);

    return this.writeTransaction(
      (transaction) =>
        transaction.customer.create({
          data: {
            customer_code: customerCode,
            name,
            created_by: user.id,
            updated_by: user.id,
          },
          select: customerOptionSelect,
        }),
      '客户编号已存在',
    );
  }

  async create(
    user: UserSummary,
    body: CreateProjectRequest,
  ): Promise<ProjectDetail> {
    assertCanCreateProject(user);
    assertRequestBody(body);
    const projectNo = requiredText(body.project_no, 'project_no', 60);
    const name = requiredText(body.name, 'name', 160);
    const customerId = requiredText(body.customer_id, 'customer_id', 36);
    const managerId = requiredText(body.manager_id, 'manager_id', 36);
    const stageName = requiredText(
      body.initial_stage_name,
      'initial_stage_name',
      120,
    );
    const plannedEndOn = readOptionalDate(
      body.planned_end_on,
      'planned_end_on',
    );
    const description = optionalText(body.description, 'description', 10000);
    const actor = { created_by: user.id, updated_by: user.id };

    const project = await this.writeTransaction(async (transaction) => {
      const customer = await transaction.customer.findFirst({
        where: { id: customerId, deleted_at: null },
        select: { id: true },
      });
      if (!customer) invalid('customer_id', '请选择有效的客户');

      const manager = await transaction.user.findFirst({
        where: {
          id: managerId,
          ...activeUsersWithRoles(ASSIGNABLE_MANAGER_ROLES),
        },
        select: { id: true },
      });
      if (!manager) invalid('manager_id', '请选择有效的项目经理或售后主管');

      return transaction.project.create({
        data: {
          customer_id: customer.id,
          manager_id: manager.id,
          project_no: projectNo,
          name,
          planned_end_on: plannedEndOn,
          description,
          ...actor,
          stages: { create: { sequence: 1, name: stageName, ...actor } },
          members: {
            create: {
              user_id: manager.id,
              member_role: 'PROJECT_MANAGER',
              joined_on: shanghaiBusinessDay(),
              ...actor,
            },
          },
        },
        select: projectDetailSelect,
      });
    }, '项目编号已存在');
    return toProjectDetail(project);
  }

  async updateStatus(
    user: UserSummary,
    projectId: string,
    body: UpdateProjectStatusRequest,
  ): Promise<ProjectDetail> {
    assertRequestBody(body);
    if (!Number.isSafeInteger(body.version) || body.version < 1) {
      invalid('version', '必须为正整数');
    }
    const status = enumValue(body.status, 'status', PROJECT_STATUSES);
    const riskLevel = enumValue(body.risk_level, 'risk_level', RISK_LEVELS);

    const project = await this.writeTransaction(async (transaction) => {
      await this.assertCanManageProject(transaction, user, projectId);
      const changed = await transaction.project.updateMany({
        where: { id: projectId, version: body.version },
        data: {
          status,
          risk_level: riskLevel,
          updated_by: user.id,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) projectConflict();
      return transaction.project.findUniqueOrThrow({
        where: { id: projectId },
        select: projectDetailSelect,
      });
    });
    return toProjectDetail(project);
  }

  async memberOptions(
    user: UserSummary,
    projectId: string,
  ): Promise<readonly ProjectUserOption[]> {
    await this.projectScope.assertProjectAccess(user, projectId, 'MANAGE');
    const today = shanghaiBusinessDay();
    return this.database.user.findMany({
      where: {
        ...activeUsersWithRoles(['ENGINEER']),
        project_memberships: {
          none: {
            project_id: projectId,
            OR: [
              { member_role: { not: 'ENGINEER' } },
              {
                deleted_at: null,
                joined_on: { lte: today },
                OR: [{ left_on: null }, { left_on: { gte: today } }],
              },
            ],
          },
        },
      },
      orderBy: [{ display_name: 'asc' }, { id: 'asc' }],
      select: { ...userOptionSelect, employee_no: true },
    });
  }

  async addNamedMember(
    user: UserSummary,
    projectId: string,
    body: CreateNamedProjectMemberRequest,
  ): Promise<ProjectMemberSummary> {
    assertRequestBody(body);
    const displayName = requiredText(body.display_name, 'display_name', 80)
      .normalize('NFC')
      .replace(/\s+/gu, ' ');
    const nameKey = createHash('sha256')
      .update(
        JSON.stringify([projectId.toLowerCase(), displayName.toLowerCase()]),
      )
      .digest('hex');
    const loginName = `roster.${nameKey}`;
    const employeeNo = `RST-${nameKey.slice(0, 36)}`;
    const actor = { created_by: user.id, updated_by: user.id };
    const today = shanghaiBusinessDay();

    const member = await this.writeTransaction(async (transaction) => {
      await this.assertCanManageProject(transaction, user, projectId);

      const duplicate = await transaction.projectMember.findFirst({
        where: {
          project_id: projectId,
          deleted_at: null,
          joined_on: { lte: today },
          OR: [{ left_on: null }, { left_on: { gte: today } }],
          user: { display_name: displayName, deleted_at: null },
        },
        select: { id: true },
      });
      if (duplicate) projectConflict(DUPLICATE_MEMBER_NAME);

      const previous = await transaction.projectMember.findFirst({
        where: {
          project_id: projectId,
          member_role: 'ENGINEER',
          user: {
            login_name: loginName,
            employee_no: employeeNo,
            password_hash: MANUAL_MEMBER_PASSWORD_HASH,
            status: 'DISABLED',
            deleted_at: null,
            role: { code: 'ENGINEER', deleted_at: null },
          },
        },
        select: { id: true },
      });
      if (previous) {
        return transaction.projectMember.update({
          where: { id: previous.id },
          data: reactivateMembership(today, user.id),
          select: projectMemberSelect,
        });
      }

      const role = await transaction.role.findFirst({
        where: { code: 'ENGINEER', deleted_at: null },
        select: { id: true },
      });
      if (!role) projectConflict('工程师角色尚未配置，请联系管理员。');

      // The name-derived identifiers are scoped to the project and unique in
      // MySQL, so concurrent submissions cannot create two roster entries.
      const account = await transaction.user.create({
        data: {
          role_id: role.id,
          employee_no: employeeNo,
          login_name: loginName,
          display_name: displayName,
          password_hash: MANUAL_MEMBER_PASSWORD_HASH,
          status: 'DISABLED',
          ...actor,
        },
        select: { id: true },
      });
      return transaction.projectMember.create({
        data: {
          project_id: projectId,
          user_id: account.id,
          member_role: 'ENGINEER',
          joined_on: today,
          ...actor,
        },
        select: projectMemberSelect,
      });
    }, DUPLICATE_MEMBER_NAME);
    return toProjectMember(member);
  }

  async addEngineer(
    user: UserSummary,
    projectId: string,
    userId: string,
  ): Promise<ProjectMemberSummary> {
    const member = await this.writeTransaction(async (transaction) => {
      await this.assertCanManageProject(transaction, user, projectId);
      const engineer = await transaction.user.findFirst({
        where: { id: userId, ...activeUsersWithRoles(['ENGINEER']) },
        select: { id: true },
      });
      if (!engineer) invalid('user_id', '请选择有效的工程师账号');

      const where = {
        project_id_user_id: { project_id: projectId, user_id: engineer.id },
      };
      const existing = await transaction.projectMember.findUnique({
        where,
        select: { ...projectMemberSelect, deleted_at: true },
      });
      const today = shanghaiBusinessDay();
      if (existing) {
        if (existing.member_role !== 'ENGINEER') {
          invalid('user_id', '无法通过此操作更改现有成员的项目角色');
        }
        if (
          !existing.deleted_at &&
          existing.joined_on <= today &&
          (!existing.left_on || existing.left_on >= today)
        ) {
          return existing;
        }

        return transaction.projectMember.update({
          where,
          data: reactivateMembership(today, user.id),
          select: projectMemberSelect,
        });
      }

      return transaction.projectMember.create({
        data: {
          project_id: projectId,
          user_id: engineer.id,
          member_role: 'ENGINEER',
          joined_on: today,
          created_by: user.id,
          updated_by: user.id,
        },
        select: projectMemberSelect,
      });
    });
    return toProjectMember(member);
  }

  async revokeEngineer(
    user: UserSummary,
    projectId: string,
    userId: string,
  ): Promise<void> {
    await this.writeTransaction(async (transaction) => {
      await this.assertCanManageProject(transaction, user, projectId);
      await transaction.projectMember.updateMany({
        where: {
          project_id: projectId,
          user_id: userId,
          member_role: 'ENGINEER',
          deleted_at: null,
        },
        data: {
          deleted_at: new Date(),
          updated_by: user.id,
          version: { increment: 1 },
        },
      });
    });
  }

  async addStage(
    user: UserSummary,
    projectId: string,
    body: AddProjectStageRequest,
  ): Promise<ProjectStageSummary> {
    assertRequestBody(body);
    const name = requiredText(body.name, 'name', 120);
    const plannedEndOn = readOptionalDate(
      body.planned_end_on,
      'planned_end_on',
    );
    const stage = await this.writeTransaction(async (transaction) => {
      await this.assertCanManageProject(transaction, user, projectId);
      const lastStage = await transaction.projectStage.aggregate({
        where: { project_id: projectId },
        _max: { sequence: true },
      });
      return transaction.projectStage.create({
        data: {
          project_id: projectId,
          sequence: (lastStage._max.sequence ?? 0) + 1,
          name,
          planned_end_on: plannedEndOn,
          created_by: user.id,
          updated_by: user.id,
        },
        select: projectStageSelect,
      });
    });
    return toProjectStage(stage);
  }

  private async assertCanManageProject(
    transaction: Prisma.TransactionClient,
    user: UserSummary,
    projectId: string,
  ): Promise<void> {
    const project = await transaction.project.findFirst({
      where: {
        AND: [
          { id: projectId },
          this.projectScope.buildProjectFilter(user, 'MANAGE'),
        ],
      },
      select: { id: true },
    });
    if (!project) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '无权管理该项目',
      });
    }
  }

  private async writeTransaction<T>(
    write: (transaction: Prisma.TransactionClient) => Promise<T>,
    duplicateMessage?: string,
  ): Promise<T> {
    try {
      return await this.database.$transaction(write, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') projectConflict(duplicateMessage);
        if (error.code === 'P2034') projectConflict();
      }
      throw error;
    }
  }
}

const customerOptionSelect = {
  id: true,
  customer_code: true,
  name: true,
} as const;

const userOptionSelect = { id: true, display_name: true } as const;

const projectSummarySelect = {
  id: true,
  project_no: true,
  name: true,
  customer_id: true,
  manager_id: true,
  status: true,
  risk_level: true,
  planned_end_on: true,
  version: true,
} as const;

const projectMemberSelect = {
  id: true,
  project_id: true,
  user_id: true,
  member_role: true,
  joined_on: true,
  left_on: true,
  user: { select: { display_name: true, status: true } },
} as const;

const projectStageSelect = {
  id: true,
  sequence: true,
  name: true,
  status: true,
  planned_end_on: true,
} as const;

const projectDetailSelect = {
  ...projectSummarySelect,
  description: true,
  customer: { select: customerOptionSelect },
  manager: { select: userOptionSelect },
  members: {
    where: { deleted_at: null },
    orderBy: { joined_on: 'asc' },
    select: projectMemberSelect,
  },
  stages: {
    where: { deleted_at: null },
    orderBy: { sequence: 'asc' },
    select: projectStageSelect,
  },
} as const satisfies Prisma.ProjectSelect;

function toProjectDetail(
  project: Prisma.ProjectGetPayload<{ select: typeof projectDetailSelect }>,
): ProjectDetail {
  return {
    ...toProjectSummary(project),
    ...(project.description ? { description: project.description } : {}),
    customer: project.customer,
    manager: project.manager,
    members: project.members.map(toProjectMember),
    stages: project.stages.map(toProjectStage),
  };
}

function toProjectMember(
  member: Prisma.ProjectMemberGetPayload<{
    select: typeof projectMemberSelect;
  }>,
): ProjectMemberSummary {
  return {
    id: member.id,
    project_id: member.project_id,
    user_id: member.user_id,
    display_name: member.user.display_name,
    member_role: member.member_role,
    account_status: member.user.status,
    joined_on: dateOnly(member.joined_on),
    ...(member.left_on ? { left_on: dateOnly(member.left_on) } : {}),
  };
}

function reactivateMembership(today: Date, actorId: string) {
  return {
    joined_on: today,
    left_on: null,
    deleted_at: null,
    updated_by: actorId,
    version: { increment: 1 },
  };
}

function toProjectStage(
  stage: Prisma.ProjectStageGetPayload<{ select: typeof projectStageSelect }>,
): ProjectStageSummary {
  return {
    id: stage.id,
    sequence: stage.sequence,
    name: stage.name,
    status: stage.status,
    ...(stage.planned_end_on
      ? { planned_end_on: dateOnly(stage.planned_end_on) }
      : {}),
  };
}

function activeUsersWithRoles(
  roles: readonly UserSummary['role_code'][],
): Prisma.UserWhereInput {
  return {
    status: 'ACTIVE',
    deleted_at: null,
    role: { code: { in: [...roles] }, deleted_at: null },
  };
}

function assertCanCreateProject(user: UserSummary): void {
  if (
    user.role_code !== 'SYSTEM_ADMIN' &&
    user.role_code !== 'AFTER_SALES_SUPERVISOR'
  ) {
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: '仅系统管理员或售后主管可新建客户和项目',
    });
  }
}

function assertRequestBody(body: unknown): void {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    invalid('body', '必须提供项目内容');
  }
}

function readOptionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === '') return undefined;
  const date = isoDate(value, field);
  if (date.getUTCFullYear() < 1000)
    invalid(field, '年份必须在 1000 至 9999 之间');
  return date;
}

function shanghaiBusinessDay(): Date {
  const businessDate = dateOnly(new Date(Date.now() + SHANGHAI_OFFSET_MS));
  return new Date(`${businessDate}T00:00:00.000Z`);
}

function projectConflict(
  message = '项目已被其他操作更新，请刷新后重试',
): never {
  throw new ConflictException({ code: 'VERSION_CONFLICT', message });
}

function toProjectSummary(project: {
  id: string;
  project_no: string;
  name: string;
  customer_id: string;
  manager_id: string;
  status: ProjectSummary['status'];
  risk_level: ProjectSummary['risk_level'];
  planned_end_on: Date | null;
  version: number;
}): ProjectSummary {
  return {
    id: project.id,
    project_no: project.project_no,
    name: project.name,
    customer_id: project.customer_id,
    manager_id: project.manager_id,
    status: project.status,
    risk_level: project.risk_level,
    ...(project.planned_end_on
      ? { planned_end_on: dateOnly(project.planned_end_on) }
      : {}),
    version: project.version,
  };
}

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}
