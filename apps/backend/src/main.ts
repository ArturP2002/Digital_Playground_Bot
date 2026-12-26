import path from 'node:path';
import dotenv from 'dotenv';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/http-exception.filter';
import { requestIdMiddleware } from './common/request-id.middleware';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

async function bootstrap() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Не задан DATABASE_URL');
  }

  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('v1');
  app.use(requestIdMiddleware);
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const corsOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : true;
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Request-Id',
      'X-Dp-Client',
      'X-Dp-User-Token',
    ],
  });

  const port = Number(process.env.BACKEND_PORT || 3000);
  await app.listen(port);
  console.log(`Сервер Digital Playground Backend запущен: http://localhost:${port}/v1`);
}

bootstrap().catch((err) => {
  console.error('Ошибка запуска backend:', err);
  process.exit(1);
});
