import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { User } from '../users/entities/user.entity';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { SendTestNotificationDto } from './dto/send-test-notification.dto';
import { UpdateNotificationSettingsDto } from './dto/update-notification-settings.dto';
import {
  NotificationsService,
  type TelegramUpdatePayload,
} from './notifications.service';

@Controller()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('projects/:id/notification-settings')
  getSettings(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.getSettings(id, user.id);
  }

  @Put('projects/:id/notification-settings')
  updateSettings(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotificationSettingsDto,
  ) {
    return this.notificationsService.updateSettings(id, user.id, dto);
  }

  @Post('projects/:id/notifications/test')
  @HttpCode(HttpStatus.ACCEPTED)
  sendTest(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendTestNotificationDto,
  ) {
    return this.notificationsService.sendTestNotification(id, user, dto.channel);
  }

  @Get('projects/:id/notifications')
  listDeliveries(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notificationsService.listDeliveries(id, user.id, query);
  }

  @Post('projects/:id/notifications/telegram/link-code')
  createTelegramLinkCode(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.createTelegramLinkCode(id, user.id);
  }

  @Public()
  @Post('notifications/telegram/webhook')
  @HttpCode(HttpStatus.OK)
  handleTelegramWebhook(@Body() update: TelegramUpdatePayload) {
    return this.notificationsService.handleTelegramUpdate(update);
  }
}
