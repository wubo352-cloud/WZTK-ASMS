import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { IssueTransitionPolicy } from './issue-transition.policy';
import { IssuesController } from './issues.controller';
import { IssuesService } from './issues.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [IssuesController],
  providers: [IssuesService, IssueTransitionPolicy],
})
export class IssuesModule {}
