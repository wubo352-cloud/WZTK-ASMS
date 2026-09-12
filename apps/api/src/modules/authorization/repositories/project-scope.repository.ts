import type { ProjectScopeRecord } from '../project-data-scope.types';

export interface ProjectScopeRepository {
  findProjectScope(
    projectId: string,
    userId: string,
  ): Promise<ProjectScopeRecord | null>;
}
