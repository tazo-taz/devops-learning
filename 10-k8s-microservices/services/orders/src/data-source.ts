// DB settings, used by the Nest app (app.module.ts) and by the TypeORM CLI
// (`npm run migration:run`, the migrate Job).
import { DataSource, type DataSourceOptions } from 'typeorm';
import { Order } from './orders/order.entity.js';

export const dbOptions: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: [Order],
  migrations: [`${import.meta.dirname}/migrations/*.js`],
  // users and orders share one database: each keeps its own migration history
  migrationsTableName: 'orders_migrations',
  synchronize: false,
};

export default new DataSource(dbOptions);
