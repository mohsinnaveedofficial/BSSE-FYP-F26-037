import { ErrorGroupingService } from './error-grouping.service';

describe('ErrorGroupingService', () => {
  let service: ErrorGroupingService;

  beforeEach(() => {
    service = new ErrorGroupingService();
  });

  describe('normalizeErrorMessage', () => {
    it('normalizes UUIDs, hex hashes, numbers, and file paths', () => {
      const raw =
        'Failed to process order 12345 for user 123e4567-e89b-12d3-a456-426614174000 at /app/dist/server.js with commit a1b2c3d4e5f67890a1b2c3d4e5f67890';
      const normalized = service.normalizeErrorMessage(raw);

      expect(normalized).toContain(':num');
      expect(normalized).toContain(':uuid');
      expect(normalized).toContain(':hash');
      expect(normalized).toContain(':path');
      expect(normalized).not.toContain('12345');
      expect(normalized).not.toContain('123e4567');
    });
  });

  describe('extractTopStackFrame', () => {
    it('extracts function and file name from Node.js stack trace', () => {
      const stack = `TypeError: Cannot read properties of null (reading 'notes')
    at OrdersController.findOne (D:\\opsintel\\bench\\demo-apps\\nest-demo\\src\\orders\\orders.controller.ts:32:15)
    at /app/node_modules/@nestjs/core/router/router-execution-context.js:46:28`;

      const frame = service.extractTopStackFrame(stack);
      expect(frame).toBeDefined();
      expect(frame?.function).toBe('OrdersController.findOne');
      expect(frame?.file).toContain('orders.controller.ts');
      expect(frame?.line).toBe(32);
    });
  });

  describe('groupErrors', () => {
    it('groups identical normalized errors together and flags new fingerprints', () => {
      const baselineLogs = [
        {
          timestamp: '100',
          line: JSON.stringify({
            level: 'error',
            message: 'User 10 not found',
            stack: 'Error: User 10 not found\n    at UsersController.findOne (src/users.controller.ts:15:5)',
          }),
          stream: { app: 'nest-demo' },
        },
      ];

      const postDeployLogs = [
        // Two occurrences of a new crash
        {
          timestamp: '200',
          line: JSON.stringify({
            level: 'error',
            message: "Cannot read properties of null (reading 'notes')",
            stack: "TypeError: Cannot read properties of null\n    at OrdersController.findOne (src/orders.controller.ts:32:5)",
          }),
          stream: { app: 'nest-demo' },
        },
        {
          timestamp: '201',
          line: JSON.stringify({
            level: 'error',
            message: "Cannot read properties of null (reading 'notes')",
            stack: "TypeError: Cannot read properties of null\n    at OrdersController.findOne (src/orders.controller.ts:32:5)",
          }),
          stream: { app: 'nest-demo' },
        },
        // One occurrence of baseline error with a different ID (same fingerprint after normalization)
        {
          timestamp: '202',
          line: JSON.stringify({
            level: 'error',
            message: 'User 99 not found',
            stack: 'Error: User 99 not found\n    at UsersController.findOne (src/users.controller.ts:15:5)',
          }),
          stream: { app: 'nest-demo' },
        },
      ];

      const groups = service.groupErrors(postDeployLogs, baselineLogs);

      expect(groups).toHaveLength(2);
      // New crash should be ranked first because isNew is true and count is 2
      const newCrashGroup = groups.find((g) => g.isNew);
      expect(newCrashGroup).toBeDefined();
      expect(newCrashGroup?.count).toBe(2);
      expect(newCrashGroup?.message).toContain('Cannot read properties of null');
      expect(newCrashGroup?.topFrame?.function).toBe('OrdersController.findOne');

      // The baseline error group should have isNew = false
      const baselineGroup = groups.find((g) => !g.isNew);
      expect(baselineGroup).toBeDefined();
      expect(baselineGroup?.count).toBe(1);
    });
  });
});
