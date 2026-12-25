import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { OrderEventsConsumer } from './notifications/order-events.consumer.js';

@Controller()
export class HealthController {
  constructor(private readonly consumer: OrderEventsConsumer) {}

  // liveness: "does the Node process still answer?" Touches nothing else.
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  // readiness: "can I do my job?" A consumer without RabbitMQ can't.
  // No Service points at this pod, so "not ready" only shows in `get pods` (0/1).
  @Get('health')
  health() {
    if (!this.consumer.connected) {
      throw new ServiceUnavailableException({ status: 'error', rabbitmq: 'down' });
    }
    return { status: 'ok', rabbitmq: 'up' };
  }
}
