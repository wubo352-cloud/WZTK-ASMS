import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AUTH_USER_REPOSITORY } from './auth.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AccessTokenService } from './crypto/access-token.service';
import { PasswordHasher } from './crypto/password-hasher.service';
import { RefreshTokenService } from './crypto/refresh-token.service';
import { AccessTokenGuard } from './guards/access-token.guard';
import { PrismaAuthUserRepository } from './repositories/prisma-auth-user.repository';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    AccessTokenService,
    PasswordHasher,
    RefreshTokenService,
    AccessTokenGuard,
    {
      provide: AUTH_USER_REPOSITORY,
      useClass: PrismaAuthUserRepository,
    },
  ],
  exports: [
    AuthService,
    AccessTokenGuard,
    AUTH_USER_REPOSITORY,
    PasswordHasher,
  ],
})
export class AuthModule {}
