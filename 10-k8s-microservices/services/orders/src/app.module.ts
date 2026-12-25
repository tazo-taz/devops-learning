import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { dbOptions } from './data-source.js';
import { HealthController } from './health.controller.js';
import { OrdersModule } from './orders/orders.module.js';

@Module({
  imports: [TypeOrmModule.forRoot(dbOptions), OrdersModule],
  controllers: [HealthController],
})
export class AppModule {}
