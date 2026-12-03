import { ExceptionFilter, Catch, ArgumentsHost, Logger } from '@nestjs/common';
import { Response, Request } from 'express';
import { ClsService } from 'nestjs-cls';
import { randomUUID } from 'node:crypto';
import { buildProblemDetails } from './problem-details.mapper.js';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly cls: ClsService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const traceId = this.cls.getId() || randomUUID();

    const { problem, retryAfterSeconds } = buildProblemDetails(exception, {
      instance: request.originalUrl || request.url,
      traceId,
    });

    if (retryAfterSeconds) {
      response.setHeader('Retry-After', String(Math.ceil(retryAfterSeconds)));
    }

    this.logger.error(
      `${request.method} ${request.url} - ${problem.status} - ${problem.detail}`,
      exception instanceof Error ? exception.stack : '',
    );

    response.setHeader('Content-Type', 'application/problem+json');
    response.status(problem.status).json(problem);
  }
}
