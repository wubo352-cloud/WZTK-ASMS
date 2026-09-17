import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import type {
  ProjectDetailResponse,
  ProjectListResponse,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import { ProjectsService } from './projects.service';

@Controller('projects')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @RequirePermission(PermissionCodes.PROJECT_READ)
  async list(@Req() request: RequestWithContext): Promise<ProjectListResponse> {
    return {
      data: await this.projects.list(request.user!),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get(':projectId')
  @RequirePermission(PermissionCodes.PROJECT_READ)
  async detail(
    @Param('projectId') projectId: string,
    @Req() request: RequestWithContext,
  ): Promise<ProjectDetailResponse> {
    return {
      data: await this.projects.detail(request.user!, projectId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}
