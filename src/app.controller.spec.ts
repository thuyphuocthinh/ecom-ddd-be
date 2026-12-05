import { afterEach, describe, expect, it } from 'vitest';
import { AppController } from './app.controller.js';
import type { RabbitMQService } from './core/index.js';

describe('AppController.testHealth', () => {
  const originalJobQueue = process.env.JOB_QUEUE;

  afterEach(() => {
    if (originalJobQueue === undefined) delete process.env.JOB_QUEUE;
    else process.env.JOB_QUEUE = originalJobQueue;
  });

  it('reports rabbitmq as connected when JOB_QUEUE=rabbitmq and channel is up', () => {
    process.env.JOB_QUEUE = 'rabbitmq';
    const controller = new AppController({
      isConnected: () => true,
    } as RabbitMQService);

    expect(controller.testHealth()).toMatchObject({
      status: 'ok',
      jobQueue: 'rabbitmq',
      rabbitmq: 'connected',
    });
  });

  it('reports rabbitmq as disconnected when JOB_QUEUE=rabbitmq and broker is down', () => {
    process.env.JOB_QUEUE = 'rabbitmq';
    const controller = new AppController({
      isConnected: () => false,
    } as RabbitMQService);

    expect(controller.testHealth()).toMatchObject({
      status: 'ok',
      jobQueue: 'rabbitmq',
      rabbitmq: 'disconnected',
    });
  });

  it('reports rabbitmq as disabled when running under inline test mode', () => {
    process.env.JOB_QUEUE = 'inline';
    const controller = new AppController();

    expect(controller.testHealth()).toMatchObject({
      status: 'ok',
      jobQueue: 'inline',
      rabbitmq: 'disabled',
    });
  });
});
