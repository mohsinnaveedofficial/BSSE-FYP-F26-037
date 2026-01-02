import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { MetricsModule } from './metrics/metrics.module';
import { MetricsController } from './metrics/metrics.controller';
import { HealthModule } from './health/health.module';
import { UsersModule } from './users/users.module';
import { OrdersModule } from './orders/orders.module';

const APP_VERSION = process.env.APP_VERSION ?? 'dev';
const GIT_SHA = process.env.GIT_SHA ?? 'unknown';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        messageKey: 'message',
        formatters: {
          bindings: () => ({
            pid: process.pid,
            app: 'nest-demo',
            version: APP_VERSION,
            gitSha: GIT_SHA,
            env: process.env.NODE_ENV ?? 'development',
          }),
        },
        customProps: (_req: unknown, _res: unknown) => ({
          version: APP_VERSION,
          gitSha: GIT_SHA,
        }),
        transport:
          process.env.NODE_ENV === 'development'
            ? { target: 'pino-pretty', options: { colorize: true, singleLine: false } }
            : undefined,
        serializers: {
          req(req: { method: string; url: string }) {
            return { method: req.method, url: req.url };
          },
          res(res: { statusCode: number }) {
            return { statusCode: res.statusCode };
          },
        },
      },
    }),
    MetricsModule.forRoot(),
    HealthModule,
    UsersModule,
    OrdersModule,
  ],
  controllers: [MetricsController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}

// AppModule configures Pino structured logging with version and gitSha.
