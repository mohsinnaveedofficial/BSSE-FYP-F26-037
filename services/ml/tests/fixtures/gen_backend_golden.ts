/**
 * Generates tests/fixtures/backend_golden.json from the backend TypeScript
 * implementation, so the Python port in opsintel_ml/evidence.py can be checked
 * for parity. Re-run after changing the backend fingerprint or parser
 * (PowerShell; the overrides are needed because the backend tsconfig uses
 * nodenext, which ts-node cannot apply to a file outside the project):
 *
 *   cd backend
 *   $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node10","resolvePackageJsonExports":false}'
 *   npx ts-node --transpile-only -P tsconfig.json ../services/ml/tests/fixtures/gen_backend_golden.ts
 */
import { writeFileSync } from 'fs';
import { join } from 'path';
import { ErrorGroupingService } from '../../../../backend/src/incidents/analyzer/error-grouping.service';
import { normalizeMessage } from '../../../../backend/src/incidents/fingerprint/message-normalizer';
import {
  matchFrameToFiles,
  parseStackTrace,
} from '../../../../backend/src/incidents/stack-trace/stack-trace-parser';
import {
  PathMappingConfig,
  mergePathMapping,
  resolveFrameFile,
} from '../../../../backend/src/incidents/stack-trace/frame-resolver';

const messages = [
  "Cannot read properties of null (reading 'notes')",
  'Order o4 at 2026-12-03T08:28:06Z took 5000ms from http://db:5432/x?y=1',
  'User u-missing not found',
  'Unhandled exception: Order missing not found',
  'connect ECONNREFUSED 10.0.0.12:5432',
  'request 3f9a2c1b9d failed for 550e8400-e29b-41d4-a716-446655440000',
  'file /usr/src/app/dist/main.js missing, mail bob@example.com',
  'deadbeef cafe 0x1f 12.5mb 80%',
];

const nodeStack = [
  "TypeError: Cannot read properties of null (reading 'notes')",
  '    at OrdersController.findOne (/app/src/orders/orders.controller.ts:30:52)',
  '    at /app/node_modules/@nestjs/core/router/router-execution-context.js:38:29',
  '    at async Promise.all (index 0)',
  '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
].join('\n');

const nodeDistStack = [
  'Error: Order cache store unavailable',
  '    at OrdersController.list (/usr/src/app/dist/orders/orders.controller.js:21:15)',
  '    at Object.<anonymous> (/usr/src/app/dist/main.js:4:1)',
].join('\n');

const pythonStack = [
  'Traceback (most recent call last):',
  '  File "/usr/local/lib/python3.12/site-packages/starlette/routing.py", line 74, in app',
  '    response = await func(request)',
  '  File "/app/app/routes/orders.py", line 22, in get_order',
  "    return order['metadata']['notes']",
  "TypeError: 'NoneType' object is not subscriptable",
].join('\n');

const logLines = [
  "Unhandled exception: Cannot read properties of null (reading 'notes')",
  'Unhandled exception: Order missing not found',
  JSON.stringify({ level: 50, msg: 'boom', err: { message: "Cannot read properties of null (reading 'notes')", stack: nodeStack } }),
  JSON.stringify({ level: 50, msg: 'x', err: { message: 'Order cache store unavailable', stack: nodeDistStack } }),
  JSON.stringify({ levelname: 'ERROR', message: "'NoneType' object is not subscriptable", exc_info: pythonStack }),
];

const svc = new ErrorGroupingService();

const frameView = (stack: string) =>
  parseStackTrace(stack).frames.map((f) => ({
    file: f.file,
    function: f.function,
    line: f.line ?? null,
    isApp: f.isApp,
    isNative: f.isNative,
    repoPath: f.repoPath ?? null,
  }));

const matchCases = [
  { frame: '/app/src/orders/orders.controller.ts', files: ['src/orders/orders.controller.ts', 'src/users/users.controller.ts'] },
  { frame: '/usr/src/app/dist/orders/orders.controller.js', files: ['src/orders/orders.controller.ts'] },
  { frame: '/srv/x/orders/orders.controller.ts', files: ['src/orders/orders.controller.ts', 'other/orders/orders.controller.ts'] },
  { frame: '/elsewhere/deep/thing/orders.controller.ts', files: ['src/orders/orders.controller.ts'] },
  { frame: '/elsewhere/deep/thing/orders.controller.ts', files: ['a/orders.controller.ts', 'b/orders.controller.ts'] },
  { frame: '/app/app/routes/orders.py', files: ['app/routes/orders.py', 'app/routes/users.py'] },
];

const NEST = ['package.json', 'src/main.ts', 'src/orders/orders.controller.ts', 'src/users/users.controller.ts'];
const PY = ['app/routes/orders.py', 'app/routes/users.py', 'requirements.txt'];
const resolveCases: Array<{
  file: string;
  sourceFile?: string;
  repo: string[];
  mapping?: Partial<PathMappingConfig>;
  buildPrefixes?: string[];
}> = [
    { file: '/app/dist/orders/orders.controller.js', repo: NEST },
    { file: 'src/orders/orders.controller.js', repo: NEST },
    { file: '/usr/src/app/dist/users/users.controller.js', repo: NEST },
    { file: 'file:///app/dist/orders/orders.controller.js', repo: NEST },
    { file: '/app/src/orders/orders.controller.ts', repo: NEST },
    { file: '/app/build/a/b.mjs', repo: ['src/a/b.ts'] },
    { file: '/app/out/a/b.cjs', repo: ['src/a/b.cts'] },
    { file: '/app/.next/server/app/orders/page.js', repo: ['app/orders/page.tsx', 'README.md'] },
    { file: '/app/dist/bundle.js', sourceFile: 'webpack://app/./src/orders/orders.controller.ts', repo: NEST },
    { file: '/app/dist/orders/orders.controller.js', sourceFile: '/elsewhere/vendor.ts', repo: NEST },
    { file: '/app/dist/orders/orders.controller.js', repo: ['services/api/src/orders/orders.controller.ts', 'services/web/src/app.ts'] },
    { file: '/app/dist/orders/orders.controller.js', repo: ['src/orders/orders.controller.ts', 'orders/orders.controller.ts'] },
    { file: '/app/dist/a.js', repo: ['src/a.ts', 'src/a.js'] },
    { file: '/srv/x/orders/orders.controller.js', repo: ['a/orders/orders.controller.ts', 'b/orders/orders.controller.ts'] },
    { file: 'orders.controller.js', repo: ['a/orders.controller.ts', 'b/orders.controller.ts'] },
    { file: 'orders.controller.js', repo: ['x/orders.controller.ts'] },
    { file: '/app/dist/zzz.js', repo: NEST },
    { file: '/app/app/routes/orders.py', repo: PY },
    { file: '/usr/local/lib/python3.12/site-packages/myapp/routes/orders.py', repo: ['src/myapp/routes/orders.py'] },
    { file: '/app/.venv/lib/python3.11/site-packages/myapp/routes/orders.py', repo: ['src/myapp/routes/orders.py'] },
    { file: '/opt/venv/lib/python3.12/site-packages/myapp/routes/__pycache__/orders.cpython-312.pyc', repo: ['src/myapp/routes/orders.py'] },
    { file: 'C:\\venvs\\svc\\Lib\\site-packages\\myapp\\routes\\orders.py', repo: ['src/myapp/routes/orders.py'] },
    { file: '/usr/lib/python3/dist-packages/myapp/x.py', repo: ['myapp/x.py', 'src/myapp/x.py'] },
    { file: '/srv/myapp/current/compiled/a/b.js', repo: ['source/a/b.ts'], mapping: { outputDirs: { compiled: ['source'] } }, buildPrefixes: ['/srv/myapp/current/'] },
    { file: '/app/lib/x.js', repo: ['src/x.ts'], mapping: { outputDirs: { lib: [] } } },
  ];

const golden = {
  resolveFrameFile: resolveCases.map((c) => ({
    ...c,
    result: resolveFrameFile(
      { file: c.file, sourceMapped: c.sourceFile ? { file: c.sourceFile } : null },
      c.repo,
      mergePathMapping(c.mapping, c.buildPrefixes),
    ),
  })),
  normalizeMessage: messages.map((m) => ({ input: m, output: normalizeMessage(m) })),
  parseLogEntry: logLines.map((line) => {
    const p = svc.parseLogEntry(line);
    return {
      input: line,
      message: p?.message ?? null,
      errorType: p?.errorType ?? null,
      fingerprint: p?.fingerprint ?? null,
      topFrame: p?.topFrame
        ? { file: p.topFrame.file, function: p.topFrame.function, line: p.topFrame.line ?? null }
        : null,
    };
  }),
  frames: [
    { input: nodeStack, frames: frameView(nodeStack) },
    { input: nodeDistStack, frames: frameView(nodeDistStack) },
    { input: pythonStack, frames: frameView(pythonStack) },
  ],
  matchFrameToFiles: matchCases.map((c) => ({
    frame: c.frame,
    files: c.files,
    matches: matchFrameToFiles({ file: c.frame, isNative: false }, c.files),
  })),
};

writeFileSync(
  join(__dirname, 'backend_golden.json'),
  JSON.stringify(golden, null, 2) + '\n',
  'utf8',
);
console.log('wrote backend_golden.json');
