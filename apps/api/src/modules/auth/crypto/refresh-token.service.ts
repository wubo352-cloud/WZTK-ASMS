import { createHmac, randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { IssuedRefreshToken } from '../auth.types';

@Injectable()
export class RefreshTokenService {
  constructor(private readonly config: ConfigService) {}

  issue(now = new Date()): IssuedRefreshToken {
    const maxAgeSeconds = this.config.getOrThrow<number>(
      'REFRESH_TOKEN_TTL_SECONDS',
    );
    const rawToken = randomBytes(32).toString('base64url');

    return {
      rawToken,
      hash: this.hash(rawToken),
      maxAgeSeconds,
      expiresAt: new Date(now.getTime() + maxAgeSeconds * 1000),
    };
  }

  hash(rawToken: string): string {
    return createHmac(
      'sha256',
      this.config.getOrThrow<string>('REFRESH_TOKEN_SECRET'),
    )
      .update(rawToken)
      .digest('hex');
  }
}
