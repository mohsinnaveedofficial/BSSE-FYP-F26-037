import { readFileSync } from 'fs';
import { join } from 'path';
import { ErrorGroupingService } from '../analyzer/error-grouping.service';
import { parseStackTrace } from '../stack-trace/stack-trace-parser';
import { buildNoiseFilters } from '../detection/signal-queries';
import {
  FINGERPRINT_VERSION,
  computeTraceFingerprint,
  normalizeFunctionName,
} from './fingerprint';
import { normalizeMessage } from './message-normalizer';
import { NoiseFilter } from './noise-filter';

const fixture = (name: string): string =>
  readFileSync(join(__dirname, '..', 'stack-trace', '__fixtures__', name), 'utf8');

const fp = (text: string, frames?: number): string =>
  computeTraceFingerprint(parseStackTrace(text), frames).fingerprint;

const nodeTrace = (opts: {
  type?: string;
  message?: string;
  line?: number;
  col?: number;
  root?: string;
  ext?: string;
  fn?: string;
  extraLib?: boolean;
  prefix?: string;
}): string => {
  const {
    type = 'TypeError',
    message = "Cannot read properties of null (reading 'notes')",
    line = 32,
    col = 35,
    root = '/app/dist',
    ext = 'js',
    fn = 'OrdersController.findOne',
    extraLib = false,
    prefix = '',
  } = opts;
  return [
    `${type}: ${message}`,
    `    at ${prefix}${fn} (${root}/orders/orders.controller.${ext}:${line}:${col})`,
    ...(extraLib
      ? ['    at /app/node_modules/some-new-middleware/index.js:12:3']
      : []),
    `    at OrdersService.get (${root}/orders/orders.service.${ext}:${line + 10}:9)`,
    `    at /app/node_modules/@nestjs/core/router/router-execution-context.js:46:28`,
  ].join('\n');
};

describe('normalizeMessage', () => {
  it('strips ids, numbers, hashes, paths and timestamps', () => {
    const a = normalizeMessage(
      'Order 4821 for user 9d3b2c1e-1f2a-4b7c-9d0e-123456789abc failed at 2026-03-02T14:21:07.512Z reading /var/data/orders/4821.json',
    );
    const b = normalizeMessage(
      'Order 77 for user 11111111-2222-4333-8444-555555555555 failed at 2027-11-30T01:02:03Z reading /srv/other/path/9.json',
    );
    expect(a).toBe(b);
    expect(a).toContain(':uuid');
    expect(a).toContain(':ts');
    expect(a).toContain(':path');
    expect(a).not.toMatch(/\d/);
  });

  it.each([
    ['connect ECONNREFUSED 10.0.3.12:5432', 'connect econnrefused :ip'],
    ['request timeout after 5000ms', 'request timeout after :num'],
    ['Invalid token a3f5c9e1b2d4a6f8a3f5c9e1b2d4a6f8', 'invalid token :hash'],
    ['commit 3fa9c21 not found', 'commit :hash not found'],
    ['no such user jane.doe@example.com', 'no such user :email'],
    ['req-9f3a failed for o4', ':id failed for :id'],
    ['segfault at 0x7ffd5c1a', 'segfault at :hex'],
    ['GET https://api.partner.example:8443/v2/items?page=17 failed', 'get https://api.partner.example/:path failed'],
    ['expected 12:30:45 got 12:30:46', 'expected :ts got :ts'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeMessage(input)).toBe(expected);
  });

  it('keeps meaningful words and quoted property names', () => {
    expect(normalizeMessage("Cannot read properties of null (reading 'notes')")).toBe(
      "cannot read properties of null (reading 'notes')",
    );
    expect(normalizeMessage('deadbeef is a word')).toBe('deadbeef is a word');
  });

  it('collapses whitespace and caps length', () => {
    expect(normalizeMessage('a   b\n\tc')).toBe('a b c');
    expect(normalizeMessage('x'.repeat(1000)).length).toBe(240);
  });
});

describe('fingerprint stability', () => {
  const baseline = fp(nodeTrace({}));

  it('is identical across line and column shifts between releases', () => {
    expect(fp(nodeTrace({ line: 33, col: 12 }))).toBe(baseline);
    expect(fp(nodeTrace({ line: 410, col: 3 }))).toBe(baseline);
  });

  it('is identical across build directories and transpiled extensions', () => {
    expect(fp(nodeTrace({ root: '/usr/src/app/build' }))).toBe(baseline);
    expect(fp(nodeTrace({ root: '/home/node/app/dist' }))).toBe(baseline);
    expect(fp(nodeTrace({ root: 'D:\\opsintel\\service\\src', ext: 'ts' }))).toBe(baseline);
    expect(fp(nodeTrace({ root: 'file:///app/dist', ext: 'mjs' }))).toBe(baseline);
  });

  it('ignores ids and numbers in the message', () => {
    const a = fp(nodeTrace({ type: 'Error', message: 'Order 4821 not found' }));
    const b = fp(nodeTrace({ type: 'Error', message: 'Order 77 not found' }));
    expect(a).toBe(b);
  });

  it('ignores async/new decorations and extra library frames', () => {
    expect(fp(nodeTrace({ prefix: 'async ' }))).toBe(baseline);
    expect(fp(nodeTrace({ extraLib: true }))).toBe(baseline);
  });

  it('only hashes the top N application frames', () => {
    const a = [
      'Error: boom',
      '    at a (/app/dist/x/a.js:1:1)',
      '    at b (/app/dist/x/b.js:2:2)',
      '    at c (/app/dist/x/c.js:3:3)',
      '    at d (/app/dist/x/d.js:4:4)',
    ].join('\n');
    const b = a.replace('at d (/app/dist/x/d.js:4:4)', 'at zzz (/app/dist/x/zzz.js:9:9)');
    expect(fp(a)).toBe(fp(b)); // 4th frame is not part of the hash
    expect(fp(a, 4)).not.toBe(fp(b, 4));
  });

  it('python: stable across line shifts and install prefixes', () => {
    const t = fixture('python-fastapi-keyerror.txt');
    const shifted = t
      .replace('line 52, in get_order', 'line 97, in get_order')
      .replace(/\/app\/app\//g, '/srv/service/app/');
    // /srv/service/app/... is not a known root, but the last path segments agree
    expect(fp(shifted)).toBe(fp(t));
    expect(fp(t.replace('line 52', 'line 7'))).toBe(fp(t));
  });

  it('differs for a different bug', () => {
    expect(fp(nodeTrace({ fn: 'OrdersController.update' }))).not.toBe(baseline);
    expect(fp(nodeTrace({ type: 'RangeError' }))).not.toBe(baseline);
    expect(fp(nodeTrace({ message: 'something else entirely' }))).not.toBe(baseline);
    expect(
      fp(nodeTrace({}).replace(/orders\.controller/g, 'users.controller')),
    ).not.toBe(baseline);
  });

  it('exposes the recipe so consumers can rely on it', () => {
    const { components, fingerprint } = computeTraceFingerprint(
      parseStackTrace(nodeTrace({})),
    );
    expect(fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(components.version).toBe(FINGERPRINT_VERSION);
    expect(components.errorType).toBe('TypeError');
    expect(components.frames).toEqual([
      'orders/orders.controller#OrdersController.findOne',
      'orders/orders.service#OrdersService.get',
    ]);
    expect(components.frameSource).toBe('app');
  });

  it('falls back to library frames, then to message only', () => {
    const lib = computeTraceFingerprint(
      parseStackTrace('Error: x\n    at f (/app/node_modules/pkg/index.js:1:1)'),
    );
    expect(lib.components.frameSource).toBe('library');
    const none = computeTraceFingerprint(parseStackTrace('Error: x'));
    expect(none.components.frameSource).toBe('none');
    expect(none.fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it('uses the first error in the cause chain that has application frames', () => {
    const t = parseStackTrace(
      'Error: wrapper\n    at w (/app/node_modules/wrap/index.js:1:1)\n[cause]: Error: root\n    at r (/app/dist/db/repo.js:5:5)',
    );
    const { components } = computeTraceFingerprint(t);
    expect(components.frames).toEqual(['db/repo#r']);
  });

  it('normalizes transpiler decorations in function names', () => {
    expect(normalizeFunctionName('async Object.<anonymous>')).toBe('<anon>');
    expect(normalizeFunctionName('new Foo')).toBe('Foo');
    expect(normalizeFunctionName('Layer.handle [as handle_request]')).toBe('Layer.handle');
    expect(normalizeFunctionName('a.b.c.d')).toBe('c.d');
    expect(normalizeFunctionName('t', true)).toBe('<min>');
    expect(normalizeFunctionName('<lambda>')).toBe('<anon>');
  });
});

describe('ErrorGroupingService fingerprints', () => {
  const service = new ErrorGroupingService();
  const entry = (line: string, ts = '1', stream = { app: 'x' }) => ({
    timestamp: ts,
    line,
    stream,
  });
  const pino = (message: string, stack: string) =>
    JSON.stringify({ level: 50, err: { message, stack } });

  it('groups the same bug across releases and flags only truly new ones', () => {
    const before = [
      entry(pino('Order 1 not found', nodeTrace({ type: 'Error', message: 'Order 1 not found', line: 32 }))),
    ];
    const after = [
      // same bug, code above moved 40 lines
      entry(pino('Order 99 not found', nodeTrace({ type: 'Error', message: 'Order 99 not found', line: 72 }))),
      entry(pino('Order 98 not found', nodeTrace({ type: 'Error', message: 'Order 98 not found', line: 72 }))),
      entry(pino('Pool exhausted', nodeTrace({ type: 'Error', message: 'Pool exhausted', fn: 'DbService.acquire' }))),
    ];
    const groups = service.groupErrors(after, before);
    expect(groups).toHaveLength(2);
    const known = groups.find((g) => !g.isNew);
    expect(known?.count).toBe(2);
    expect(groups.find((g) => g.isNew)?.message).toBe('Pool exhausted');
    expect(groups[0].isNew).toBe(true);
    expect(groups[0].fingerprintVersion).toBe(FINGERPRINT_VERSION);
    expect(groups[0].frames?.[0].isApp).toBe(true);
    expect(groups[0].topFrame?.repoPath).toBe('src/orders/orders.controller.js');
  });

  it('reads python tracebacks from JSON logs', () => {
    const line = JSON.stringify({
      levelname: 'ERROR',
      message: 'Unhandled',
      exc_info: fixture('python-fastapi-keyerror.txt'),
    });
    const parsed = service.parseLogEntry(line);
    expect(parsed?.errorType).toBe('KeyError');
    expect(parsed?.topFrame?.function).toBe('get_order');
    expect(parsed?.trace?.language).toBe('python');
  });

  it('re-joins stack traces that the log shipper split into one entry per line', () => {
    const raw = [
      'TypeError: Cannot read properties of null (reading \'notes\')',
      '    at OrdersController.findOne (/app/dist/orders/orders.controller.js:32:35)',
      '    at /app/node_modules/express/lib/router/layer.js:95:5',
      'Error: next independent error',
      '    at Foo.bar (/app/dist/foo.js:1:1)',
    ].map((l, i) => entry(l, String(i)));
    const joined = service.joinMultilineEntries(raw);
    expect(joined).toHaveLength(2);
    expect(joined[0].line.split('\n')).toHaveLength(3);
    const groups = service.groupErrors(raw);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.errorType).sort()).toEqual(['Error', 'TypeError']);
  });

  it('joins python tracebacks including the final exception line, per stream', () => {
    const py = fixture('python-fastapi-keyerror.txt').trimEnd().split('\n');
    const interleaved = [
      ...py.slice(0, 3).map((l, i) => entry(l, `a${i}`, { app: 'a' })),
      entry('some other app line', 'b0', { app: 'b' }),
      ...py.slice(3).map((l, i) => entry(l, `a${i + 3}`, { app: 'a' })),
    ];
    const joined = service.joinMultilineEntries(interleaved);
    const traceback = joined.find((e) => e.line.includes('Traceback'));
    expect(traceback?.line).toContain("KeyError: 'metadata'");
  });

  it('fingerprints by message when there is no stack', () => {
    const a = service.parseLogEntry(JSON.stringify({ level: 50, message: 'TypeError: user 5 is undefined' }));
    const b = service.parseLogEntry(JSON.stringify({ level: 50, message: 'TypeError: user 81 is undefined' }));
    expect(a?.errorType).toBe('TypeError');
    expect(a?.fingerprint).toBe(b?.fingerprint);
  });

  it('ignores non-error log lines', () => {
    expect(service.parseLogEntry(JSON.stringify({ level: 30, message: 'ok' }))).toBeNull();
    expect(service.parseLogEntry('GET /users 200 12ms')).toBeNull();
  });

  it('keeps legacy helpers working', () => {
    const frame = service.extractTopStackFrame(nodeTrace({}));
    expect(frame?.function).toBe('OrdersController.findOne');
    expect(frame?.line).toBe(32);
    const f1 = service.computeFingerprint('User 1 missing', { file: 'a/b.ts', function: 'f' });
    const f2 = service.computeFingerprint('User 2 missing', { file: 'a/b.ts', function: 'f' });
    expect(f1).toBe(f2);
  });
});

describe('noise filtering', () => {
  const service = new ErrorGroupingService();
  const healthLine = JSON.stringify({
    level: 50,
    url: '/healthz',
    statusCode: 503,
    err: { message: 'Redis ping timed out', stack: nodeTrace({ type: 'Error', message: 'Redis ping timed out' }) },
  });
  const disconnectLine = JSON.stringify({
    level: 50,
    err: { message: 'request aborted', stack: 'BadRequestError: request aborted\n    at IncomingMessage.onAborted (/app/node_modules/raw-body/index.js:245:10)' },
  });
  const stripeTimeout = JSON.stringify({
    level: 50,
    err: { message: 'connect ETIMEDOUT 52.1.1.1:443 (api.stripe.com)', stack: nodeTrace({ type: 'Error', message: 'connect ETIMEDOUT api.stripe.com' }) },
  });
  const realBug = JSON.stringify({
    level: 50,
    url: '/orders/3',
    err: { message: 'x', stack: nodeTrace({}) },
  });

  it('ignores health-check errors, client disconnects and third-party timeouts by default', () => {
    const noise = new NoiseFilter();
    expect(noise.match({ rawLine: healthLine })?.id).toBe('health-check');
    expect(noise.match({ rawLine: disconnectLine })?.id).toBe('client-disconnect');
    expect(noise.match({ rawLine: stripeTimeout })?.id).toBe('third-party-timeout');
    expect(noise.match({ rawLine: realBug })).toBeNull();
    expect(noise.match({ rawLine: 'GET /health 500 something' })?.id).toBe('health-check');
    expect(noise.match({ rawLine: 'python: BrokenPipeError: [Errno 32]' })?.id).toBe('client-disconnect');
  });

  it('ignores handled 4xx exceptions but still counts 5xx exceptions', () => {
    const exceptionLine = (statusCode: number, message: string) =>
      JSON.stringify({
        level: 50,
        context: 'ExceptionFilter',
        req: { method: 'GET', url: '/orders/missing' },
        err: { type: 'Object', message, stack: nodeTrace({ type: 'NotFoundException' }) },
        method: 'GET',
        statusCode,
        message: `Unhandled exception: ${message}`,
      });
    const notFound = exceptionLine(404, 'Order missing not found');
    const serverError = exceptionLine(500, 'database connection lost');
    const noise = new NoiseFilter();
    expect(noise.match({ rawLine: notFound })?.id).toBe('handled-client-error');
    expect(noise.match({ rawLine: serverError })).toBeNull();
    expect(new NoiseFilter({ disableDefaults: ['handled-client-error'] }).match({ rawLine: notFound })).toBeNull();
  });
  it('does not treat unrelated timeouts as third-party noise', () => {
    const noise = new NoiseFilter();
    const own = JSON.stringify({ level: 50, err: { message: 'connect ETIMEDOUT 10.0.0.9:5432', stack: 'Error: x' } });
    expect(noise.match({ rawLine: own })).toBeNull();
  });

  it('drops noise from groups and counts it per rule', () => {
    const noise = new NoiseFilter();
    const entries = [healthLine, healthLine, disconnectLine, stripeTimeout, realBug].map((l, i) => ({
      timestamp: String(i),
      line: l,
      stream: {},
    }));
    const result = service.groupErrorsDetailed(entries, [], { noise });
    expect(result.groups).toHaveLength(1);
    expect(result.considered).toBe(1);
    expect(result.ignored).toEqual({
      'health-check': 2,
      'client-disconnect': 1,
      'third-party-timeout': 1,
    });
    // without the filter everything is grouped
    expect(service.groupErrors(entries).length).toBeGreaterThan(1);
  });

  it('noise-only baseline does not make a real error look known', () => {
    const noise = new NoiseFilter();
    const base = [{ timestamp: '1', line: healthLine, stream: {} }];
    const post = [{ timestamp: '2', line: healthLine.replace('/healthz', '/api/x'), stream: {} }];
    const groups = service.groupErrors(post, base, { noise });
    expect(groups[0].isNew).toBe(true);
  });

  it('supports configurable rules, default overrides and disabling', () => {
    const custom = new NoiseFilter({
      rules: [
        { id: 'bot-scanner', messagePattern: 'wp-login', errorTypePattern: '^NotFound' },
        { id: 'legacy-job', framePattern: 'legacy/cron#' },
        { id: 'health-check', enabled: false },
      ],
    });
    expect(custom.match({ message: 'GET /wp-login.php', errorType: 'NotFoundException' })?.id).toBe('bot-scanner');
    expect(custom.match({ message: 'GET /wp-login.php', errorType: 'Error' })).toBeNull();
    expect(custom.match({ frames: [{ file: 'legacy/cron', function: 'run' }] })?.id).toBe('legacy-job');
    expect(custom.match({ rawLine: healthLine })).toBeNull(); // disabled

    const withoutDefaults = new NoiseFilter({ disableDefaults: ['client-disconnect', 'third-party-timeout'] });
    expect(withoutDefaults.match({ rawLine: disconnectLine })).toBeNull();
    expect(withoutDefaults.match({ rawLine: healthLine })?.id).toBe('health-check');

    const hosts = new NoiseFilter({ thirdPartyHosts: ['api.partner.example'] });
    expect(hosts.match({ rawLine: 'ETIMEDOUT calling api.partner.example' })?.id).toBe('third-party-timeout');
    expect(hosts.match({ rawLine: stripeTimeout })).toBeNull();
    expect(new NoiseFilter({ thirdPartyHosts: [] }).rules.map((r) => r.id)).not.toContain('third-party-timeout');
  });

  it('reports invalid patterns instead of throwing', () => {
    const noise = new NoiseFilter({ rules: [{ id: 'broken', messagePattern: '(' }] });
    expect(noise.invalid.map((i) => i.id)).toEqual(['broken']);
    expect(noise.match({ message: 'anything' })).toBeNull();
  });

  it('pushes log-only rules down to LogQL as exclusions', () => {
    const noise = new NoiseFilter({
      rules: [{ id: 'by-type', errorTypePattern: 'Foo' }, { id: 'raw', logPattern: 'cron tick failed' }],
    });
    const ids = noise.logQlExclusions().map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(['health-check', 'client-disconnect', 'raw']));
    expect(ids).not.toContain('by-type');
    const logql = buildNoiseFilters(noise);
    expect(logql).toContain('!~ `(?i)cron tick failed`');
    expect(logql.startsWith('!~')).toBe(true);
  });
});
