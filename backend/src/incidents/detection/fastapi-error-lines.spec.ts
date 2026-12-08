import { readFileSync } from 'fs';
import { join } from 'path';
import { ERROR_LINE_PATTERN } from './detector-config';
import { ErrorGroupingService } from '../analyzer/error-grouping.service';
import { parseStackTrace } from '../stack-trace/stack-trace-parser';

// Lines saved from fastapi-demo (bench run 20261208T085458Z, fastapi-null-deref-users):
// Python json.dumps output, with a space after each colon.
const fixture: string[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'fastapi-null-deref-users.error-lines.json'), 'utf8'),
);

// The LogQL filter runs in Loki (RE2). Here it runs in JavaScript: the one inline
// flag group is replaced by plain grouping, and the whole pattern is case-insensitive.
const errorLine = new RegExp(ERROR_LINE_PATTERN.replace(/\(\?i:/g, '(?:'), 'i');

describe('error line filter for JSON logs with spaces after colons', () => {
  it('matches the saved fastapi error lines', () => {
    expect(fixture).toHaveLength(3);
    for (const line of fixture) {
      expect(errorLine.test(line)).toBe(true);
    }
  });

  it('still matches Pino error records (no spaces)', () => {
    const pino = '{"level":50,"time":1,"req":{"url":"/orders/3"},"statusCode":500,"message":"boom"}';
    expect(errorLine.test(pino)).toBe(true);
  });

  it('does not match info records, including info lines with a 200 status', () => {
    const info = '{"timestamp": "2026-12-08T10:00:00Z", "level": "info", "message": "GET /users 200", "statusCode": 200}';
    expect(errorLine.test(info)).toBe(false);
  });
});

describe('fastapi error lines through the grouping service', () => {
  const service = new ErrorGroupingService();
  const entries = fixture.map((line, i) => ({ timestamp: String(i), line, stream: {} }));

  it('counts every saved line as an error and groups them by fingerprint', () => {
    const result = service.groupErrorsDetailed(entries, [], {});
    expect(result.considered).toBe(3);
    expect(result.groups.length).toBeGreaterThanOrEqual(1);
  });

  it('finds the application frame in the Python traceback', () => {
    const stack = JSON.parse(fixture[0]).err.stack as string;
    const trace = parseStackTrace(stack);
    const appFrame = trace.frames.find((f) => f.isApp && f.repoPath === 'app/routes/users.py');
    expect(appFrame).toBeDefined();
    expect(appFrame?.file).toBe('/app/app/routes/users.py');
  });
});
