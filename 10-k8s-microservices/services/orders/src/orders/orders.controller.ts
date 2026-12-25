import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { CreateOrderDto } from './create-order.dto.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@Body() dto: CreateOrderDto) {
    if (!Number.isInteger(dto?.userId) || typeof dto.item !== 'string' || !dto.item.trim()) {
      throw new BadRequestException('body must be {"userId": number, "item": "text"}');
    }
    return this.orders.create(dto);
  }

  @Get()
  findAll() {
    return this.orders.findAll();
  }
}
