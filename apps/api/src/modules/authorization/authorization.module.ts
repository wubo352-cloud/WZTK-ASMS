import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { PROJECT_SCOPE_REPOSITORY } from './authorization.constants';
import { AuthorizationService } from './authorization.service';
import { PermissionGuard } from './guards/permission.guard';
import { ProjectDataScopeService } from './project-data-scope.service';
import { PrismaProjectScopeRepository } from './repositories/prisma-project-scope.repository';

@Module({
  imports: [DatabaseModule],
  providers: [
    AuthorizationService,
    PermissionGuard,
    ProjectDataScopeService,
    {
      provide: PROJECT_SCOPE_REPOSITORY,
      useClass: PrismaProjectScopeRepository,
    },
  ],
  exports: [AuthorizationService, PermissionGuard, ProjectDataScopeService],
})
export class AuthorizationModule {}
