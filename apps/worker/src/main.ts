import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

/**
 * Worker 进程入口：无 HTTP 上下文，仅运行 BullMQ scheduler/processor。
 * 独立部署，探测压力与 API/web 进程隔离。
 */
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    bufferLogs: false,
  });

  const shutdown = async (signal: string) => {
    const logger = new Logger('Bootstrap');
    logger.log(`received ${signal}, draining worker...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('worker bootstrap failed', err);
  process.exit(1);
});
