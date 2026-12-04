import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  CreateIssueRequest,
  IssueAssignmentOptionsResponse,
  IssueAssignmentRequest,
  IssueDetailResponse,
  IssueHistoryResponse,
  IssueListResponse,
  IssueRegisterResponse,
  IssueWeeklyReportResponse,
  IssueResponse,
  IssueTransitionRequest,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import { IssuesService } from './issues.service';

@Controller('issues')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class IssueRegisterController {
  constructor(private readonly issues: IssuesService) {}

  @Get('register')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async list(
    @Req() request: RequestWithContext,
  ): Promise<IssueRegisterResponse> {
    return {
      data: await this.issues.register(request.user!),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get('weekly')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async weekly(
    @Query('start') start: string,
    @Query('end') end: string,
    @Req() request: RequestWithContext,
  ): Promise<IssueWeeklyReportResponse> {
    return {
      data: await this.issues.weekly(request.user!, start, end),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}

@Controller('projects/:projectId/issues')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get()
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async list(
    @Param('projectId') projectId: string,
    @Req() request: RequestWithContext,
  ): Promise<IssueListResponse> {
    return {
      data: await this.issues.list(request.user!, projectId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post()
  @RequirePermission(PermissionCodes.ISSUE_CREATE)
  async create(
    @Param('projectId') projectId: string,
    @Body() body: CreateIssueRequest,
    @Req() request: RequestWithContext,
  ): Promise<IssueResponse> {
    return {
      data: await this.issues.create(request.user!, projectId, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get(':issueId')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async detail(
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @Req() request: RequestWithContext,
  ): Promise<IssueDetailResponse> {
    return {
      data: await this.issues.detail(request.user!, projectId, issueId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get(':issueId/history')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async history(
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @Req() request: RequestWithContext,
  ): Promise<IssueHistoryResponse> {
    return {
      data: await this.issues.history(request.user!, projectId, issueId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get(':issueId/assignment-options')
  @RequirePermission(PermissionCodes.ISSUE_TRANSITION)
  async assignmentOptions(
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @Req() request: RequestWithContext,
  ): Promise<IssueAssignmentOptionsResponse> {
    return {
      data: await this.issues.assignmentOptions(
        request.user!,
        projectId,
        issueId,
      ),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Patch(':issueId/assignment')
  @RequirePermission(PermissionCodes.ISSUE_TRANSITION)
  async assign(
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @Body() body: IssueAssignmentRequest,
    @Req() request: RequestWithContext,
  ): Promise<IssueResponse> {
    return {
      data: await this.issues.assign(request.user!, projectId, issueId, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Patch(':issueId/transition')
  @RequirePermission(PermissionCodes.ISSUE_TRANSITION)
  async transition(
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @Body() body: IssueTransitionRequest,
    @Req() request: RequestWithContext,
  ): Promise<IssueResponse> {
    return {
      data: await this.issues.transition(
        request.user!,
        projectId,
        issueId,
        body,
      ),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}
