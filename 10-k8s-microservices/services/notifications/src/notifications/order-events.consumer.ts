import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import {
  type Channel,
  type ChannelModel,
  type ConsumeMessage,
  connect,
} from 'amqplib';
import {
  NotificationsService,
  type OrderCreated,
} from './notifications.service.js';

export const QUEUE = 'order.created'; // same name the orders service publishes to
const RETRY_MS = 3000;

// Reads messages from the queue, one at a time, and acks each AFTER the work is done.
@Injectable()
export class OrderEventsConsumer
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly log = new Logger(OrderEventsConsumer.name);
  private connection?: ChannelModel;
  private channel?: Channel;
  private consumerTag?: string; // RabbitMQ's id for "this consumer", needed to unsubscribe
  private readonly inFlight = new Set<Promise<void>>(); // messages being worked on right now
  private stopping = false;

  constructor(private readonly notifications: NotificationsService) {}

  get connected(): boolean {
    return this.channel !== undefined;
  }

  onModuleInit() {
    void this.connect(); // in the background: the pod starts even if RabbitMQ is down
  }

  private async connect(): Promise<void> {
    if (this.stopping) return;
    try {
      const connection = await connect({
        hostname: process.env.RABBITMQ_HOST ?? 'rabbitmq',
        username: process.env.RABBITMQ_USER,
        password: process.env.RABBITMQ_PASSWORD,
      });
      connection.on('error', (err: Error) =>
        this.log.warn(`RabbitMQ: ${err.message}`),
      );
      connection.on('close', () => {
        this.channel = undefined;
        this.retry();
      });
      this.connection = connection;
      const channel = await connection.createChannel();
      channel.on('error', (err: Error) =>
        this.log.warn(`RabbitMQ channel: ${err.message}`),
      );
      // same call as in orders: whoever starts first creates the queue
      await channel.assertQueue(QUEUE, { durable: true });
      // prefetch 1 = "give me ONE message, the next only after I ack this one"
      await channel.prefetch(1);
      const { consumerTag } = await channel.consume(QUEUE, (msg) => {
        const work = this.handle(channel, msg);
        this.inFlight.add(work);
        void work.finally(() => this.inFlight.delete(work));
      });
      this.consumerTag = consumerTag;
      this.channel = channel;
      this.log.log(`connected to RabbitMQ, waiting for messages in "${QUEUE}"`);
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

  private async handle(
    channel: Channel,
    msg: ConsumeMessage | null,
  ): Promise<void> {
    if (!msg) return; // RabbitMQ cancelled the consumer (e.g. queue deleted)
    let order: OrderCreated;
    try {
      order = JSON.parse(msg.content.toString()) as OrderCreated;
    } catch {
      this.log.error('message is not JSON, dropping it');
      channel.nack(msg, false, false); // false = don't put it back, it will never work
      return;
    }
    let text: string;
    try {
      text = await this.notifications.notify(order);
    } catch (err) {
      this.log.warn(
        `order #${order.id} failed, back to the queue: ${(err as Error).message}`,
      );
      this.settle(order, () => channel.nack(msg, false, true)); // true = requeue
      return;
    }
    this.log.log(`sent → ${text}`);
    // ack = "done, delete it". If the pod dies before this line, RabbitMQ
    // never gets the ack and hands the message to another consumer.
    this.settle(order, () => channel.ack(msg));
  }

  // ack/nack throw when the connection is already gone. Then RabbitMQ has put
  // the message back by itself, so it WILL be delivered (and sent) a second time.
  private settle(order: OrderCreated, answer: () => void) {
    try {
      answer();
    } catch (err) {
      this.log.warn(
        `order #${order.id}: could not answer RabbitMQ (${(err as Error).message}), it will be delivered again`,
      );
    }
  }

  // Graceful shutdown (SIGTERM): 1. take no new messages, 2. finish + ack the one
  // in progress, 3. only then close the channel and the connection.
  async onApplicationShutdown() {
    this.stopping = true;
    if (this.channel && this.consumerTag) {
      await this.channel.cancel(this.consumerTag).catch(() => undefined);
    }
    if (this.inFlight.size > 0) {
      this.log.log(
        `shutting down: finishing ${this.inFlight.size} message(s) first`,
      );
      await Promise.allSettled(this.inFlight);
    }
    // Close the CHANNEL first: that waits until RabbitMQ has received everything
    // sent on it (our ack). Closing only the connection can overtake the ack.
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
  }
}
