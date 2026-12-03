import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  MANAGED_PERSONNEL_ROLES,
  PERSONNEL_DEPARTMENTS,
  PERSONNEL_POSITIONS,
  PERSONNEL_PROJECT_SCOPES,
  PERSONNEL_REPORT_SCOPES,
  type CreatePersonnelRequest,
  type ManagedPersonnelRole,
  type PersonnelOptionsResponse,
  type PersonnelRecord,
  type UpdatePersonnelRequest,
  type UserSummary,
} from '@wztk/contracts';

import {
  enumValue,
  invalid,
  requiredText,
} from '../../common/validation/request-validation';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { PasswordHasher } from '../auth/crypto/password-hasher.service';
import { ROLE_PERMISSION_CODES } from '../authorization/authorization.constants';

const personnelSelect = {
  id: true,
  employee_no: true,
  login_name: true,
  display_name: true,
  position_code: true,
  department_code: true,
  report_scope: true,
  project_scope: true,
  permission_codes: true,
  status: true,
  version: true,
  role: { select: { code: true } },
} satisfies Prisma.UserSelect;

type PersonnelRow = Prisma.UserGetPayload<{ select: typeof personnelSelect }>;

@Injectable()
export class PersonnelService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async list(): Promise<readonly PersonnelRecord[]> {
    const rows = await this.database.user.findMany({
      where: { deleted_at: null },
      orderBy: [{ employee_no: 'asc' }, { id: 'asc' }],
      select: personnelSelect,
    });
    return rows.map(toRecord);
  }

  options(): PersonnelOptionsResponse['data'] {
    return {
      role_permissions: {
        EXECUTIVE_VIEWER: ROLE_PERMISSION_CODES.EXECUTIVE_VIEWER,
        AFTER_SALES_SUPERVISOR: ROLE_PERMISSION_CODES.AFTER_SALES_SUPERVISOR,
        PROJECT_MANAGER: ROLE_PERMISSION_CODES.PROJECT_MANAGER,
        ENGINEER: ROLE_PERMISSION_CODES.ENGINEER,
      },
    };
  }

  async create(
    actor: UserSummary,
    requestId: string,
    request: CreatePersonnelRequest,
  ): Promise<PersonnelRecord> {
    const details = readDetails(request);
    const passwordHash = await this.passwordHasher.hashPassword(
      readPassword(request.password),
    );
    return this.write(async (transaction) => {
      await assertIdentifierAvailability(transaction, details);
      const { role_code, permission_codes, ...profile } = details;
      const roleId = await findRoleId(transaction, role_code);
      const created = await transaction.user.create({
        data: {
          ...profile,
          permission_codes: permission_codes ?? Prisma.DbNull,
          password_hash: passwordHash,
          role_id: roleId,
          created_by: actor.id,
          updated_by: actor.id,
        },
        select: personnelSelect,
      });
      const record = toRecord(created);
      await audit(transaction, actor.id, requestId, 'CREATE', record);
      return record;
    });
  }

  async update(
    actor: UserSummary,
    requestId: string,
    personnelId: string,
    request: UpdatePersonnelRequest,
  ): Promise<PersonnelRecord> {
    const id = requiredText(personnelId, 'id', 36);
    const details = readDetails(request);
    if (!Number.isSafeInteger(request.version) || request.version < 1) {
      invalid('version', '必须为正整数');
    }
    const passwordHash =
      request.password === undefined
        ? undefined
        : await this.passwordHasher.hashPassword(
            readPassword(request.password),
          );

    return this.write(async (transaction) => {
      const existing = await transaction.user.findFirst({
        where: { id, deleted_at: null },
        select: { ...personnelSelect, password_hash: true },
      });
      if (!existing) {
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: '人员不存在',
        });
      }
      if (existing.role.code === 'SYSTEM_ADMIN') {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: '系统管理员账号由部署配置维护',
        });
      }
      if (existing.version !== request.version) conflict();
      if (
        details.status === 'ACTIVE' &&
        passwordHash === undefined &&
        !existing.password_hash.startsWith('$argon2')
      ) {
        invalid('password', '启用仅有项目成员资料的账号时，必须设置初始密码');
      }

      await assertIdentifierAvailability(transaction, details, id);
      const { role_code, permission_codes, ...profile } = details;
      const roleId = await findRoleId(transaction, role_code);
      const revokeCredentials =
        passwordHash !== undefined || details.status !== existing.status;
      const changed = await transaction.user.updateMany({
        where: { id, version: request.version, deleted_at: null },
        data: {
          ...profile,
          permission_codes: permission_codes ?? Prisma.DbNull,
          role_id: roleId,
          ...(passwordHash !== undefined && { password_hash: passwordHash }),
          ...(revokeCredentials && { credential_version: { increment: 1 } }),
          updated_by: actor.id,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) conflict();

      if (revokeCredentials) {
        await transaction.userSession.updateMany({
          where: { user_id: id, revoked_at: null },
          data: { revoked_at: new Date() },
        });
      }
      const row = await transaction.user.findUniqueOrThrow({
        where: { id },
        select: personnelSelect,
      });
      const record = toRecord(row);
      await audit(transaction, actor.id, requestId, 'UPDATE', record, existing);
      return record;
    });
  }

  private async write<T>(
    work: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.database.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') conflict('工号或登录名已被使用');
        if (error.code === 'P2034') conflict();
      }
      throw error;
    }
  }
}

function readDetails(request: CreatePersonnelRequest | UpdatePersonnelRequest) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    invalid('body', '必须提供人员资料');
  }
  const role_code = enumValue(
    request.role_code,
    'role_code',
    MANAGED_PERSONNEL_ROLES,
  );
  const available = ROLE_PERMISSION_CODES[role_code];
  const requestedPermissions = request.permission_codes;
  if (
    requestedPermissions != null &&
    (!Array.isArray(requestedPermissions) ||
      requestedPermissions.length > available.length ||
      requestedPermissions.some(
        (permission) => !available.includes(permission),
      ))
  ) {
    invalid('permission_codes', '只允许选择当前业务角色包含的权限');
  }
  return {
    role_code,
    employee_no: requiredText(request.employee_no, 'employee_no', 40),
    login_name: requiredText(request.login_name, 'login_name', 80),
    display_name: requiredText(request.display_name, 'display_name', 80),
    position_code: enumValue(
      request.position_code,
      'position_code',
      PERSONNEL_POSITIONS,
    ),
    department_code: enumValue(
      request.department_code,
      'department_code',
      PERSONNEL_DEPARTMENTS,
    ),
    report_scope: enumValue(
      request.report_scope,
      'report_scope',
      PERSONNEL_REPORT_SCOPES,
    ),
    project_scope: enumValue(
      request.project_scope,
      'project_scope',
      PERSONNEL_PROJECT_SCOPES,
    ),
    status: enumValue(request.status, 'status', [
      'ACTIVE',
      'DISABLED',
    ] as const),
    permission_codes:
      requestedPermissions == null
        ? null
        : available.filter((permission) =>
            requestedPermissions.includes(permission),
          ),
  };
}

function readPassword(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.length < 12 ||
    value.length > 128
  ) {
    invalid('password', '密码必须为 12–128 个字符');
  }
  return value;
}

async function assertIdentifierAvailability(
  transaction: Prisma.TransactionClient,
  details: Pick<PersonnelRecord, 'employee_no' | 'login_name'>,
  existingId?: string,
) {
  const identifiers = [details.employee_no, details.login_name];
  const conflicting = await transaction.user.findFirst({
    where: {
      ...(existingId !== undefined && { id: { not: existingId } }),
      OR: [
        { employee_no: { in: identifiers } },
        { login_name: { in: identifiers } },
      ],
    },
    select: { id: true },
  });
  if (conflicting) conflict('工号或登录名已被使用');
}

async function findRoleId(
  transaction: Prisma.TransactionClient,
  code: ManagedPersonnelRole,
): Promise<string> {
  const role = await transaction.role.findFirst({
    where: { code, deleted_at: null },
    select: { id: true },
  });
  if (!role) invalid('role_code', '业务角色尚未启用');
  return role.id;
}

function toRecord(row: PersonnelRow): PersonnelRecord {
  const { role, permission_codes: storedPermissions } = row;
  return {
    id: row.id,
    employee_no: row.employee_no,
    login_name: row.login_name,
    display_name: row.display_name,
    position_code: row.position_code,
    department_code: row.department_code,
    role_code: role.code,
    report_scope: row.report_scope,
    project_scope: row.project_scope,
    status: row.status,
    version: row.version,
    permission_codes:
      storedPermissions === null
        ? null
        : ROLE_PERMISSION_CODES[role.code].filter(
            (permission) =>
              Array.isArray(storedPermissions) &&
              storedPermissions.includes(permission),
          ),
  };
}

async function audit(
  transaction: Prisma.TransactionClient,
  actorId: string,
  requestId: string,
  action: 'CREATE' | 'UPDATE',
  record: PersonnelRecord,
  previous?: PersonnelRow,
) {
  const summary = {
    position_code: record.position_code,
    department_code: record.department_code,
    role_code: record.role_code,
    project_scope: record.project_scope,
    report_scope: record.report_scope,
    status: record.status,
    permission_codes:
      record.permission_codes === null ? null : [...record.permission_codes],
  };
  await transaction.operationLog.create({
    data: {
      actor_id: actorId,
      action,
      request_id: requestId,
      object_type: 'company_personnel',
      object_id: record.id,
      summary: previous
        ? { ...summary, previous_version: previous.version }
        : summary,
    },
  });
}

function conflict(message = '人员资料已被其他操作更新，请刷新后重试'): never {
  throw new ConflictException({ code: 'VERSION_CONFLICT', message });
}
