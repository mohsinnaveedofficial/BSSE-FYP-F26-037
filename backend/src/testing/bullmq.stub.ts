/** Minimal bullmq stub for unit tests (no Redis required). */

export class UnrecoverableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnrecoverableError';
  }
}

export class Queue {
  async add(
    _name: string,
    _data: unknown,
    _opts?: unknown,
  ): Promise<void> {
    // no-op in tests
  }
}

export class Worker {}

export class Job<T = unknown> {
  constructor(public data: T) {}
}

