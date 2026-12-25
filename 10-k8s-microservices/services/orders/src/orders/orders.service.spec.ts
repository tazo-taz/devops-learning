import { BadRequestException } from '@nestjs/common';
import { vi } from 'vitest';
import { OrdersService } from './orders.service.js';

// unit test: no DB, no HTTP, no RabbitMQ, everything around the service is faked
function setup() {
  const repo = { save: vi.fn(async (o: object) => ({ id: 7, ...o })) };
  const users = { assertExists: vi.fn(async () => undefined) };
  const events = { orderCreated: vi.fn(async () => undefined) };
  const service = new OrdersService(repo as never, users as never, events as never);
  return { repo, users, events, service };
}

describe('OrdersService.create', () => {
  it('stores the order and publishes it', async () => {
    const { service, events } = setup();
    const order = await service.create({ userId: 1, item: 'book' });
    expect(order.id).toBe(7);
    expect(events.orderCreated).toHaveBeenCalledWith(order);
  });

  it('stores nothing when the user does not exist', async () => {
    const { service, users, repo, events } = setup();
    users.assertExists.mockRejectedValue(new BadRequestException());
    await expect(service.create({ userId: 99, item: 'book' })).rejects.toThrow(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
    expect(events.orderCreated).not.toHaveBeenCalled();
  });

  it('keeps the order when RabbitMQ is down', async () => {
    const { service, events } = setup();
    events.orderCreated.mockRejectedValue(new Error('down'));
    await expect(service.create({ userId: 1, item: 'book' })).resolves.toMatchObject({ id: 7 });
  });
});
