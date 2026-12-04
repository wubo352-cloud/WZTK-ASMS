import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  AddProjectStageRequest,
  CreateNamedProjectMemberRequest,
  CreateProjectCustomerRequest,
  CreateProjectRequest,
  ProjectCreateOptionsResponse,
  ProjectCustomerResponse,
  ProjectDetailResponse,
  ProjectListResponse,
  ProjectMemberOptionsResponse,
  ProjectMemberResponse,
  ProjectStageListResponse,
  ProjectStageResponse,
  UpdateProjectStageRequest,
  UpdateProjectStatusRequest,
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

  @Get('create-options')
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async createOptions(
    @Req() request: RequestWithContext,
  ): Promise<ProjectCreateOptionsResponse> {
    return {
      data: await this.projects.createOptions(request.user!),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post('customer-options')
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async createCustomer(
    @Body() body: CreateProjectCustomerRequest,
    @Req() request: RequestWithContext,
  ): Promise<ProjectCustomerResponse> {
    return {
      data: await this.projects.createCustomer(request.user!, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post()
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async create(
    @Body() body: CreateProjectRequest,
    @Req() request: RequestWithContext,
  ): Promise<ProjectDetailResponse> {
    return {
      data: await this.projects.create(request.user!, body),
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

  @Patch(':projectId')
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async updateStatus(
    @Param('projectId') projectId: string,
    @Body() body: UpdateProjectStatusRequest,
    @Req() request: RequestWithContext,
  ): Promise<ProjectDetailResponse> {
    return {
      data: await this.projects.updateStatus(request.user!, projectId, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get(':projectId/member-options')
  @RequirePermission(PermissionCodes.PROJECT_MEMBER_MANAGE)
  async memberOptions(
    @Param('projectId') projectId: string,
    @Req() request: RequestWithContext,
  ): Promise<ProjectMemberOptionsResponse> {
    return {
      data: await this.projects.memberOptions(request.user!, projectId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post(':projectId/members/by-name')
  @RequirePermission(PermissionCodes.PROJECT_MEMBER_MANAGE)
  async addNamedMember(
    @Param('projectId') projectId: string,
    @Body() body: CreateNamedProjectMemberRequest,
    @Req() request: RequestWithContext,
  ): Promise<ProjectMemberResponse> {
    return {
      data: await this.projects.addNamedMember(request.user!, projectId, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Put(':projectId/members/:userId')
  @RequirePermission(PermissionCodes.PROJECT_MEMBER_MANAGE)
  async addEngineer(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Req() request: RequestWithContext,
  ): Promise<ProjectMemberResponse> {
    return {
      data: await this.projects.addEngineer(request.user!, projectId, userId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Delete(':projectId/members/:userId')
  @HttpCode(204)
  @RequirePermission(PermissionCodes.PROJECT_MEMBER_MANAGE)
  async revokeEngineer(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.projects.revokeEngineer(request.user!, projectId, userId);
  }

  @Post(':projectId/stages')
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async addStage(
    @Param('projectId') projectId: string,
    @Body() body: AddProjectStageRequest,
    @Req() request: RequestWithContext,
  ): Promise<ProjectStageResponse> {
    return {
      data: await this.projects.addStage(request.user!, projectId, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Patch(':projectId/stages/:stageId')
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async updateStage(
    @Param('projectId') projectId: string,
    @Param('stageId') stageId: string,
    @Body() body: UpdateProjectStageRequest,
    @Req() request: RequestWithContext,
  ): Promise<ProjectStageResponse> {
    return {
      data: await this.projects.updateStage(
        request.user!,
        projectId,
        stageId,
        body,
      ),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post(':projectId/stages/templates/commissioning')
  @RequirePermission(PermissionCodes.PROJECT_MANAGE)
  async addCommissioningStages(
    @Param('projectId') projectId: string,
    @Req() request: RequestWithContext,
  ): Promise<ProjectStageListResponse> {
    return {
      data: await this.projects.addCommissioningStages(
        request.user!,
        projectId,
      ),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}
