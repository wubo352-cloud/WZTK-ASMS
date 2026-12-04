import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { FieldFollowupController } from './field-followup.controller';
import { FieldFollowupService } from './field-followup.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [FieldFollowupController],
  providers: [FieldFollowupService],
})
export class FieldFollowupModule {}
