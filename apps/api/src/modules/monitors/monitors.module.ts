import { Module } from '@nestjs/common';
import { MonitorsController } from './monitors.controller';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule],
  controllers: [MonitorsController],
})
export class MonitorsModule {}
