import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  CreatePersonnelRequest,
  PersonnelListResponse,
  PersonnelOptionsResponse,
  PersonnelResponse,
  UpdatePersonnelRequest,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import { PersonnelService } from './personnel.service';

@Controller('personnel')
@UseGuards(AccessTokenGuard, PermissionGuard)
@RequirePermission(PermissionCodes.SYSTEM_ADMIN)
export class PersonnelController {
  constructor(private readonly personnel: PersonnelService) {}

  @Get()
  async list(
    @Req() request: RequestWithContext,
  ): Promise<PersonnelListResponse> {
    return {
      data: await this.personnel.list(),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get('options')
  options(@Req() request: RequestWithContext): PersonnelOptionsResponse {
    return {
      data: this.personnel.options(),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post()
  async create(
    @Body() body: CreatePersonnelRequest,
    @Req() request: RequestWithContext,
  ): Promise<PersonnelResponse> {
    const requestId = request.requestId ?? 'missing-request-id';
    return {
      data: await this.personnel.create(request.user!, requestId, body),
      meta: { request_id: requestId },
    };
  }

  @Patch(':personnelId')
  async update(
    @Param('personnelId') personnelId: string,
    @Body() body: UpdatePersonnelRequest,
    @Req() request: RequestWithContext,
  ): Promise<PersonnelResponse> {
    const requestId = request.requestId ?? 'missing-request-id';
    return {
      data: await this.personnel.update(
        request.user!,
        requestId,
        personnelId,
        body,
      ),
      meta: { request_id: requestId },
    };
  }
}
