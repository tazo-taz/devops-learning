import { NotificationsService } from './notifications.service.js';

describe('NotificationsService', () => {
  it('builds the notification text from the order', async () => {
    process.env.WORK_MS = '0';
    const text = await new NotificationsService().notify({ id: 7, userId: 2, item: 'book' });
    expect(text).toBe('user 2: your order #7 (book) was received');
  });
});
