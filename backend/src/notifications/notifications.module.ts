import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { IncidentTimelineEvent } from '../incidents/entities/incident-timeline-event.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { Remediation } from '../remediations/entities/remediation.entity';
import { ProjectsModule } from '../projects/projects.module';
import { EmailChannel } from './channels/email.channel';
import { TelegramChannel } from './channels/telegram.channel';
import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { TelegramLinkCode } from './entities/telegram-link-code.entity';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_CHANNELS,
} from './notifications.constants';
import { NotificationsController } from './notifications.controller';
import { NotificationsProcessor } from './notifications.processor';
import { NotificationsService } from './notifications.service';
import { TelegramPollingService } from './telegram-polling.service';

@Module({
  imports: [
    AuthModule,
    ProjectsModule,
    TypeOrmModule.forFeature([
      NotificationSettings,
      NotificationDelivery,
      TelegramLinkCode,
      Incident,
      IncidentTimelineEvent,
      Remediation,
    ]),
    BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }),
  ],
  controllers: [NotificationsController],
  providers: [
    TelegramChannel,
    EmailChannel,
    {
      provide: NOTIFICATION_CHANNELS,
      useFactory: (telegram: TelegramChannel, email: EmailChannel) => [
        telegram,
        email,
      ],
      inject: [TelegramChannel, EmailChannel],
    },
    NotificationsService,
    NotificationsProcessor,
    TelegramPollingService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
