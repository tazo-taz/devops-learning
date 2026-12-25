import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { type ChannelModel, type ConfirmChannel, connect } from 'amqplib';
import type { Order } from './order.entity.js';

export const QUEUE = 'order.created';
const RETRY_MS = 3000;

// ASYNC side: put a message in the RabbitMQ queue and move on.
@Injectable()
export class OrderEventsPublisher implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(OrderEventsPublisher.name);
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private stopping = false;

  onModuleInit() {
    void this.connect(); // in the background: the api starts even if RabbitMQ is down
  }

  private async connect(): Promise<void> {
    if (this.stopping) return;
    try {
      const connection = await connect({
        hostname: process.env.RABBITMQ_HOST ?? 'rabbitmq',
        username: process.env.RABBITMQ_USER,
        password: process.env.RABBITMQ_PASSWORD,
      });
      connection.on('error', (err: Error) => this.log.warn(`RabbitMQ: ${err.message}`));
      connection.on('close', () => {
        this.channel = undefined;
        this.retry();
      });
      this.connection = connection;
      const channel = await connection.createConfirmChannel();
      channel.on('error', (err: Error) => this.log.warn(`RabbitMQ channel: ${err.message}`));
      // creates the queue if it's missing; durable = the queue survives a RabbitMQ restart
      await channel.assertQueue(QUEUE, { durable: true });
      this.channel = channel;
      this.log.log(`connected to RabbitMQ, queue "${QUEUE}" ready`);
    } catch (err) {
      this.log.warn(`RabbitMQ not ready: ${(err as Error).message}`);
      if (this.connection) await this.connection.close().catch(() => undefined);
      else this.retry();
    }
  }

  private retry() {
    this.connection = undefined;
    if (!this.stopping) setTimeout(() => void this.connect(), RETRY_MS);
  }

  async orderCreated(order: Order): Promise<void> {
    const channel = this.channel;
    if (!channel) throw new Error('not connected to RabbitMQ');
    const body = Buffer.from(JSON.stringify(order));
    // persistent = the message is written to disk, not only kept in memory
    channel.sendToQueue(QUEUE, body, { persistent: true, contentType: 'application/json' });
    await channel.waitForConfirms(); // RabbitMQ says "I have it"
  }

  async onApplicationShutdown() {
    this.stopping = true;
    await this.connection?.close().catch(() => undefined);
  }
}
