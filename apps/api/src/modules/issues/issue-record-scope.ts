import type { Prisma } from '@prisma/client';
import type { IssueStatus, UserSummary } from '@wztk/contracts';

import type { ProjectScopeFilter } from '../authorization/project-data-scope.types';

const activeStatuses: readonly IssueStatus[] = [
  'OPEN',
  'ANALYZING',
  'RESOLVING',
  'VERIFYING',
];

export const personalWorkStatuses = activeStatuses.filter(
  (status) => status !== 'VERIFYING',
);

export function issueRecordFilter(
  user: Pick<UserSummary, 'id'>,
  project: ProjectScopeFilter,
  projectId: string,
  issueId: string,
  personalStatuses: readonly IssueStatus[] = activeStatuses,
): Prisma.IssueWhereInput {
  return {
    id: issueId,
    project_id: projectId,
    deleted_at: null,
    OR: [
      { project },
      {
        owner_id: user.id,
        project: { deleted_at: null },
        status: { in: [...personalStatuses] },
      },
    ],
  };
}
