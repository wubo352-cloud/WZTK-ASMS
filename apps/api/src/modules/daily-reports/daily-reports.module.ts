import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import {
  DailyReportsController,
  EngineerReportingController,
} from './daily-reports.controller';
import { DailyReportsService } from './daily-reports.service';
import { EngineerReportingService } from './engineer-reporting.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [DailyReportsController, EngineerReportingController],
  providers: [DailyReportsService, EngineerReportingService],
})
export class DailyReportsModule {}
