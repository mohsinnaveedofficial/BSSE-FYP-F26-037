import { Inject } from '@nestjs/common';

export const getQueueToken = (name: string) => `BullQueue_${name}`;

export const InjectQueue = (name: string) => Inject(getQueueToken(name));

export const Processor =
  (_name?: string, _opts?: unknown) =>
  (target: new (...args: unknown[]) => unknown) =>
    target;

export class WorkerHost {}

export class BullModule {
  static forRoot(): { module: new () => unknown } {
    return { module: class BullRoot {} };
  }

  static forRootAsync(): { module: new () => unknown } {
    return { module: class BullRootAsync {} };
  }

  static registerQueue(): { module: new () => unknown } {
    return { module: class BullQueue {} };
  }
}
