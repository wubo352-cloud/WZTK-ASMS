import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PermissionCode, RoleCode, UserSummary } from '@wztk/contracts';

import { ROLE_PERMISSION_CODES } from './authorization.constants';

type PermissionSubject =
  RoleCode | Pick<UserSummary, 'role_code' | 'permission_codes'>;

@Injectable()
export class AuthorizationService {
  permissionsForRole(role: RoleCode): readonly PermissionCode[] {
    return ROLE_PERMISSION_CODES[role];
  }

  hasPermission(
    subject: PermissionSubject,
    permission: PermissionCode,
  ): boolean {
    const role = typeof subject === 'string' ? subject : subject.role_code;
    return (
      this.permissionsForRole(role).includes(permission) &&
      (typeof subject === 'string' ||
        subject.permission_codes === undefined ||
        subject.permission_codes.includes(permission))
    );
  }

  assertPermission(
    subject: PermissionSubject,
    permission: PermissionCode,
  ): void {
    if (!this.hasPermission(subject, permission)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '无权执行该操作',
      });
    }
  }
}
