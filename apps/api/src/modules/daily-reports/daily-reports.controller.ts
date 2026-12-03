import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  CreateDailyReportRequest,
  DailyReportListResponse,
  DailyReportResponse,
  EngineerReportingResponse,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import { DailyReportsService } from './daily-reports.service';
import { EngineerReportingService } from './engineer-reporting.service';

@Controller('projects/:projectId/daily-reports')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class DailyReportsController {
  constructor(private readonly reports: DailyReportsService) {}

  @Get()
  @RequirePermission(PermissionCodes.DAILY_REPORT_READ)
  async list(
    @Param('projectId') projectId: string,
    @Req() request: RequestWithContext,
  ): Promise<DailyReportListResponse> {
    return {
      data: await this.reports.list(request.user!, projectId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post()
  @RequirePermission(PermissionCodes.DAILY_REPORT_CREATE)
  async create(
    @Param('projectId') projectId: string,
    @Body() body: CreateDailyReportRequest,
    @Req() request: RequestWithContext,
  ): Promise<DailyReportResponse> {
    return {
      data: await this.reports.create(request.user!, projectId, body),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Put(':reportId/issues/:issueId')
  @RequirePermission(PermissionCodes.DAILY_REPORT_CREATE)
  async linkIssue(
    @Param('projectId') projectId: string,
    @Param('reportId') reportId: string,
    @Param('issueId') issueId: string,
    @Req() request: RequestWithContext,
  ): Promise<DailyReportResponse> {
    return {
      data: await this.reports.linkIssue(
        request.user!,
        projectId,
        reportId,
        issueId,
      ),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}

@Controller('daily-reports')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class EngineerReportingController {
  constructor(private readonly reporting: EngineerReportingService) {}

  @Get('engineer-export')
  @RequirePermission(PermissionCodes.DAILY_REPORT_EXPORT)
  async read(
    @Req() request: RequestWithContext,
    @Query() filters: Readonly<Record<string, unknown>>,
  ): Promise<EngineerReportingResponse> {
    return {
      data: await this.reporting.read(request.user!, filters),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}
