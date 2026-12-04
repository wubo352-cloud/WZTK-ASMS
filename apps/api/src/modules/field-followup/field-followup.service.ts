import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  IssueCategory,
  IssueLesson,
  IssueReminder,
  IssueReminderKind,
  IssueReminderReadReceipt,
  MilestoneAcceptance,
  UserSummary,
} from '@wztk/contracts';

import {
  enumValue,
  invalid,
  optionalText,
  requiredText,
} from '../../common/validation/request-validation';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { dateOnly } from '../projects/projects.service';

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const pageSize = 20;
const categories: readonly IssueCategory[] = [
  'MECHANICAL',
  'ELECTRICAL',
  'SOFTWARE',
  'PROCESS',
  'QUALITY',
  'OTHER',
];

const projectLabel = { select: { project_no: true, name: true } } as const;
const personLabel = { select: { display_name: true } } as const;
const issueFields = {
  id: true,
  issue_no: true,
  title: true,
  project_id: true,
  project: projectLabel,
} as const;
const reminderSelect = {
  ...issueFields,
  status: true,
  risk_level: true,
  due_on: true,
  owner_id: true,
  owner: personLabel,
  logs: {
    where: { action: { in: ['UPDATE', 'TRANSITION', 'REOPEN'] } },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    select: { id: true, action: true, from_status: true, to_status: true },
  },
} satisfies Prisma.IssueSelect;
type ReminderIssue = Prisma.IssueGetPayload<{ select: typeof reminderSelect }>;

const reminderPriority: Readonly<Record<IssueReminderKind, number>> = {
  VERIFY_FAILED: 0,
  OVERDUE: 1,
  WAITING_VERIFICATION: 2,
  DUE_SOON: 3,
  UNASSIGNED: 4,
  ASSIGNED: 5,
};
const riskPriority = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, NONE: 4 };

@Injectable()
export class FieldFollowupService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
  ) {}

  async reminders(
    user: UserSummary,
    now = new Date(),
  ): Promise<readonly IssueReminder[]> {
    const items = await this.currentReminders(user, now);
    if (items.length === 0) return [];
    const receipts = await this.database.issueReminderRead.findMany({
      where: {
        user_id: user.id,
        reminder_key: { in: items.map(({ id }) => id) },
      },
      select: { reminder_key: true, read_at: true },
    });
    const readAt = new Map(
      receipts.map((receipt) => [
        receipt.reminder_key,
        receipt.read_at.toISOString(),
      ]),
    );
    return items.map((item) => {
      const read_at = readAt.get(item.id);
      return read_at ? { ...item, read_at } : item;
    });
  }

  async markRead(
    user: UserSummary,
    inputId: string,
    now = new Date(),
  ): Promise<IssueReminderReadReceipt> {
    const id = requiredText(inputId, 'id', 160);
    const issueId = id.split(':', 1)[0];
    if (
      !issueId ||
      !(await this.currentReminders(user, now, issueId)).some(
        (item) => item.id === id,
      )
    ) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: '提醒不存在或已办结',
      });
    }
    await this.database.issueReminderRead.createMany({
      data: { user_id: user.id, reminder_key: id },
      skipDuplicates: true,
    });
    const receipt = await this.database.issueReminderRead.findUniqueOrThrow({
      where: { user_id_reminder_key: { user_id: user.id, reminder_key: id } },
      select: { read_at: true },
    });
    return { id, read_at: receipt.read_at.toISOString() };
  }

  async lessons(
    user: UserSummary,
    input: { keyword?: string; category?: string; page?: string },
  ) {
    const { page, skip, keyword } = archiveFilters(input);
    const category =
      input.category === undefined || input.category === ''
        ? undefined
        : enumValue(input.category, 'category', categories);
    const where: Prisma.IssueWhereInput = {
      deleted_at: null,
      project: this.projectScope.buildProjectFilter(user, 'READ'),
      status: 'CLOSED',
      verification_result: { not: null },
      NOT: { verification_result: '' },
      category,
      ...(keyword
        ? {
            OR: [
              { issue_no: { contains: keyword } },
              { title: { contains: keyword } },
              { description: { contains: keyword } },
              { equipment: { contains: keyword } },
              { station: { contains: keyword } },
              { alarm_code: { contains: keyword } },
              { root_cause: { contains: keyword } },
              { solution: { contains: keyword } },
              { verification_result: { contains: keyword } },
              { project: { name: { contains: keyword } } },
              { project: { project_no: { contains: keyword } } },
            ],
          }
        : {}),
    };
    const rows = this.database.issue.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: [{ closed_at: 'desc' }, { id: 'desc' }],
      select: {
        ...issueFields,
        description: true,
        category: true,
        equipment: true,
        station: true,
        alarm_code: true,
        closed_at: true,
        root_cause: true,
        solution: true,
        verification_result: true,
      },
    });
    const [items, total] = await this.database.$transaction(
      [rows, this.database.issue.count({ where })],
      { isolationLevel: 'RepeatableRead' },
    );
    const data: IssueLesson[] = items.map((row) => ({
      issue_id: row.id,
      issue_no: row.issue_no,
      title: row.title,
      description: row.description,
      category: row.category,
      ...(row.equipment ? { equipment: row.equipment } : {}),
      ...(row.station ? { station: row.station } : {}),
      ...(row.alarm_code ? { alarm_code: row.alarm_code } : {}),
      project_id: row.project_id,
      project_no: row.project.project_no,
      project_name: row.project.name,
      ...(row.closed_at ? { closed_at: row.closed_at.toISOString() } : {}),
      ...(row.root_cause ? { root_cause: row.root_cause } : {}),
      ...(row.solution ? { solution: row.solution } : {}),
      verification_result: row.verification_result!,
    }));
    return { data, page, page_size: pageSize, total };
  }

  async acceptance(
    user: UserSummary,
    input: { keyword?: string; page?: string },
  ) {
    const { page, skip, keyword } = archiveFilters(input);
    const where: Prisma.ProjectStageWhereInput = {
      deleted_at: null,
      project: this.projectScope.buildProjectFilter(user, 'READ'),
      status: 'DONE',
      acceptance_evidence: { not: null },
      NOT: { acceptance_evidence: '' },
      ...(keyword
        ? {
            OR: [
              { name: { contains: keyword } },
              { acceptance_evidence: { contains: keyword } },
              { project: { name: { contains: keyword } } },
              { project: { project_no: { contains: keyword } } },
            ],
          }
        : {}),
    };
    const rows = this.database.projectStage.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: [{ completed_at: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        name: true,
        project_id: true,
        project: projectLabel,
        completed_at: true,
        owner: personLabel,
        acceptance_evidence: true,
      },
    });
    const [items, total] = await this.database.$transaction(
      [rows, this.database.projectStage.count({ where })],
      { isolationLevel: 'RepeatableRead' },
    );
    const data: MilestoneAcceptance[] = items.map((row) => ({
      stage_id: row.id,
      stage_name: row.name,
      project_id: row.project_id,
      project_no: row.project.project_no,
      project_name: row.project.name,
      ...(row.completed_at
        ? { completed_at: row.completed_at.toISOString() }
        : {}),
      ...(row.owner ? { owner_name: row.owner.display_name } : {}),
      acceptance_evidence: row.acceptance_evidence!,
    }));
    return { data, page, page_size: pageSize, total };
  }

  private async currentReminders(
    user: UserSummary,
    now: Date,
    issueId?: string,
  ) {
    const managesIssues =
      user.role_code === 'AFTER_SALES_SUPERVISOR' ||
      user.role_code === 'PROJECT_MANAGER';
    if (user.role_code === 'EXECUTIVE_VIEWER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '当前角色无现场提醒权限',
      });
    }
    const businessDate = dateOnly(new Date(now.getTime() + 8 * hour));
    const dueThrough = new Date(new Date(businessDate).getTime() + 2 * day);
    const openIssues = {
      id: issueId,
      deleted_at: null,
      status: { not: 'CLOSED' },
    } as const satisfies Prisma.IssueWhereInput;
    const personallyAssigned = this.database.issue.findMany({
      where: {
        ...openIssues,
        owner_id: user.id,
        project: { deleted_at: null },
      },
      select: reminderSelect,
    });
    const rows = new Map<string, ReminderIssue>();
    const managedIds = new Set<string>();
    if (managesIssues) {
      const managed = this.database.issue.findMany({
        where: {
          ...openIssues,
          project: this.projectScope.buildProjectFilter(user, 'MANAGE', now),
          OR: [
            { owner_id: user.id },
            { due_on: { lte: dueThrough } },
            { status: { in: ['RESOLVING', 'VERIFYING'] } },
            { owner_id: null },
          ],
        },
        select: reminderSelect,
      });
      const [personalRows, managedRows] = await this.database.$transaction(
        [personallyAssigned, managed],
        { isolationLevel: 'RepeatableRead' },
      );
      for (const issue of personalRows) rows.set(issue.id, issue);
      for (const issue of managedRows) {
        rows.set(issue.id, issue);
        managedIds.add(issue.id);
      }
    } else {
      for (const issue of await personallyAssigned) rows.set(issue.id, issue);
    }
    return [...rows.values()]
      .flatMap((issue) =>
        createReminders(
          issue,
          user.id,
          managedIds.has(issue.id),
          businessDate,
          dateOnly(dueThrough),
        ),
      )
      .sort(
        (a, b) =>
          reminderPriority[a.kind] - reminderPriority[b.kind] ||
          riskPriority[a.risk_level] - riskPriority[b.risk_level] ||
          (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') ||
          a.id.localeCompare(b.id),
      );
  }
}

function archiveFilters(input: { keyword?: string; page?: string }) {
  const keyword = optionalText(input.keyword, 'keyword', 120);
  const pageValue = input.page ?? '1';
  if (typeof pageValue !== 'string' || !/^\d+$/.test(pageValue)) {
    invalid('page', '必须为正整数');
  }
  const page = Number(pageValue);
  if (!Number.isSafeInteger(page * pageSize) || page < 1) {
    invalid('page', '必须为正整数');
  }
  return { keyword, page, skip: (page - 1) * pageSize };
}

function createReminders(
  issue: ReminderIssue,
  userId: string,
  managesIssues: boolean,
  businessDate: string,
  dueThrough: string,
): IssueReminder[] {
  const dueOn = issue.due_on ? dateOnly(issue.due_on) : undefined;
  const common = {
    issue_id: issue.id,
    issue_no: issue.issue_no,
    title: issue.title,
    project_id: issue.project_id,
    project_no: issue.project.project_no,
    project_name: issue.project.name,
    risk_level: issue.risk_level,
    status: issue.status,
    ...(issue.owner ? { owner_name: issue.owner.display_name } : {}),
    ...(dueOn ? { due_on: dueOn } : {}),
  };
  const reminders: IssueReminder[] = [];
  const personal = issue.owner_id === userId;
  const add = (kind: IssueReminderKind, source: string, own = personal) => {
    reminders.push({
      ...common,
      kind,
      id: `${issue.id}:${kind}:${source}`,
      ...(own ? { personal: true } : {}),
    });
  };
  const assignment = issue.logs.find((event) => event.action === 'UPDATE');
  const transition = issue.logs.find((event) => event.action !== 'UPDATE');
  if (personal && assignment) add('ASSIGNED', assignment.id);
  if (dueOn && dueOn <= dueThrough)
    add(dueOn < businessDate ? 'OVERDUE' : 'DUE_SOON', dueOn);
  if (
    issue.status === 'RESOLVING' &&
    transition?.from_status === 'VERIFYING' &&
    transition.to_status === 'RESOLVING'
  ) {
    add('VERIFY_FAILED', transition.id);
  }
  if (managesIssues && issue.status === 'VERIFYING') {
    add('WAITING_VERIFICATION', transition?.id ?? 'initial', false);
  }
  if (managesIssues && !issue.owner_id) add('UNASSIGNED', 'initial');
  return reminders;
}
