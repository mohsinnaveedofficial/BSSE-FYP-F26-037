import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  NotificationsService,
  TelegramUpdatePayload,
} from './notifications.service';

@Injectable()
export class TelegramPollingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramPollingService.name);
  private running = false;
  private offset = 0;
  private loopPromise: Promise<void> | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
  ) {}

  onModuleInit(): void {
    const enabled =
      this.configService.get<string>('TELEGRAM_POLLING_ENABLED') === 'true';
    const token = this.configService.get<string>('TELEGRAM_BOT_TOKEN');
    const isTest = this.configService.get<string>('NODE_ENV') === 'test';

    if (!enabled || !token || isTest) {
      return;
    }

    this.running = true;
    this.loopPromise = this.pollLoop(token);
    this.logger.log('Telegram long-polling started');
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    if (this.loopPromise) {
      await this.loopPromise.catch(() => undefined);
    }
  }

  private async pollLoop(token: string): Promise<void> {
    while (this.running) {
      try {
        const url = `https://api.telegram.org/bot${token}/getUpdates?timeout=25&offset=${this.offset}`;
        const response = await fetch(url);
        if (!response.ok) {
          await this.sleep(3000);
          continue;
        }
        const data = (await response.json()) as {
          ok?: boolean;
          result?: TelegramUpdatePayload[];
        };
        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            if (typeof update.update_id === 'number') {
              this.offset = update.update_id + 1;
            }
            await this.notificationsService.handleTelegramUpdate(update);
          }
        }
      } catch (error) {
        if (this.running) {
          const msg = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Telegram polling error: ${msg}`);
          await this.sleep(3000);
        }
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
