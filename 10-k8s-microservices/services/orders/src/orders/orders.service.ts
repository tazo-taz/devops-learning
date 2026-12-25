import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateOrderDto } from './create-order.dto.js';
import { OrderEventsPublisher } from './order-events.publisher.js';
import { Order } from './order.entity.js';
import { UsersClient } from './users.client.js';

@Injectable()
export class OrdersService {
  private readonly log = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    private readonly users: UsersClient,
    private readonly events: OrderEventsPublisher,
  ) {}

  async create(dto: CreateOrderDto): Promise<Order> {
    await this.users.assertExists(dto.userId); // 1) sync: ask users
    const order = await this.orders.save({ userId: dto.userId, item: dto.item }); // 2) store it
    try {
      await this.events.orderCreated(order); // 3) async: tell whoever listens
    } catch (err) {
      // The order is stored but nobody will hear about it. Real systems close this
      // gap with an "outbox" table; here we only log it.
      this.log.error(`order ${order.id} stored, message NOT sent: ${(err as Error).message}`);
    }
    return order;
  }

  findAll(): Promise<Order[]> {
    return this.orders.find({ order: { id: 'ASC' } });
  }
}
