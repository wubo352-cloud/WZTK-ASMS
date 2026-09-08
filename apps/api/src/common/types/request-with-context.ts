import type { Request } from 'express';
import type { UserSummary } from '@wztk/contracts';

export interface RequestWithContext extends Request {
  requestId?: string;
  user?: UserSummary;
}
