import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@wztk/contracts';

@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'wztk-asms-api',
      phase: 'P0',
    };
  }
}
