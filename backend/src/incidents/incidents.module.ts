import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Commit } from '../github/entities/commit.entity';
import { Release } from '../github/entities/release.entity';
import { NOTIFICATIONS_QUEUE } from '../notifications/notifications.constants';
import { AuditModule } from '../audit/audit.module';
import { LlmModule } from '../llm/llm.module';
import { REMEDIATION_QUEUE } from '../remediations/remediations.constants';
import { Project } from '../projects/entities/project.entity';
import { ProjectsModule } from '../projects/projects.module';
import { ErrorGroupingService } from './analyzer/error-grouping.service';
import { DetectionOrchestratorService } from './detection/detection-orchestrator.service';
import { DetectorConfigService } from './detection/detector-config.service';
import { StatisticalDetectorService } from './analyzer/statistical-detector.service';
import { NaiveSuspectRankingService } from './analyzer/suspect-ranking.service';
import { IncidentCheck } from './entities/incident-check.entity';
import { IncidentTimelineEvent } from './entities/incident-timeline-event.entity';
import { Incident } from './entities/incident.entity';
import { IncidentExplanationProcessor } from './explanation/incident-explanation.processor';
import { IncidentExplanationService } from './explanation/incident-explanation.service';
import { INCIDENT_DETECTION_QUEUE, INCIDENT_EXPLANATION_QUEUE } from './incidents.constants';
import { IncidentsController } from './incidents.controller';
import { IncidentsProcessor } from './incidents.processor';
import { IncidentsService } from './incidents.service';
import { LokiClientService } from './telemetry/loki-client.service';
import { PrometheusClientService } from './telemetry/prometheus-client.service';

@Module({
  imports: [
    forwardRef(() => ProjectsModule),
    AuditModule,
    LlmModule,
    TypeOrmModule.forFeature([
      Incident,
      IncidentTimelineEvent,
      IncidentCheck,
      Release,
      Commit,
      Project,
    ]),
    BullModule.registerQueue(
      { name: INCIDENT_DETECTION_QUEUE },
      { name: INCIDENT_EXPLANATION_QUEUE },
      { name: NOTIFICATIONS_QUEUE },
      { name: REMEDIATION_QUEUE },
    ),
  ],
  controllers: [IncidentsController],
  providers: [
    IncidentsService,
    IncidentsProcessor,
    IncidentExplanationService,
    IncidentExplanationProcessor,
    LokiClientService,
    PrometheusClientService,
    ErrorGroupingService,
    DetectionOrchestratorService,
    DetectorConfigService,
    StatisticalDetectorService,
    NaiveSuspectRankingService,
  ],
  exports: [IncidentsService, PrometheusClientService, LokiClientService],
})
export class IncidentsModule {}
