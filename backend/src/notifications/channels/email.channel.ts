import { Injectable } from '@nestjs/common';
import { MailService } from '../../auth/mail.service';
import { NotificationChannelType } from '../enums/notification.enums';
import {
  NotificationChannel,
  NotificationDispatchPayload,
} from './notification-channel.interface';

@Injectable()
export class EmailChannel implements NotificationChannel {
  readonly channel = NotificationChannelType.EMAIL;

  constructor(private readonly mailService: MailService) {}

  async send(payload: NotificationDispatchPayload): Promise<void> {
    await this.mailService.sendMail(
      payload.recipient,
      payload.subject,
      payload.text,
      {
        html: payload.html,
        throwOnError: true,
      },
    );
  }
}
