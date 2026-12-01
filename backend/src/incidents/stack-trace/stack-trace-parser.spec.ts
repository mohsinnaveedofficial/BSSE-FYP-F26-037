import { readFileSync } from 'fs';
import { join } from 'path';
import {
  SourceMapResolver,
  detectTraceLanguage,
  flattenChain,
  mapFramesToRepo,
  matchFrameToFiles,
  normalizeRepoPath,
  parseNodeStackTrace,
  parsePythonStackTrace,
  parseStackTrace,
} from './stack-trace-parser';

const fixture = (name: string): string =>
  readFileSync(join(__dirname, '__fixtures__', name), 'utf8');

describe('Node.js stack trace parser', () => {
  it('parses a NestJS null dereference and classifies library frames', () => {
    const t = parseNodeStackTrace(fixture('node-nest-null-deref.txt'));
    expect(t.language).toBe('node');
    expect(t.errorType).toBe('TypeError');
    expect(t.message).toBe("Cannot read properties of null (reading 'notes')");
    expect(t.malformed).toBe(false);
    expect(t.truncated).toBe(false);

    const top = t.frames[0];
    expect(top.function).toBe('OrdersController.findOne');
    expect(top.line).toBe(32);
    expect(top.column).toBe(35);
    expect(top.isApp).toBe(true);
    // /app/dist/orders/orders.controller.js -> src/orders/orders.controller.js
    expect(top.repoPath).toBe('src/orders/orders.controller.js');

    const libs = t.frames.filter((f) => !f.isApp);
    expect(libs.length).toBe(t.frames.length - 1);
    expect(t.frames.every((f) => f.raw.length > 0)).toBe(true);
  });

  it('keeps frame order innermost first and handles "[as alias]" names', () => {
    const t = parseNodeStackTrace(fixture('node-nest-null-deref.txt'));
    const layer = t.frames.find((f) => f.function.startsWith('Layer.handle'));
    expect(layer?.function).toBe('Layer.handle [as handle_request]');
    expect(t.frames.indexOf(layer!)).toBeGreaterThan(0);
  });

  it('parses async frames and a [cause] chain', () => {
    const t = parseNodeStackTrace(fixture('node-async-cause-chain.txt'));
    expect(t.errorType).toBe('Error');
    expect(t.message).toContain('Failed to load order');
    const asyncFrames = t.frames.filter((f) => f.isAsync);
    expect(asyncFrames.length).toBeGreaterThanOrEqual(3);
    expect(asyncFrames[0].function).toBe('Promise.all');
    expect(asyncFrames[0].file).toBe('');
    expect(asyncFrames[0].isNative).toBe(true);
    expect(t.frames[0].repoPath).toBe('src/orders/orders.service.js');

    expect(t.cause).toBeDefined();
    expect(t.causeKind).toBe('cause');
    expect(t.cause?.message).toBe('connect ECONNREFUSED 10.0.3.12:5432');
    expect(t.cause?.frames[0].function).toContain('TCPConnectWrap.afterConnect');
    expect(t.cause?.frames[0].isApp).toBe(false);
    expect(flattenChain(t)).toHaveLength(2);
  });

  it('parses "Caused by:" chains', () => {
    const t = parseNodeStackTrace(fixture('node-caused-by.txt'));
    expect(t.errorType).toBe('WrappedError');
    expect(t.cause?.errorType).toBe('TimeoutError');
    expect(t.cause?.message).toContain('Timeout of 5000ms exceeded');
    expect(t.cause?.frames[0].isApp).toBe(false);
  });

  it('parses Windows paths, file:// URLs, new-frames and node: internals', () => {
    const t = parseNodeStackTrace(fixture('node-windows-esm.txt'));
    expect(t.errorType).toBe('ReferenceError');
    expect(t.frames[0].repoPath).toBe('src/config/settings.ts');
    expect(t.frames[0].line).toBe(14);
    expect(t.frames[1].function).toBe('new SettingsService');
    expect(t.frames[1].repoPath).toBe('src/config/settings.service.ts');
    const internal = t.frames.find((f) => f.file.startsWith('node:internal/modules/cjs'));
    expect(internal?.isApp).toBe(false);
    expect(internal?.isNative).toBe(true);
  });

  it('flags minified bundles', () => {
    const t = parseNodeStackTrace(fixture('node-minified-bundle.txt'));
    expect(t.frames[0].minified).toBe(true);
    expect(t.frames[0].column).toBe(48213);
    expect(t.frames[0].repoPath).toBe('static/js/main.3f9a2c1b.js');
  });

  it('keeps multi-line messages', () => {
    const t = parseNodeStackTrace(fixture('node-multiline-message.txt'));
    expect(t.errorType).toBe('PrismaClientKnownRequestError');
    expect(t.message).toContain('Invalid `prisma.order.findUnique()` invocation');
    expect(t.message).toContain('Unique constraint failed on the fields');
    expect(t.message.split('\n').length).toBeGreaterThan(3);
    expect(t.frames[1].function).toBe('OrdersRepository.findById');
    expect(t.frames[1].isAsync).toBe(true);
  });

  it('handles error codes, eval frames and webpack URLs', () => {
    const t = parseNodeStackTrace(fixture('node-eval-webpack.txt'));
    expect(t.errorType).toBe('TypeError');
    expect(t.errorCode).toBe('ERR_INVALID_ARG_TYPE');
    expect(t.frames[1].repoPath).toBe('src/server/assets.ts');
    // eval frame resolves to its origin file
    expect(t.frames[2].repoPath).toBe('src/server/render.ts');
    expect(t.frames[3].repoPath).toBe('src/server/render.ts');
  });

  it('drops the cut-off frame of a truncated trace and flags it', () => {
    const t = parseNodeStackTrace(fixture('node-truncated.txt'));
    expect(t.truncated).toBe(true);
    expect(t.errorType).toBe('Error');
    expect(t.message).toBe('Request failed with status code 502');
    expect(t.frames).toHaveLength(3);
    expect(t.frames[2].function).toBe('PaymentsClient.charge');
    expect(t.warnings).toContain('partial-final-frame-dropped');
  });

  it('returns a malformed result instead of throwing on garbage', () => {
    const t = parseStackTrace(fixture('node-malformed.txt'), { language: 'node' });
    expect(t.frames).toHaveLength(0);
    expect(t.malformed).toBe(true);
  });

  it('never throws on empty or non-string input', () => {
    expect(parseStackTrace('').malformed).toBe(true);
    expect(parseStackTrace('   \n  ').malformed).toBe(true);
    expect(parseStackTrace(undefined as unknown as string).malformed).toBe(true);
  });

  it('accepts double-escaped newlines found in some JSON logs', () => {
    const t = parseStackTrace(
      'TypeError: x is not a function\\n    at Foo.bar (/app/src/foo.ts:3:4)\\n    at /app/src/main.ts:9:1',
    );
    expect(t.frames).toHaveLength(2);
    expect(t.frames[0].function).toBe('Foo.bar');
  });

  it('strips ANSI colour codes', () => {
    const t = parseStackTrace(
      '\u001b[31mError: boom\u001b[0m\n    at run (/app/src/a.ts:1:1)',
    );
    expect(t.message).toBe('boom');
  });

  it('honours custom library patterns', () => {
    const t = parseNodeStackTrace(
      'Error: x\n    at a (/app/src/shared-kit/util.ts:1:1)\n    at b (/app/src/orders/o.ts:2:2)',
      { libraryPatterns: ['shared-kit'] },
    );
    expect(t.frames[0].isApp).toBe(false);
    expect(t.frames[1].isApp).toBe(true);
  });
});

describe('Python traceback parser', () => {
  it('parses a FastAPI KeyError and reverses frames to innermost-first', () => {
    const t = parsePythonStackTrace(fixture('python-fastapi-keyerror.txt'));
    expect(t.language).toBe('python');
    expect(t.errorType).toBe('KeyError');
    expect(t.message).toBe("'metadata'");
    expect(t.frames[0].function).toBe('get_order');
    expect(t.frames[0].file).toBe('/app/app/orders/routes.py');
    expect(t.frames[0].line).toBe(52);
    expect(t.frames[0].isApp).toBe(true);
    expect(t.frames[0].repoPath).toBe('app/orders/routes.py');
    expect(t.frames[t.frames.length - 1].function).toBe('run_asgi');
    expect(t.frames.filter((f) => f.isApp)).toHaveLength(1);
  });

  it('parses direct-cause and context chains, primary error last', () => {
    const t = parsePythonStackTrace(fixture('python-chained-cause.txt'));
    expect(t.errorType).toBe('fastapi.exceptions.HTTPException');
    expect(t.message).toBe('502: upstream');
    expect(t.frames[0].function).toBe('load_order');
    expect(t.causeKind).toBe('context');

    const repoError = t.cause!;
    expect(repoError.errorType).toBe('app.db.errors.RepositoryError');
    expect(repoError.causeKind).toBe('cause');

    const root = repoError.cause!;
    expect(root.errorType).toBe('psycopg2.OperationalError');
    expect(root.frames[0].function).toBe('execute');
    expect(root.frames[0].isApp).toBe(false);
    expect(flattenChain(t)).toHaveLength(3);
  });

  it('skips caret lines and flags frames containing await as async', () => {
    const t = parsePythonStackTrace(fixture('python-async-311-carets.txt'));
    expect(t.errorType).toBe('httpx.ReadTimeout');
    expect(t.message).toBe('timed out');
    expect(t.frames).toHaveLength(3);
    const charge = t.frames.find((f) => f.function === 'charge');
    expect(charge?.isAsync).toBe(true);
    expect(charge?.isApp).toBe(true);
    expect(t.frames.find((f) => f.file.includes('asyncio'))?.isApp).toBe(false);
  });

  it('keeps multi-line exception messages', () => {
    const t = parsePythonStackTrace(fixture('python-multiline-message.txt'));
    expect(t.errorType).toBe('psycopg2.errors.UniqueViolation');
    expect(t.message).toContain('duplicate key value violates unique constraint');
    expect(t.message).toContain('DETAIL:');
    expect(t.message).toContain('CONTEXT:');
  });

  it('marks a truncated traceback and drops the partial frame', () => {
    const t = parsePythonStackTrace(fixture('python-truncated.txt'));
    expect(t.truncated).toBe(true);
    expect(t.errorType).toBe('Unknown');
    expect(t.malformed).toBe(false);
    expect(t.frames).toHaveLength(2);
    expect(t.frames[0].function).toBe('load_order');
    expect(t.warnings).toContain('missing-exception-line');
  });

  it('ignores a log prefix before the traceback', () => {
    const t = parsePythonStackTrace(fixture('python-log-prefix.txt'));
    expect(t.errorType).toBe('AttributeError');
    expect(t.message).toBe("'NoneType' object has no attribute 'notes'");
    expect(t.frames[0].function).toBe('get_order');
  });

  it('parses an exception group with the first sub-exception as cause', () => {
    const t = parsePythonStackTrace(fixture('python-exception-group.txt'));
    expect(t.errorType).toBe('ExceptionGroup');
    expect(t.message).toContain('unhandled errors in a TaskGroup');
    expect(t.frames[0].function).toBe('run_all');
    expect(t.cause?.errorType).toBe('ConnectionResetError');
    expect(t.causeKind).toBe('aggregate');
    expect(t.cause?.frames[0].function).toBe('send');
    expect(t.warnings).toContain('exception-group-more-subexceptions');
  });

  it('returns malformed for text without a traceback', () => {
    const t = parsePythonStackTrace(fixture('python-malformed.txt'));
    expect(t.malformed).toBe(true);
    expect(t.frames).toHaveLength(0);
  });
});

describe('language detection', () => {
  it('distinguishes the formats', () => {
    expect(detectTraceLanguage(fixture('python-fastapi-keyerror.txt'))).toBe('python');
    expect(detectTraceLanguage(fixture('node-nest-null-deref.txt'))).toBe('node');
    expect(detectTraceLanguage('plain text')).toBe('unknown');
    expect(parseStackTrace('plain text').malformed).toBe(true);
  });
});

describe('repository path mapping', () => {
  it.each([
    ['/app/dist/orders/orders.controller.js', 'src/orders/orders.controller.js'],
    ['/usr/src/app/build/orders/x.js', 'src/orders/x.js'],
    ['file:///home/node/app/dist/a/b.mjs', 'src/a/b.mjs'],
    ['D:\\work\\proj\\src\\orders\\o.ts', 'src/orders/o.ts'],
    ['webpack-internal:///./src/server/assets.ts', 'src/server/assets.ts'],
    ['webpack://my-app/./src/lib/util.ts?abc', 'src/lib/util.ts'],
    ['/app/app/orders/routes.py', 'app/orders/routes.py'],
    ['/opt/service/lib/handlers/x.js', 'src/handlers/x.js'],
    ['../src/a.ts', 'src/a.ts'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeRepoPath(input)).toBe(expected);
  });

  it('strips custom build prefixes', () => {
    expect(
      normalizeRepoPath('/srv/myapp/current/orders/o.js', {
        buildPrefixes: ['/srv/myapp/current/'],
      }),
    ).toBe('orders/o.js');
  });

  it('matches a built frame to files in a commit diff', () => {
    const frame = parseNodeStackTrace(fixture('node-nest-null-deref.txt')).frames[0];
    const diff = [
      'README.md',
      'src/orders/orders.controller.ts',
      'src/users/users.controller.ts',
    ];
    const matches = matchFrameToFiles(frame, diff);
    expect(matches[0]).toEqual({
      file: 'src/orders/orders.controller.ts',
      confidence: 1,
      method: 'exact',
    });
    expect(matches).toHaveLength(1);
  });

  it('matches by suffix when the repo is a monorepo package', () => {
    const frame = parseNodeStackTrace(fixture('node-nest-null-deref.txt')).frames[0];
    const matches = matchFrameToFiles(frame, [
      'services/api/src/orders/orders.controller.ts',
    ]);
    expect(matches[0].method).toBe('suffix');
    expect(matches[0].confidence).toBeGreaterThan(0.8);
  });

  it('falls back to basename and marks ambiguity with lower confidence', () => {
    const frame = {
      file: '/app/dist/zzz/orders.controller.js',
      repoPath: undefined,
      isNative: false,
    };
    const unique = matchFrameToFiles(frame, ['a/b/orders.controller.ts']);
    expect(unique[0]).toMatchObject({ method: 'basename', confidence: 0.6 });
    const ambiguous = matchFrameToFiles(frame, [
      'a/b/orders.controller.ts',
      'c/d/orders.controller.ts',
    ]);
    expect(ambiguous).toHaveLength(2);
    expect(ambiguous[0].confidence).toBe(0.35);
  });

  it('returns no match for native frames and unrelated files', () => {
    expect(
      matchFrameToFiles({ file: '', isNative: true, repoPath: undefined }, ['a.ts']),
    ).toEqual([]);
    expect(
      matchFrameToFiles({ file: '/app/src/x/y.ts', isNative: false }, ['docs/readme.md']),
    ).toEqual([]);
  });

  it('maps python frames to repo files', () => {
    const frame = parsePythonStackTrace(fixture('python-fastapi-keyerror.txt')).frames[0];
    const m = matchFrameToFiles(frame, ['app/orders/routes.py', 'app/users/routes.py']);
    expect(m[0]).toMatchObject({ file: 'app/orders/routes.py', method: 'exact' });
  });
});

describe('source map resolution', () => {
  // One generated line whose first segment maps to src/orders/orders.controller.ts 11:5
  const map = {
    version: 3,
    file: 'orders.controller.js',
    sources: ['../src/orders/orders.controller.ts'],
    names: ['findOne'],
    // generated col 0 -> source 0, line 10 (0-based), col 4, name 0
    mappings: 'AAUIA',
  };

  it('maps a transpiled frame back to its TypeScript origin', () => {
    const resolver = new SourceMapResolver();
    resolver.register('/app/dist/orders/orders.controller.js', map);
    expect(resolver.has('orders.controller.js')).toBe(true);

    const frames = mapFramesToRepo(
      [
        {
          file: '/app/dist/orders/orders.controller.js',
          function: 'OrdersController.findOne',
          line: 1,
          column: 1,
          isApp: true,
          isAsync: false,
          isNative: false,
          minified: false,
          raw: '',
        },
      ],
      { sourceMaps: resolver },
    );
    expect(frames[0].sourceMapped).toMatchObject({
      file: '../src/orders/orders.controller.ts',
      line: 11,
      column: 5,
      name: 'findOne',
    });
    expect(frames[0].repoPath).toBe('src/orders/orders.controller.ts');
  });

  it('falls back to prefix mapping when no map is registered', () => {
    const frames = mapFramesToRepo(
      [
        {
          file: '/app/dist/a/b.js',
          function: 'f',
          line: 1,
          column: 1,
          isApp: true,
          isAsync: false,
          isNative: false,
          minified: false,
          raw: '',
        },
      ],
      { sourceMaps: new SourceMapResolver() },
    );
    expect(frames[0].repoPath).toBe('src/a/b.js');
    expect(frames[0].sourceMapped).toBeUndefined();
  });
});
