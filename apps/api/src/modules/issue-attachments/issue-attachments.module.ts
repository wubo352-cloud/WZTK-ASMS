import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { IssueAttachmentsController } from './issue-attachments.controller';
import { IssueAttachmentsService } from './issue-attachments.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [IssueAttachmentsController],
  providers: [IssueAttachmentsService],
})
export class IssueAttachmentsModule {}
