import { Injectable } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';

export interface OrderCreated {
  id: number;
  userId: number;
  item: string;
}

// The "work" for one message. A real service would send an email / SMS here.
@Injectable()
export class NotificationsService {
  // pretend the work takes a moment, so two replicas visibly share the queue
  private readonly workMs = Number(process.env.WORK_MS ?? 1000);

  async notify(order: OrderCreated): Promise<string> {
    await sleep(this.workMs);
    return `user ${order.userId}: your order #${order.id} (${order.item}) was received`;
  }
}
