import type { Prisma } from '@prisma/client';

export interface ProjectMembershipScopeRecord {
  readonly joined_at: Date;
  readonly left_at: Date | null;
  readonly deleted_at: Date | null;
}

export interface ProjectScopeRecord {
  readonly id: string;
  readonly manager_id: string;
  readonly deleted_at: Date | null;
  readonly membership: ProjectMembershipScopeRecord | null;
}

export type ProjectScopeFilter = Prisma.ProjectWhereInput;
