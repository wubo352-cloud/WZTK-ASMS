import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jwt, { type JwtPayload } from 'jsonwebtoken';

interface AccessTokenClaims extends JwtPayload {
  readonly sub: string;
  readonly typ: 'access';
}

export interface AccessTokenResult {
  readonly access_token: string;
  readonly expires_in: number;
}

@Injectable()
export class AccessTokenService {
  constructor(private readonly config: ConfigService) {}

  sign(userId: string): AccessTokenResult {
    const expiresIn = this.config.getOrThrow<number>(
      'ACCESS_TOKEN_TTL_SECONDS',
    );
    const accessToken = jwt.sign(
      {
        sub: userId,
        typ: 'access',
      },
      this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      {
        expiresIn,
      },
    );

    return {
      access_token: accessToken,
      expires_in: expiresIn,
    };
  }

  verify(rawToken: string): AccessTokenClaims {
    try {
      const payload = jwt.verify(
        rawToken,
        this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      );

      if (
        typeof payload !== 'object' ||
        payload === null ||
        typeof payload.sub !== 'string' ||
        payload.typ !== 'access'
      ) {
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: '未认证或凭证无效',
        });
      }

      return payload as AccessTokenClaims;
    } catch {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: '未认证或凭证无效',
      });
    }
  }
}
