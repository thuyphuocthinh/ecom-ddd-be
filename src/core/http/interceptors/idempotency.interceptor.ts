import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  BadRequestException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, of, firstValueFrom } from 'rxjs';
import type { Request, Response } from 'express';
import {
  IDEMPOTENT_KEY,
  IdempotentOptions,
} from '../decorators/idempotent.decorator.js';
import { IdempotencyService } from '../../infrastructure/redis/idempotency/idempotency.service.js';
import {
  computeIdempotencyFingerprint,
  isValidIdempotencyKey,
} from '../../infrastructure/redis/idempotency/idempotency-key.util.js';
import type { ICurrentUser } from '../decorators/current-user.decorator.js';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const options = this.reflector.getAllAndOverride<
      IdempotentOptions | undefined
    >(IDEMPOTENT_KEY, [context.getHandler(), context.getClass()]);

    if (!options) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: ICurrentUser }>();

    const rawKey = request.headers['idempotency-key'];
    const idempotencyKey =
      typeof rawKey === 'string' && rawKey.trim().length > 0
        ? rawKey.trim()
        : undefined;

    if (!idempotencyKey) {
      if (options.required) {
        throw new BadRequestException(
          'Missing required Idempotency-Key header',
        );
      }
      return next.handle();
    }

    if (!isValidIdempotencyKey(idempotencyKey)) {
      throw new BadRequestException(
        'Invalid Idempotency-Key header: must be 8 to 128 characters [A-Za-z0-9_-]',
      );
    }

    const response = http.getResponse<Response>();

    const fingerprint = computeIdempotencyFingerprint({
      body: request.body,
      params: request.params,
    });

    const route = request.route?.path ?? request.path;
    const baseScope = options.scope ?? `${request.method}:${route}`;
    const userScope =
      options.isolateByUser !== false && request.user?.id
        ? `${baseScope}:${request.user.id}`
        : baseScope;

    const result = await this.idempotencyService.execute(
      idempotencyKey,
      fingerprint,
      () => firstValueFrom(next.handle()),
      userScope,
      () => {
        response.setHeader?.('Idempotency-Replayed', 'true');
      },
    );

    return of(result);
  }
}
