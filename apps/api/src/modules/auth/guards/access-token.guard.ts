import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import type { RequestWithContext } from '../../../common/types/request-with-context';
import { AuthService } from '../auth.service';

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    request.user = await this.authService.getCurrentUserFromAccessToken(
      this.extractBearerToken(request),
    );

    return true;
  }

  private extractBearerToken(request: RequestWithContext): string | undefined {
    const authorization = request.header('authorization');

    if (!authorization) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: '未认证或凭证无效',
      });
    }

    const [scheme, token, extra] = authorization.split(' ');

    if (scheme !== 'Bearer' || !token || extra) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: '未认证或凭证无效',
      });
    }

    return token;
  }
}
