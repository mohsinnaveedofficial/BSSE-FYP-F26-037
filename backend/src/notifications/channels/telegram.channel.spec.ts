import { ConfigService } from '@nestjs/config';
import { TelegramChannel } from './telegram.channel';

describe('TelegramChannel', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('posts HTML message to Telegram Bot API', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });
    global.fetch = mockFetch as any;

    const config = {
      get: jest.fn((key: string) =>
        key === 'TELEGRAM_BOT_TOKEN' ? 'bot-secret-token' : undefined,
      ),
    } as unknown as ConfigService;

    const channel = new TelegramChannel(config);
    await channel.send({
      recipient: '123456',
      subject: 'Test',
      text: 'Hello',
      html: '<p>Hello</p>',
      telegramHtml: '<b>Hello</b>',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.telegram.org/botbot-secret-token/sendMessage',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });

  it('throws on Telegram HTTP failure so BullMQ can retry', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      text: async () => 'Telegram outage',
    }) as any;

    const config = {
      get: jest.fn((key: string) =>
        key === 'TELEGRAM_BOT_TOKEN' ? 'bot-secret-token' : undefined,
      ),
    } as unknown as ConfigService;

    const channel = new TelegramChannel(config);
    await expect(
      channel.send({
        recipient: '123456',
        subject: 'Test',
        text: 'Hello',
        html: '<p>Hello</p>',
        telegramHtml: '<b>Hello</b>',
      }),
    ).rejects.toThrow(/503/);
  });
});
