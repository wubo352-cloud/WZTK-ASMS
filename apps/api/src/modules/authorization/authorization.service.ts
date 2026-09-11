import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PermissionCode, RoleCode } from '@wztk/contracts';

import { ROLE_PERMISSION_CODES } from './authorization.constants';

@Injectable()
export class AuthorizationService {
  permissionsForRole(role: RoleCode): readonly PermissionCode[] {
    return ROLE_PERMISSION_CODES[role];
  }

  hasPermission(role: RoleCode, permission: PermissionCode): boolean {
    return this.permissionsForRole(role).includes(permission);
  }

  assertPermission(role: RoleCode, permission: PermissionCode): void {
    if (!this.hasPermission(role, permission)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '无权执行该操作',
      });
    }
  }
}
