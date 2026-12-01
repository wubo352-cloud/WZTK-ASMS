import 'reflect-metadata';

import { extname, join } from 'node:path';

import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: config.getOrThrow<string>('CORS_ORIGIN'),
    credentials: true,
  });

  const webRoot = process.env.WZTK_LOCAL_TRIAL_WEB_ROOT;
  if (webRoot) {
    mountTrialWeb(app, webRoot);
  }

  app.enableShutdownHooks();
  await app.listen(config.getOrThrow<number>('PORT'), '127.0.0.1');

  if (webRoot && process.send) {
    process.send({
      type: 'wztk-local-trial-ready',
      origin: await app.getUrl(),
    });
  }
}

function mountTrialWeb(app: NestExpressApplication, webRoot: string): void {
  const index = join(webRoot, 'index.html');
  app.useStaticAssets(join(webRoot, 'assets'), {
    prefix: '/assets',
    index: false,
    immutable: true,
    maxAge: '1y',
  });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (
      (request.method !== 'GET' && request.method !== 'HEAD') ||
      /^\/(?:api|assets)(?:\/|$)/i.test(request.path) ||
      extname(request.path) ||
      !request.accepts('html')
    ) {
      next();
      return;
    }

    response.setHeader('Cache-Control', 'no-store');
    response.sendFile(index);
  });
}

void bootstrap();
