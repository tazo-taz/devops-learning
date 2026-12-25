import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { requestLogger } from './request-logger.js';

const app = await NestFactory.create(AppModule);
app.enableShutdownHooks(); // Kubernetes sends SIGTERM when it stops a pod
app.use(requestLogger);
await app.listen(process.env.PORT ?? 3000);
