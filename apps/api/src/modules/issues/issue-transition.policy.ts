import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { IssueStatus, RoleCode } from '@wztk/contracts';

const NEXT_STATUS: Readonly<Record<IssueStatus, readonly IssueStatus[]>> = {
  OPEN: ['ANALYZING'],
  ANALYZING: ['RESOLVING'],
  RESOLVING: ['VERIFYING'],
  VERIFYING: ['CLOSED'],
  CLOSED: ['OPEN'],
};

@Injectable()
export class IssueTransitionPolicy {
  assertAllowed(
    role: RoleCode,
    fromStatus: IssueStatus,
    toStatus: IssueStatus,
  ): void {
    if (role === 'EXECUTIVE_VIEWER') {
      this.deny();
    }
    if (!NEXT_STATUS[fromStatus].includes(toStatus)) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: `不允许从 ${fromStatus} 流转到 ${toStatus}`,
      });
    }
    if (
      toStatus === 'CLOSED' &&
      !['AFTER_SALES_SUPERVISOR', 'PROJECT_MANAGER'].includes(role)
    ) {
      this.deny();
    }
    if (fromStatus === 'CLOSED' && role !== 'AFTER_SALES_SUPERVISOR') {
      this.deny();
    }
  }

  private deny(): never {
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: '无权执行该问题流转',
    });
  }
}
