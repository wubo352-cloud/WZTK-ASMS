import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ApiErrorBody, ApiErrorField } from '@wztk/contracts';

import type { RequestWithContext } from '../types/request-with-context';

interface ErrorPayload {
  readonly code: string;
  readonly message: string;
  readonly fields?: readonly ApiErrorField[];
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();
    const status = this.getStatus(exception);
    const payload = this.getPayload(exception, status);
    const requestId = request.requestId ?? 'missing-request-id';

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error({
        request_id: requestId,
        method: request.method,
        path: request.originalUrl,
        code: payload.code,
      });
    }

    const body: ApiErrorBody = {
      error: {
        code: payload.code,
        message: payload.message,
        ...(payload.fields ? { fields: payload.fields } : {}),
      },
      meta: {
        request_id: requestId,
      },
    };

    response.status(status).json(body);
  }

  private getStatus(exception: unknown): number {
    return exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
  }

  private getPayload(exception: unknown, status: number): ErrorPayload {
    if (exception instanceof HttpException) {
      const response = exception.getResponse();

      if (typeof response === 'object' && response !== null) {
        const record = response as Record<string, unknown>;
        return {
          code:
            typeof record.code === 'string'
              ? record.code
              : this.defaultCode(status),
          message:
            typeof record.message === 'string'
              ? record.message
              : this.defaultMessage(status),
          fields: Array.isArray(record.fields)
            ? (record.fields as ApiErrorField[])
            : undefined,
        };
      }

      if (typeof response === 'string') {
        return {
          code: this.defaultCode(status),
          message: response,
        };
      }
    }

    return {
      code: this.defaultCode(status),
      message: this.defaultMessage(status),
    };
  }

  private defaultCode(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'VALIDATION_ERROR';
      case HttpStatus.UNAUTHORIZED:
        return 'UNAUTHORIZED';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'VERSION_CONFLICT';
      case HttpStatus.LOCKED:
        return 'ACCOUNT_LOCKED';
      default:
        return 'INTERNAL_SERVER_ERROR';
    }
  }

  private defaultMessage(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return '请求参数不正确';
      case HttpStatus.UNAUTHORIZED:
        return '未认证或凭证无效';
      case HttpStatus.FORBIDDEN:
        return '无权执行该操作';
      case HttpStatus.NOT_FOUND:
        return '资源不存在';
      case HttpStatus.CONFLICT:
        return '数据版本冲突或状态不允许';
      case HttpStatus.LOCKED:
        return '账号不可用';
      default:
        return '服务器内部错误';
    }
  }
}
