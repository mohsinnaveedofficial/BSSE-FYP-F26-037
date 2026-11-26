import { IsEnum } from 'class-validator';
import { NotificationChannelType } from '../enums/notification.enums';

export class SendTestNotificationDto {
  @IsEnum(NotificationChannelType)
  channel: NotificationChannelType;
}
