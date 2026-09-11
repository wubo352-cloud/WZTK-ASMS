import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionCode } from '@wztk/contracts';

import type { RequestWithContext } from '../../../common/types/request-with-context';
import { REQUIRED_PERMISSION_KEY } from '../authorization.constants';
import { AuthorizationService } from '../authorization.service';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: AuthorizationService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const permission = this.reflector.getAllAndOverride<PermissionCode>(
      REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!permission) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();

    if (!request.user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: '未认证或凭证无效',
      });
    }

    this.authorization.assertPermission(request.user.role_code, permission);
    return true;
  }
}
