import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { DashboardResponse } from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermission(PermissionCodes.DASHBOARD_READ)
  async summary(
    @Req() request: RequestWithContext,
  ): Promise<DashboardResponse> {
    return {
      data: await this.dashboard.summary(request.user!),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }
}
