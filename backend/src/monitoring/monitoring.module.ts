import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Release } from '../github/entities/release.entity';
import { ErrorGroupingService } from '../incidents/analyzer/error-grouping.service';
import { Incident } from '../incidents/entities/incident.entity';
import { INCIDENT_DETECTION_QUEUE } from '../incidents/incidents.constants';
import { IncidentsModule } from '../incidents/incidents.module';
import { ProjectsModule } from '../projects/projects.module';
import { MonitoringController } from './monitoring.controller';
import { MonitoringService } from './monitoring.service';
import { SystemStatusService } from './system-status.service';

@Module({
  imports: [
    // Exports the Prometheus and Loki clients.
    IncidentsModule,
    ProjectsModule,
    TypeOrmModule.forFeature([Release, Incident]),
    BullModule.registerQueue({ name: INCIDENT_DETECTION_QUEUE }),
  ],
  controllers: [MonitoringController],
  providers: [MonitoringService, SystemStatusService, ErrorGroupingService],
})
export class MonitoringModule {}
