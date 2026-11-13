import { MonitorsService } from './monitors.service';
import { Module } from '@nestjs/common';
import { MonitorsController } from './monitors.controller';
import { AuditModule } from '../audit/audit.module';
import { MonitorSettingsController, PublicStatusController } from './settings.controller';
import { PlatformAuditController } from './platform-audit.controller';

@Module({
  imports: [AuditModule],
  providers: [MonitorsService],
  controllers: [MonitorsController, MonitorSettingsController, PublicStatusController, PlatformAuditController],
})
export class MonitorsModule {}
