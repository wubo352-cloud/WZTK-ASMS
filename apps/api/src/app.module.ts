import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import Joi from 'joi';

import { ApiErrorFilter } from './common/errors/api-error.filter';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { HealthModule } from './health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { AuthorizationModule } from './modules/authorization/authorization.module';
import { DailyReportsModule } from './modules/daily-reports/daily-reports.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { FieldFollowupModule } from './modules/field-followup/field-followup.module';
import { IssueAttachmentsModule } from './modules/issue-attachments/issue-attachments.module';
import { IssuesModule } from './modules/issues/issues.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
      validationSchema: Joi.object({
        PORT: Joi.number().port().default(3000),
        CORS_ORIGIN: Joi.string().uri().required(),
        DATABASE_URL: Joi.string().uri().required(),
        JWT_ACCESS_SECRET: Joi.string().min(32).required(),
        REFRESH_TOKEN_SECRET: Joi.string().min(32).required(),
        ACCESS_TOKEN_TTL_SECONDS: Joi.number().integer().min(60).default(900),
        REFRESH_TOKEN_TTL_SECONDS: Joi.number()
          .integer()
          .min(3600)
          .default(604800),
        COOKIE_SECURE: Joi.boolean().default(false),
      }),
      validationOptions: {
        abortEarly: false,
      },
    }),
    HealthModule,
    AuthModule,
    AuthorizationModule,
    UsersModule,
    ProjectsModule,
    DailyReportsModule,
    IssuesModule,
    IssueAttachmentsModule,
    DashboardModule,
    FieldFollowupModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiErrorFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
