import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';

const PORT = parseInt(process.env.PORT ?? '3001', 10);

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  await app.listen(PORT, '0.0.0.0');
}

bootstrap().catch((err) => {
  console.error('Fatal startup error', err);
  process.exit(1);
});

// Binds 0.0.0.0 for container networking.
