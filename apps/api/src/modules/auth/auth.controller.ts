import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import type {
  LoginRequest,
  LoginResponse,
  RefreshResponse,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import {
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_PATH,
} from './auth.constants';
import { AuthService } from './auth.service';
import { parseCookieHeader, serializeRefreshCookie } from './cookie-utils';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginRequest,
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const result = await this.authService.login(body, {
      requestId: request.requestId ?? 'missing-request-id',
      userAgent: request.header('user-agent'),
      ip: request.ip,
    });

    this.setRefreshCookie(
      response,
      result.refreshToken,
      result.refreshTokenMaxAgeSeconds,
    );

    return {
      data: result.data,
      meta: {
        request_id: request.requestId ?? 'missing-request-id',
      },
    };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RefreshResponse> {
    const result = await this.authService.refresh(
      this.readRefreshCookie(request),
      {
        requestId: request.requestId ?? 'missing-request-id',
        userAgent: request.header('user-agent'),
        ip: request.ip,
      },
    );

    this.setRefreshCookie(
      response,
      result.refreshToken,
      result.refreshTokenMaxAgeSeconds,
    );

    return {
      data: result.data,
      meta: {
        request_id: request.requestId ?? 'missing-request-id',
      },
    };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logout(this.readRefreshCookie(request));
    this.clearRefreshCookie(response);
  }

  private readRefreshCookie(request: Request): string | undefined {
    const cookieHeader = request.header('cookie');

    if (!cookieHeader) {
      return undefined;
    }

    return parseCookieHeader(cookieHeader)[REFRESH_TOKEN_COOKIE_NAME];
  }

  private setRefreshCookie(
    response: Response,
    rawRefreshToken: string,
    maxAgeSeconds: number,
  ): void {
    response.append(
      'Set-Cookie',
      serializeRefreshCookie(REFRESH_TOKEN_COOKIE_NAME, rawRefreshToken, {
        httpOnly: true,
        secure: this.config.getOrThrow<boolean>('COOKIE_SECURE'),
        sameSite: this.config.getOrThrow<boolean>('COOKIE_SECURE')
          ? 'Strict'
          : 'Lax',
        path: REFRESH_TOKEN_COOKIE_PATH,
        maxAge: maxAgeSeconds,
      }),
    );
  }

  private clearRefreshCookie(response: Response): void {
    response.append(
      'Set-Cookie',
      serializeRefreshCookie(REFRESH_TOKEN_COOKIE_NAME, '', {
        httpOnly: true,
        secure: this.config.getOrThrow<boolean>('COOKIE_SECURE'),
        sameSite: this.config.getOrThrow<boolean>('COOKIE_SECURE')
          ? 'Strict'
          : 'Lax',
        path: REFRESH_TOKEN_COOKIE_PATH,
        maxAge: 0,
        expires: new Date(0),
      }),
    );
  }
}
