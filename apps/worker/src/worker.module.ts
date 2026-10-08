import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { ProbeSchedulerService } from './queue/probe-scheduler.service';
import { ProbeProcessor } from './prober/probe.processor';
import { AlertEvaluatorService } from './alerting/alert-evaluator.service';
import { AlertNotifierService } from './alerting/alert-notifier.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
  ],
  providers: [ProbeSchedulerService, ProbeProcessor, AlertEvaluatorService, AlertNotifierService],
})
export class WorkerModule {}
