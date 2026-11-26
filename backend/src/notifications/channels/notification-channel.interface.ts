import { NotificationChannelType } from '../enums/notification.enums';

export interface NotificationDispatchPayload {
  recipient: string;
  subject: string;
  text: string;
  html: string;
  telegramHtml: string;
}

export interface NotificationChannel {
  readonly channel: NotificationChannelType;
  send(payload: NotificationDispatchPayload): Promise<void>;
}
