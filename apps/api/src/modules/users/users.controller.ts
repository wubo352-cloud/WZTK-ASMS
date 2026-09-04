import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { CurrentUserResponse } from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';

@Controller('users')
export class UsersController {
  @Get('me')
  @UseGuards(AccessTokenGuard)
  getMe(@Req() request: RequestWithContext): CurrentUserResponse {
    if (!request.user) {
      throw new Error('Authenticated user missing after access token guard');
    }

    return {
      data: request.user,
      meta: {
        request_id: request.requestId ?? 'missing-request-id',
      },
    };
  }
}
