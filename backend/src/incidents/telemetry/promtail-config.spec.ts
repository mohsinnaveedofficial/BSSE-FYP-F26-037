import { readFileSync } from 'fs';
import { join } from 'path';
import { ErrorGroupingService } from '../analyzer/error-grouping.service';

// js-yaml ships with the dev toolchain (no @types package), so load it untyped.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (s: string) => unknown };

const CONFIG_PATH = join(__dirname, '../../../../infra/promtail/promtail-config.yml');

type Stage = Record<string, Record<string, unknown> | null>;

function pipelineStages(): Stage[] {
  const config = yaml.load(readFileSync(CONFIG_PATH, 'utf8')) as {
    scrape_configs: Array<{ job_name: string; pipeline_stages?: Stage[] }>;
  };
  const job = config.scrape_configs.find((j) => j.job_name === 'docker-containers');
  if (!job?.pipeline_stages) throw new Error('docker-containers job has no pipeline_stages');
  return job.pipeline_stages;
}

/**
 * The line Promtail would store, for the stages this config may use: `json`
 * extracts fields, `labels` only sets labels, `output` replaces the line.
 * Any other stage fails the test so this model cannot silently drift.
 */
function storedLine(stages: Stage[], line: string): string {
  let extracted: Record<string, unknown> = {};
  let out = line;
  for (const stage of stages) {
    const [name, body] = Object.entries(stage)[0];
    if (name === 'json') {
      const parsed = JSON.parse(out) as Record<string, unknown>;
      const expressions = (body?.expressions ?? {}) as Record<string, string>;
      extracted = {};
      for (const [key, path] of Object.entries(expressions)) {
        extracted[key] = parsed[path || key];
      }
    } else if (name === 'labels') {
      // labels do not change the line
    } else if (name === 'output') {
      const source = String(body?.source);
      out = String(extracted[source] ?? '');
    } else {
      throw new Error(`stage ${name} is not modelled by this test`);
    }
  }
  return out;
}

const STACK = [
  "TypeError: Cannot read properties of null (reading 'notes')",
  '    at OrdersController.findOne (/app/dist/orders/orders.controller.js:30:59)',
  '    at /app/node_modules/@nestjs/core/router/router-execution-context.js:38:29',
  '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
].join('\n');

// Shape written by bench/demo-apps/nest-demo AllExceptionsFilter through pino.
const PINO_ERROR_LINE = JSON.stringify({
  level: 50,
  time: 1796286546383,
  pid: 1,
  app: 'nest-demo',
  version: '1.1.0',
  gitSha: '4481a33',
  env: 'production',
  context: 'ExceptionFilter',
  err: { message: "Cannot read properties of null (reading 'notes')", stack: STACK },
  route: '/orders/o2',
  method: 'GET',
  statusCode: 500,
  message: "Unhandled exception: Cannot read properties of null (reading 'notes')",
});

describe('promtail pipeline (infra/promtail/promtail-config.yml)', () => {
  it('keeps the structured line: no output stage', () => {
    const names = pipelineStages().map((s) => Object.keys(s)[0]);
    expect(names).not.toContain('output');
    expect(names).toContain('json');
  });

  it('still labels level and version', () => {
    const labels = pipelineStages().find((s) => 'labels' in s)?.labels ?? {};
    expect(Object.keys(labels).sort()).toEqual(['level', 'version']);
  });

  it('stores the stack, and the parser extracts application frames from it', () => {
    const line = storedLine(pipelineStages(), PINO_ERROR_LINE);
    expect(line).toBe(PINO_ERROR_LINE);
    const parsed = new ErrorGroupingService().parseLogEntry(line);
    expect(parsed?.errorType).toBe('TypeError');
    expect(parsed?.topFrame).toEqual(
      expect.objectContaining({
        file: 'src/orders/orders.controller.js',
        function: 'OrdersController.findOne',
        line: 30,
      }),
    );
    const appFrames = parsed?.trace?.frames.filter((f) => f.isApp && !f.isNative) ?? [];
    expect(appFrames).toHaveLength(1);
  });

  it('an output stage reducing the line to the message would lose the frames', () => {
    const reduced = storedLine(
      [...pipelineStages().filter((s) => !('json' in s)),
        { json: { expressions: { message: 'message' } } },
        { output: { source: 'message' } }],
      PINO_ERROR_LINE,
    );
    expect(reduced).toBe("Unhandled exception: Cannot read properties of null (reading 'notes')");
    expect(new ErrorGroupingService().parseLogEntry(reduced)?.topFrame).toBeUndefined();
  });
});
