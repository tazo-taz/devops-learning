import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { OrderEventsConsumer } from './notifications/order-events.consumer.js';

@Module({
  controllers: [HealthController],
  providers: [NotificationsService, OrderEventsConsumer],
})
export class AppModule {}
