import { Test, TestingModule } from '@nestjs/testing';
import { User } from '../users/entities/user.entity';
import { NotificationChannelType } from './enums/notification.enums';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

describe('NotificationsController', () => {
  let controller: NotificationsController;
  let mockService: jest.Mocked<NotificationsService>;

  const user = { id: 'user-1', email: 'owner@example.com' } as User;

  beforeEach(async () => {
    mockService = {
      getSettings: jest.fn().mockResolvedValue({ projectId: 'proj-1' }),
      updateSettings: jest.fn().mockResolvedValue({ projectId: 'proj-1', emailEnabled: false }),
      sendTestNotification: jest.fn().mockResolvedValue([{ id: 'del-1' }]),
      listDeliveries: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, perPage: 30 }),
      createTelegramLinkCode: jest.fn().mockResolvedValue({ code: 'abc123', expiresAt: new Date() }),
      handleTelegramUpdate: jest.fn().mockResolvedValue({ linked: true, projectId: 'proj-1' }),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [{ provide: NotificationsService, useValue: mockService }],
    }).compile();

    controller = module.get(NotificationsController);
  });

  it('delegates settings, test, deliveries, link-code, and webhook endpoints', async () => {
    await controller.getSettings(user, 'proj-1');
    expect(mockService.getSettings).toHaveBeenCalledWith('proj-1', 'user-1');

    await controller.updateSettings(user, 'proj-1', { emailEnabled: false });
    expect(mockService.updateSettings).toHaveBeenCalledWith('proj-1', 'user-1', {
      emailEnabled: false,
    });

    await controller.sendTest(user, 'proj-1', {
      channel: NotificationChannelType.EMAIL,
    });
    expect(mockService.sendTestNotification).toHaveBeenCalledWith(
      'proj-1',
      user,
      NotificationChannelType.EMAIL,
    );

    await controller.listDeliveries(user, 'proj-1', { page: 1, perPage: 10 });
    expect(mockService.listDeliveries).toHaveBeenCalledWith('proj-1', 'user-1', {
      page: 1,
      perPage: 10,
    });

    await controller.createTelegramLinkCode(user, 'proj-1');
    expect(mockService.createTelegramLinkCode).toHaveBeenCalledWith('proj-1', 'user-1');

    await controller.handleTelegramWebhook({
      message: { text: '/start abc123', chat: { id: 123 } },
    });
    expect(mockService.handleTelegramUpdate).toHaveBeenCalled();
  });
});
