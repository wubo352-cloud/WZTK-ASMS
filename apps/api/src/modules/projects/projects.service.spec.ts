import { Prisma } from '@prisma/client';
import type { RoleCode, UserSummary } from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { ProjectsService } from './projects.service';

const manager = actor('PROJECT_MANAGER');
const supervisor = actor('AFTER_SALES_SUPERVISOR');
const createInput = {
  project_no: 'TEST-P001',
  name: '试用项目',
  customer_id: 'customer',
  manager_id: manager.id,
  initial_stage_name: '项目启动',
  planned_end_on: '2027-03-30',
};

describe('Project onboarding and maintenance', () => {
  const transaction = {
    customer: { findFirst: jest.fn(), create: jest.fn() },
    user: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    role: { findFirst: jest.fn() },
    project: {
      create: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    projectMember: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    projectStage: {
      aggregate: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
  };
  const database = {
    ...transaction,
    $transaction: jest.fn(
      (write: (client: typeof transaction) => Promise<unknown>) =>
        write(transaction),
    ),
  };
  const repository = { findProjectScope: jest.fn() };
  const projects = new ProjectsService(
    database as unknown as DatabaseService,
    new ProjectDataScopeService(repository),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    transaction.customer.findFirst.mockResolvedValue({ id: 'customer' });
    transaction.user.findFirst.mockResolvedValue({ id: manager.id });
    transaction.project.findFirst.mockResolvedValue({ id: 'project' });
  });

  const inProgressStage = {
    id: 'stage',
    name: '联机试运行',
    sequence: 2,
    status: 'IN_PROGRESS',
    planned_end_on: new Date('2026-12-03'),
    expected_end_on: null,
    completed_at: null,
    owner: null,
    blocker: null,
    next_action: null,
    acceptance_evidence: null,
    version: 2,
  };

  it('scopes stage completion and requires acceptance evidence before stamping the date', async () => {
    transaction.projectStage.findFirst.mockResolvedValue(inProgressStage);
    const base = { version: 2, status: 'DONE' } as const;
    await expect(
      projects.updateStage(manager, 'project', 'stage', base),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        fields: [{ field: 'acceptance_evidence', message: expect.any(String) }],
      },
    });
    expect(transaction.projectStage.updateMany).not.toHaveBeenCalled();
    transaction.projectStage.updateMany.mockResolvedValue({ count: 1 });
    transaction.projectStage.findUniqueOrThrow.mockResolvedValue({
      ...inProgressStage,
      status: 'DONE',
      completed_at: new Date('2026-12-03T10:00:00.000Z'),
      acceptance_evidence: '虚构验收记录 A-019',
      version: 3,
    });

    const result = await projects.updateStage(manager, 'project', 'stage', {
      ...base,
      acceptance_evidence: '虚构验收记录 A-019',
      expected_end_on: '2026-12-04',
    });

    expect(result).toMatchObject({
      completed_at: '2026-12-03T10:00:00.000Z',
      acceptance_evidence: '虚构验收记录 A-019',
      version: 3,
    });
    expect(transaction.projectStage.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'stage',
        project_id: 'project',
        deleted_at: null,
        version: 2,
      },
      data: expect.objectContaining({
        completed_at: expect.any(Date),
        expected_end_on: new Date('2026-12-04'),
        updated_by: manager.id,
      }),
    });
  });

  it('rejects stale versions and new owners outside the project', async () => {
    transaction.projectStage.findFirst.mockResolvedValue(inProgressStage);
    await expect(
      projects.updateStage(manager, 'project', 'stage', {
        version: 1,
        status: 'BLOCKED',
      }),
    ).rejects.toMatchObject({ status: 409 });
    transaction.user.findFirst.mockResolvedValue(null);
    await expect(
      projects.updateStage(manager, 'project', 'stage', {
        version: 2,
        status: 'BLOCKED',
        owner_id: 'outside-member',
      }),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        fields: [{ field: 'owner_id', message: expect.any(String) }],
      },
    });
    expect(transaction.user.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'outside-member',
        status: 'ACTIVE',
        OR: expect.arrayContaining([
          { managed_projects: { some: { id: 'project', deleted_at: null } } },
          {
            project_memberships: {
              some: expect.objectContaining({
                project_id: 'project',
                deleted_at: null,
              }),
            },
          },
        ]),
      }),
      select: { id: true },
    });
    expect(transaction.projectStage.updateMany).not.toHaveBeenCalled();
  });

  it('prevents managing a milestone on an out-of-scope project', async () => {
    transaction.project.findFirst.mockResolvedValue(null);
    await expect(
      projects.updateStage(manager, 'outside', 'stage', {
        version: 2,
        status: 'TODO',
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction.projectStage.findFirst).not.toHaveBeenCalled();
  });

  it('appends missing commissioning stages once and leaves present stages intact', async () => {
    const existing = [
      {
        ...inProgressStage,
        sequence: 4,
        name: '旧阶段',
        deleted_at: new Date('2026-12-01'),
      },
      { ...inProgressStage, name: '联机试运行', deleted_at: null },
    ];
    const full = [
      existing[1],
      { ...inProgressStage, name: '单机调试', sequence: 5, deleted_at: null },
      { ...inProgressStage, name: '验收', sequence: 6, deleted_at: null },
      { ...inProgressStage, name: '移交', sequence: 7, deleted_at: null },
    ];
    transaction.projectStage.findMany
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce(full);
    const first = await projects.addCommissioningStages(manager, 'project');
    const second = await projects.addCommissioningStages(manager, 'project');

    expect(first).toEqual(second);
    expect(transaction.projectStage.createMany).toHaveBeenCalledTimes(1);
    expect(transaction.projectStage.createMany).toHaveBeenCalledWith({
      data: ['单机调试', '验收', '移交'].map((name, index) => ({
        name,
        sequence: index + 5,
        project_id: 'project',
        created_by: manager.id,
        updated_by: manager.id,
      })),
    });
  });

  it('creates a project with its initial stage and manager membership in one write', async () => {
    transaction.project.create.mockResolvedValue(project());

    const result = await projects.create(supervisor, createInput);

    expect(transaction.project.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        customer_id: 'customer',
        manager_id: manager.id,
        stages: {
          create: expect.objectContaining({ sequence: 1, name: '项目启动' }),
        },
        members: {
          create: expect.objectContaining({
            user_id: manager.id,
            member_role: 'PROJECT_MANAGER',
            joined_on: expect.any(Date),
          }),
        },
      }),
      select: expect.any(Object),
    });
    expect(result).toMatchObject({
      id: 'project',
      planned_end_on: '2027-03-30',
      stages: [{ sequence: 1 }],
    });
  });

  it('requires a supervisor or system administrator to create projects', async () => {
    await expect(projects.create(manager, createInput)).rejects.toMatchObject({
      status: 403,
    });
    await expect(projects.createOptions(manager)).rejects.toMatchObject({
      status: 403,
    });
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a missing or ineligible project manager before the create write', async () => {
    transaction.user.findFirst.mockResolvedValue(null);
    await expect(
      projects.create(supervisor, createInput),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        fields: [{ field: 'manager_id', message: expect.any(String) }],
      },
    });
    expect(transaction.project.create).not.toHaveBeenCalled();
  });

  it('returns a conflict for an existing project number', async () => {
    transaction.project.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      projects.create(supervisor, createInput),
    ).rejects.toMatchObject({
      status: 409,
      response: { message: '项目编号已存在' },
    });
  });

  it('limits customer creation to authorized roles and returns only option fields', async () => {
    const input = { customer_code: ' TEST-C001 ', name: ' 试用客户 ' };
    await expect(projects.createCustomer(manager, input)).rejects.toMatchObject(
      {
        status: 403,
      },
    );
    expect(transaction.customer.create).not.toHaveBeenCalled();

    const customer = {
      id: 'customer',
      customer_code: 'TEST-C001',
      name: '试用客户',
    };
    transaction.customer.create.mockResolvedValue(customer);
    await expect(projects.createCustomer(supervisor, input)).resolves.toEqual(
      customer,
    );
    expect(transaction.customer.create).toHaveBeenCalledWith({
      data: {
        customer_code: 'TEST-C001',
        name: '试用客户',
        created_by: supervisor.id,
        updated_by: supervisor.id,
      },
      select: { id: true, customer_code: true, name: true },
    });
  });

  it('returns a conflict when a customer number is already in use', async () => {
    transaction.customer.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      projects.createCustomer(supervisor, {
        customer_code: 'TEST-C001',
        name: '试用客户',
      }),
    ).rejects.toMatchObject({
      status: 409,
      response: { message: '客户编号已存在' },
    });
  });

  it('blocks stage writes and option lookup for a project manager who is only a member', async () => {
    transaction.project.findFirst.mockResolvedValue(null);
    repository.findProjectScope.mockResolvedValue({
      id: 'project',
      manager_id: 'another-manager',
      deleted_at: null,
      membership: {
        joined_at: new Date('2020-01-01T00:00:00.000Z'),
        left_at: null,
        deleted_at: null,
      },
    });

    await expect(
      projects.addStage(manager, 'project', { name: '现场安装' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      projects.memberOptions(manager, 'project'),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction.project.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [{ id: 'project' }, { deleted_at: null, manager_id: manager.id }],
      },
      select: { id: true },
    });
    expect(transaction.projectStage.create).not.toHaveBeenCalled();
    expect(transaction.user.findMany).not.toHaveBeenCalled();
  });

  it('requires the current project version to update status and risk', async () => {
    transaction.project.updateMany.mockResolvedValue({ count: 0 });
    const update = { version: 1, status: 'RISK', risk_level: 'HIGH' } as const;
    await expect(
      projects.updateStatus(manager, 'project', update),
    ).rejects.toMatchObject({ status: 409 });
    expect(transaction.project.updateMany).toHaveBeenCalledWith({
      where: { id: 'project', version: 1 },
      data: expect.objectContaining({
        status: 'RISK',
        risk_level: 'HIGH',
        version: { increment: 1 },
      }),
    });

    transaction.project.updateMany.mockResolvedValue({ count: 1 });
    transaction.project.findUniqueOrThrow.mockResolvedValue({
      ...project(),
      ...update,
      version: 2,
    });
    await expect(
      projects.updateStatus(manager, 'project', update),
    ).resolves.toMatchObject({
      version: 2,
      status: 'RISK',
      risk_level: 'HIGH',
    });
  });

  it('keeps a repeated engineer assignment idempotent', async () => {
    transaction.user.findFirst.mockResolvedValue({ id: 'engineer' });
    transaction.projectMember.findUnique.mockResolvedValue(membership());
    await expect(
      projects.addEngineer(manager, 'project', 'engineer'),
    ).resolves.toMatchObject({ member_role: 'ENGINEER', user_id: 'engineer' });
    expect(transaction.projectMember.update).not.toHaveBeenCalled();
    expect(transaction.projectMember.create).not.toHaveBeenCalled();
  });

  it('records a named member using a disabled project roster account', async () => {
    transaction.projectMember.findFirst.mockResolvedValue(null);
    transaction.role.findFirst.mockResolvedValue({ id: 'engineer-role' });
    transaction.user.create.mockResolvedValue({ id: 'manual-entry' });
    transaction.projectMember.create.mockResolvedValue(manualMembership());

    await expect(
      projects.addNamedMember(manager, 'project', {
        display_name: '  演示成员  ',
      }),
    ).resolves.toMatchObject({
      user_id: 'manual-entry',
      display_name: '演示成员',
      member_role: 'ENGINEER',
      account_status: 'DISABLED',
    });
    expect(transaction.user.create).toHaveBeenCalledWith({
      data: {
        role_id: 'engineer-role',
        employee_no: expect.stringMatching(/^RST-[a-f0-9]{36}$/),
        login_name: expect.stringMatching(/^roster\.[a-f0-9]{64}$/),
        password_hash: '!disabled-project-roster',
        status: 'DISABLED',
        display_name: '演示成员',
        created_by: manager.id,
        updated_by: manager.id,
      },
      select: { id: true },
    });
    expect(transaction.projectMember.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        project_id: 'project',
        user_id: 'manual-entry',
        member_role: 'ENGINEER',
      }),
      select: expect.any(Object),
    });
    expect(database.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable',
    });
  });

  it('rejects unauthorized name assignment and a same-name active project member', async () => {
    const input = { display_name: '演示成员' };
    transaction.project.findFirst.mockResolvedValueOnce(null);
    await expect(
      projects.addNamedMember(manager, 'another-project', input),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction.projectMember.findFirst).not.toHaveBeenCalled();

    transaction.projectMember.findFirst.mockResolvedValueOnce({
      id: 'existing-membership',
    });
    await expect(
      projects.addNamedMember(manager, 'project', input),
    ).rejects.toMatchObject({
      status: 409,
      response: { message: expect.stringContaining('同名成员') },
    });
    expect(transaction.user.create).not.toHaveBeenCalled();
  });

  it('restores a removed manual roster entry by reusing its existing membership', async () => {
    transaction.projectMember.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'membership' });
    transaction.projectMember.update.mockResolvedValue(manualMembership());

    await expect(
      projects.addNamedMember(manager, 'project', { display_name: '演示成员' }),
    ).resolves.toMatchObject({
      id: 'membership',
      user_id: 'manual-entry',
      account_status: 'DISABLED',
    });
    expect(transaction.user.create).not.toHaveBeenCalled();
    expect(transaction.projectMember.update).toHaveBeenCalledWith({
      where: { id: 'membership' },
      data: expect.objectContaining({ deleted_at: null, left_on: null }),
      select: expect.any(Object),
    });
  });

  it('maps a concurrent manual identity duplicate to the same actionable conflict', async () => {
    transaction.projectMember.findFirst.mockResolvedValue(null);
    transaction.role.findFirst.mockResolvedValue({ id: 'engineer-role' });
    transaction.user.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      projects.addNamedMember(manager, 'project', { display_name: '演示成员' }),
    ).rejects.toMatchObject({
      status: 409,
      response: { message: expect.stringContaining('同名成员') },
    });
    expect(transaction.projectMember.create).not.toHaveBeenCalled();
  });

  it('rejects replacing a non-engineer project role and can reactivate an ended engineer', async () => {
    transaction.user.findFirst.mockResolvedValue({ id: 'engineer' });
    transaction.projectMember.findUnique.mockResolvedValueOnce({
      ...membership(),
      member_role: 'OBSERVER',
    });
    await expect(
      projects.addEngineer(manager, 'project', 'engineer'),
    ).rejects.toMatchObject({ status: 400 });

    transaction.projectMember.findUnique.mockResolvedValue({
      ...membership(),
      left_on: new Date('2021-01-01T00:00:00.000Z'),
    });
    transaction.projectMember.update.mockResolvedValue(membership());
    await expect(
      projects.addEngineer(manager, 'project', 'engineer'),
    ).resolves.toMatchObject({ member_role: 'ENGINEER' });
    expect(transaction.projectMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          left_on: null,
          deleted_at: null,
          updated_by: manager.id,
          version: { increment: 1 },
        }),
      }),
    );
  });

  it('revokes only an engineer membership, keeps the record, and allows repeat requests', async () => {
    transaction.projectMember.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(
      projects.revokeEngineer(manager, 'project', 'engineer'),
    ).resolves.toBeUndefined();
    await expect(
      projects.revokeEngineer(manager, 'project', 'engineer'),
    ).resolves.toBeUndefined();
    expect(transaction.projectMember.updateMany).toHaveBeenCalledWith({
      where: {
        project_id: 'project',
        user_id: 'engineer',
        member_role: 'ENGINEER',
        deleted_at: null,
      },
      data: {
        deleted_at: expect.any(Date),
        updated_by: manager.id,
        version: { increment: 1 },
      },
    });
  });
});

function actor(role: RoleCode): UserSummary {
  return {
    id: role,
    login_name: role,
    employee_no: role,
    display_name: role,
    role_code: role,
    status: 'ACTIVE',
  };
}

function project() {
  return {
    id: 'project',
    project_no: 'TEST-P001',
    name: '试用项目',
    status: 'NORMAL',
    risk_level: 'NONE',
    version: 1,
    planned_end_on: new Date('2027-03-30T00:00:00.000Z'),
    customer: { id: 'customer', customer_code: 'C001', name: '试用客户' },
    manager: { id: manager.id, display_name: manager.display_name },
    members: [],
    stages: [{ id: 'stage', sequence: 1, name: '项目启动', status: 'TODO' }],
  };
}

function membership() {
  return {
    id: 'membership',
    project_id: 'project',
    user_id: 'engineer',
    member_role: 'ENGINEER',
    joined_on: new Date('2020-01-01T00:00:00.000Z'),
    left_on: null,
    deleted_at: null,
    user: { display_name: '试用工程师', status: 'ACTIVE' },
  };
}

function manualMembership() {
  return {
    ...membership(),
    user_id: 'manual-entry',
    user: { display_name: '演示成员', status: 'DISABLED' },
  };
}
