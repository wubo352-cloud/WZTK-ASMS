import type { UserSummary } from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import type { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { FieldFollowupService } from './field-followup.service';

const now = new Date('2026-12-02T16:00:00Z');
const engineer: UserSummary = {
  id: 'engineer',
  employee_no: 'L005',
  login_name: 'engineer.local',
  display_name: '现场工程师',
  role_code: 'ENGINEER',
  status: 'ACTIVE',
};
const manager: UserSummary = {
  ...engineer,
  id: 'manager',
  role_code: 'PROJECT_MANAGER',
};
const project = { project_no: 'P001', name: '一号线' };
const issue = {
  id: 'issue',
  issue_no: 'ISS-0123',
  title: '工装定位失败',
  project_id: 'project',
  project,
  owner_id: engineer.id,
  owner: { display_name: engineer.display_name },
  status: 'RESOLVING',
  risk_level: 'HIGH',
  due_on: new Date('2026-12-02'),
  logs: [
    { action: 'UPDATE', id: 'assignment', from_status: null, to_status: null },
    {
      action: 'TRANSITION',
      id: 'failure',
      from_status: 'VERIFYING',
      to_status: 'RESOLVING',
    },
  ],
};

describe(FieldFollowupService.name, () => {
  const db = {
    issue: { findMany: jest.fn(), count: jest.fn() },
    projectStage: { findMany: jest.fn(), count: jest.fn() },
    issueReminderRead: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    $transaction: (queries: readonly Promise<unknown>[]) =>
      Promise.all(queries),
  };
  const scoped = {
    deleted_at: null,
    members: { some: { user_id: engineer.id } },
  };
  const scope = { buildProjectFilter: jest.fn() };
  const service = new FieldFollowupService(
    db as unknown as DatabaseService,
    scope as unknown as ProjectDataScopeService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    scope.buildProjectFilter.mockReturnValue(scoped);
    db.issue.findMany.mockResolvedValue([issue]);
    db.issueReminderRead.findMany.mockResolvedValue([]);
  });

  it('derives engineer reminders for personally assigned issues and Shanghai business dates', async () => {
    db.issueReminderRead.findMany.mockResolvedValue([
      { reminder_key: 'issue:ASSIGNED:assignment', read_at: now },
    ]);
    const reminders = await service.reminders(engineer, now);
    expect(reminders.map((item) => item.kind)).toEqual([
      'VERIFY_FAILED',
      'OVERDUE',
      'ASSIGNED',
    ]);
    expect(reminders[2]).toMatchObject({
      id: 'issue:ASSIGNED:assignment',
      personal: true,
      read_at: now.toISOString(),
    });
    expect(reminders[1]).not.toHaveProperty('read_at');
    expect(db.issue.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          owner_id: engineer.id,
          project: { deleted_at: null },
          status: { not: 'CLOSED' },
        }),
      }),
    );
    expect(scope.buildProjectFilter).not.toHaveBeenCalled();
    expect(db.issueReminderRead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ user_id: engineer.id }),
      }),
    );
  });

  it('applies the managed-project scope and queues pending verification only for managers', async () => {
    db.issue.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        ...issue,
        status: 'VERIFYING',
        owner_id: null,
        due_on: new Date('2026-12-05'),
        logs: [
          {
            action: 'TRANSITION',
            id: 'pending',
            from_status: 'RESOLVING',
            to_status: 'VERIFYING',
          },
        ],
      },
    ]);
    const reminders = await service.reminders(manager, now);
    expect(reminders.map((item) => item.kind)).toEqual([
      'WAITING_VERIFICATION',
      'DUE_SOON',
      'UNASSIGNED',
    ]);
    expect(reminders.every((item) => item.personal === undefined)).toBe(true);
    expect(scope.buildProjectFilter).toHaveBeenCalledWith(
      manager,
      'MANAGE',
      now,
    );
    await expect(
      service.reminders({ ...manager, role_code: 'EXECUTIVE_VIEWER' }, now),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.issue.findMany).toHaveBeenCalledTimes(2);
  });

  it('deduplicates managed assignments and keeps external managers out of verification', async () => {
    const external = {
      ...issue,
      id: 'external',
      owner_id: manager.id,
      status: 'VERIFYING',
    };
    const internal = { ...external, id: 'internal' };
    db.issue.findMany
      .mockResolvedValueOnce([external, internal])
      .mockResolvedValueOnce([internal]);

    const reminders = await service.reminders(manager, now);
    expect(reminders.filter((item) => item.issue_id === external.id)).toEqual([
      expect.objectContaining({ kind: 'OVERDUE', personal: true }),
      expect.objectContaining({ kind: 'ASSIGNED', personal: true }),
    ]);
    expect(reminders.filter((item) => item.issue_id === internal.id)).toEqual([
      expect.objectContaining({ kind: 'OVERDUE', personal: true }),
      expect.objectContaining({ kind: 'WAITING_VERIFICATION' }),
      expect.objectContaining({ kind: 'ASSIGNED', personal: true }),
    ]);
    expect(
      reminders.find((item) => item.kind === 'WAITING_VERIFICATION'),
    ).not.toHaveProperty('personal');
  });

  it('stores read status only for the current user and only for a current reminder', async () => {
    db.issueReminderRead.findUniqueOrThrow.mockResolvedValue({ read_at: now });
    const id = 'issue:VERIFY_FAILED:failure';
    await expect(service.markRead(engineer, id, now)).resolves.toEqual({
      id,
      read_at: now.toISOString(),
    });
    expect(db.issueReminderRead.createMany).toHaveBeenCalledWith({
      data: { user_id: engineer.id, reminder_key: id },
      skipDuplicates: true,
    });
    await expect(
      service.markRead(engineer, 'issue:VERIFY_FAILED:old', now),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.issueReminderRead.createMany).toHaveBeenCalledTimes(1);
  });

  it('searches only scoped closed records with verification results and uses the same filter for totals', async () => {
    db.issue.findMany.mockResolvedValue([
      {
        ...issue,
        category: 'MECHANICAL',
        equipment: '一号工装',
        station: '定位站',
        alarm_code: 'E101',
        closed_at: now,
        verification_result: '连续试运行通过',
      },
    ]);
    db.issue.count.mockResolvedValue(21);
    await expect(
      service.lessons(engineer, {
        keyword: '工装',
        category: 'MECHANICAL',
        page: '2',
      }),
    ).resolves.toMatchObject({
      data: [
        {
          issue_id: issue.id,
          project_id: issue.project_id,
          equipment: '一号工装',
          station: '定位站',
          alarm_code: 'E101',
          verification_result: '连续试运行通过',
        },
      ],
      page: 2,
      page_size: 20,
      total: 21,
    });
    const [{ where }] = db.issue.findMany.mock.calls[0];
    expect(where).toMatchObject({
      project: scoped,
      status: 'CLOSED',
      verification_result: { not: null },
      category: 'MECHANICAL',
    });
    expect(where.OR).toContainEqual({ title: { contains: '工装' } });
    expect(where.OR).toContainEqual({ equipment: { contains: '工装' } });
    expect(where.OR).toContainEqual({ station: { contains: '工装' } });
    expect(where.OR).toContainEqual({ alarm_code: { contains: '工装' } });
    expect(db.issue.count).toHaveBeenCalledWith({ where });
    expect(db.issue.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 20 }),
    );
    await expect(
      service.lessons(engineer, { page: '1e3' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('retrieves active project milestones with recorded acceptance evidence within read scope', async () => {
    db.projectStage.findMany.mockResolvedValue([
      {
        id: 'stage',
        name: '试产验收',
        project_id: 'project',
        project,
        acceptance_evidence: '交接记录 004',
        completed_at: now,
        owner: null,
      },
    ]);
    db.projectStage.count.mockResolvedValue(1);
    await expect(
      service.acceptance(engineer, { keyword: '交接' }),
    ).resolves.toMatchObject({
      data: [
        {
          stage_id: 'stage',
          stage_name: '试产验收',
          acceptance_evidence: '交接记录 004',
        },
      ],
      total: 1,
    });
    expect(db.projectStage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deleted_at: null,
          project: scoped,
          status: 'DONE',
          acceptance_evidence: { not: null },
        }),
      }),
    );
    expect(scope.buildProjectFilter).toHaveBeenCalledWith(engineer, 'READ');
  });
});
