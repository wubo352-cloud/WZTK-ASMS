import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { PersonnelController } from './personnel.controller';
import { PersonnelService } from './personnel.service';
import { UsersController } from './users.controller';

@Module({
  imports: [AuthModule, AuthorizationModule, DatabaseModule],
  controllers: [UsersController, PersonnelController],
  providers: [PersonnelService],
})
export class UsersModule {}
