import {
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  AcceptanceArchiveResponse,
  IssueLessonsResponse,
  IssueReminderReadResponse,
  IssueRemindersResponse,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import { FieldFollowupService } from './field-followup.service';

@Controller('field-followup')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class FieldFollowupController {
  constructor(private readonly followup: FieldFollowupService) {}

  @Get('reminders')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async reminders(
    @Req() request: RequestWithContext,
  ): Promise<IssueRemindersResponse> {
    return {
      data: await this.followup.reminders(request.user!),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Patch('reminders/:id/read')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async markRead(
    @Req() request: RequestWithContext,
    @Param('id') id: string,
  ): Promise<IssueReminderReadResponse> {
    return {
      data: await this.followup.markRead(request.user!, id),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get('lessons')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async lessons(
    @Req() request: RequestWithContext,
    @Query('keyword') keyword?: string,
    @Query('category') category?: string,
    @Query('page') page?: string,
  ): Promise<IssueLessonsResponse> {
    const { data, ...pageMeta } = await this.followup.lessons(request.user!, {
      keyword,
      category,
      page,
    });
    return {
      data,
      meta: {
        request_id: request.requestId ?? 'missing-request-id',
        ...pageMeta,
      },
    };
  }

  @Get('acceptance')
  @RequirePermission(PermissionCodes.PROJECT_READ)
  async acceptance(
    @Req() request: RequestWithContext,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
  ): Promise<AcceptanceArchiveResponse> {
    const { data, ...pageMeta } = await this.followup.acceptance(
      request.user!,
      { keyword, page },
    );
    return {
      data,
      meta: {
        request_id: request.requestId ?? 'missing-request-id',
        ...pageMeta,
      },
    };
  }
}
