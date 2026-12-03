import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClsService } from 'nestjs-cls';
import { AllExceptionsFilter } from './core/http/filters/all-exceptions.filter.js';
import {
  createValidationExceptionFactory,
  RedisIoAdapter,
} from './core/index.js';
import { ResponseInterceptor } from './core/http/interceptors/response.interceptor.js';
import { LoggingInterceptor } from './core/http/interceptors/logging.interceptor.js';
import { TimeoutInterceptor } from './core/http/interceptors/timeout.interceptor.js';
import { AppLogger } from './core/http/logging/app.logger.js';

import helmet from 'helmet';
import compression from 'compression';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true, // Buffer logs until custom logger is attached
    rawBody: true, // A webhook signature is checked against the exact bytes that arrived
  });
  app.useLogger(new AppLogger());

  // Trust reverse proxy (Nginx, AWS ALB, Cloudflare) so Express correctly resolves
  // client IP (req.ip) and protocol (req.protocol) from X-Forwarded-* headers
  app.set('trust proxy', 1);

  // Compression (fallback when not served behind Nginx or during direct local calls)
  app.use(
    compression({
      threshold: 1024, // Only compress responses >= 1 KB
      level: 6, // Balanced CPU vs compression ratio
      filter: (req, res) => {
        // Server-Sent Events (SSE) streams should not be buffered by compression
        if (req.headers.accept === 'text/event-stream') {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );

  // Security Headers
  app.use(helmet());

  // CORS — restrict origins in production via CORS_ORIGINS env var
  // Example: CORS_ORIGINS=https://ecom.com,https://admin.ecom.com
  const rawOrigins = process.env.CORS_ORIGINS;
  app.enableCors({
    origin: rawOrigins ? rawOrigins.split(',').map((o) => o.trim()) : '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Guest-Id',
    ],
    // A browser on another origin can only read these response headers if they are listed: a
    // repeated request is told apart from a new one by Idempotency-Replayed
    exposedHeaders: ['Idempotency-Replayed', 'x-playground-session'],
    credentials: false, // tokens are in body, not cookies
  });

  // WebSocket Adapter (Socket.IO + Redis Pub/Sub cho multi-instance)
  const configService = app.get(ConfigService);
  const redisIoAdapter = new RedisIoAdapter(app, configService);
  await redisIoAdapter.connectToRedis();
  app.useWebSocketAdapter(redisIoAdapter);

  // Graceful Shutdown
  app.enableShutdownHooks();
  const server = app.getHttpServer();
  server.on('close', () => {
    void redisIoAdapter.close();
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
  });

  // Global Prefix
  app.setGlobalPrefix('api/v1');

  // Validation & Filters & Interceptors
  const clsService = app.get(ClsService);
  const reflector = app.get(Reflector);

  // Body size limit — reject oversized payloads before they hit any handler
  // Prevents naive DoS via huge JSON body. 1 MB is generous for an API.
  // (useBodyParser, not app.use(json()): it keeps the raw body the webhook signature needs)
  app.useBodyParser('json', { limit: '1mb' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip unknown fields silently
      forbidNonWhitelisted: true, // AND reject request if unknown fields present
      transform: true,
      exceptionFactory: createValidationExceptionFactory(),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter(clsService));
  app.useGlobalInterceptors(
    new TimeoutInterceptor(reflector),
    new LoggingInterceptor(clsService),
    new ResponseInterceptor(),
  );

  // Swagger Documentation
  const config = new DocumentBuilder()
    .setTitle('E-Commerce API')
    .setDescription(
      'Tài liệu API cho hệ thống E-commerce (Catalog, Inventory, Order, v.v...)',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/v1/docs', app, document);

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
