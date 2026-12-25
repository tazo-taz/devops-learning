import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

// A worker: its real job is reading the queue. The HTTP port exists only
// so Kubernetes has something to probe (/live, /health).
const app = await NestFactory.create(AppModule);
app.enableShutdownHooks(); // Kubernetes sends SIGTERM when it stops a pod
await app.listen(process.env.PORT ?? 3000);
