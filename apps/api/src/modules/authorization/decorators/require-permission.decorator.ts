import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '@wztk/contracts';

import { REQUIRED_PERMISSION_KEY } from '../authorization.constants';

export const RequirePermission = (permission: PermissionCode) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, permission);
