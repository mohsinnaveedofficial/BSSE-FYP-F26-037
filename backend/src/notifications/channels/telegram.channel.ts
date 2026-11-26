import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationChannelType } from '../enums/notification.enums';
import {
  NotificationChannel,
  NotificationDispatchPayload,
} from './notification-channel.interface';

@Injectable()
export class TelegramChannel implements NotificationChannel {
  readonly channel = NotificationChannelType.TELEGRAM;
  private readonly logger = new Logger(TelegramChannel.name);

  constructor(private readonly configService: ConfigService) {}

  async send(payload: NotificationDispatchPayload): Promise<void> {
    const token = this.configService.get<string>('TELEGRAM_BOT_TOKEN');
    if (!token) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured');
    }

    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: payload.recipient,
        text: payload.telegramHtml,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      this.logger.warn(
        `Telegram API HTTP ${response.status} for chat ${payload.recipient}: ${bodyText}`,
      );
      throw new Error(
        `Telegram API returned HTTP ${response.status}: ${bodyText || response.statusText}`,
      );
    }

    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
    } | null;

    if (data && data.ok === false) {
      throw new Error(
        `Telegram API error: ${data.description ?? 'Unknown error'}`,
      );
    }
  }
}
