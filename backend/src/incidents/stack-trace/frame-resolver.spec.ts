import {
  DEFAULT_PATH_MAPPING,
  mergePathMapping,
  resolveFrameFile,
  validatePathMapping,
} from './frame-resolver';
import { DEFAULT_DETECTOR_CONFIG, validateDetectorConfig } from '../detection/detector-config';

const NEST_REPO = [
  'package.json',
  'src/main.ts',
  'src/orders/orders.controller.ts',
  'src/orders/orders.data.ts',
  'src/users/users.controller.ts',
];

describe('resolveFrameFile: compiled Node output', () => {
  it.each([
    '/app/dist/orders/orders.controller.js',
    '/usr/src/app/dist/orders/orders.controller.js',
    'file:///app/dist/orders/orders.controller.js',
    'src/orders/orders.controller.js', // repoPath form after normalizeRepoPath
  ])('maps %s to src/orders/orders.controller.ts', (file) => {
    expect(resolveFrameFile({ file }, NEST_REPO)).toEqual({
      status: 'matched',
      file: 'src/orders/orders.controller.ts',
      method: 'mapped',
      confidence: 0.95,
      candidates: ['src/orders/orders.controller.ts'],
    });
  });

  it('maps .mjs and .cjs output', () => {
    expect(resolveFrameFile({ file: '/app/build/a/b.mjs' }, ['src/a/b.ts']).file).toBe('src/a/b.ts');
    expect(resolveFrameFile({ file: '/app/out/a/b.cjs' }, ['src/a/b.cts']).file).toBe('src/a/b.cts');
  });

  it('maps Next.js server output to the source root', () => {
    const r = resolveFrameFile({ file: '/app/.next/server/app/orders/page.js' }, ['app/orders/page.tsx', 'README.md']);
    expect(r).toMatchObject({ status: 'matched', file: 'app/orders/page.tsx', method: 'mapped' });
  });

  it('keeps an exact source path printed by node --enable-source-maps', () => {
    const r = resolveFrameFile({ file: '/app/src/orders/orders.controller.ts' }, NEST_REPO);
    expect(r).toMatchObject({ status: 'matched', file: 'src/orders/orders.controller.ts', method: 'exact', confidence: 1 });
  });

  it('uses a resolved source map before the compiled path', () => {
    const r = resolveFrameFile(
      { file: '/app/dist/bundle.js', sourceMapped: { file: 'webpack://app/./src/orders/orders.controller.ts' } },
      NEST_REPO,
    );
    expect(r).toMatchObject({ status: 'matched', file: 'src/orders/orders.controller.ts', method: 'source-map' });
  });

  it('falls back to the compiled path when the source map points outside the repo', () => {
    const r = resolveFrameFile(
      { file: '/app/dist/orders/orders.controller.js', sourceMapped: { file: '/elsewhere/vendor.ts' } },
      NEST_REPO,
    );
    expect(r).toMatchObject({ status: 'matched', file: 'src/orders/orders.controller.ts', method: 'mapped' });
  });

  it('matches monorepo packages by suffix', () => {
    const r = resolveFrameFile(
      { file: '/app/dist/orders/orders.controller.js' },
      ['services/api/src/orders/orders.controller.ts', 'services/web/src/app.ts'],
    );
    expect(r).toMatchObject({ status: 'matched', file: 'services/api/src/orders/orders.controller.ts', method: 'suffix' });
  });
});

describe('resolveFrameFile: ambiguity is reported, not guessed', () => {
  it('two source dirs that both fit', () => {
    const r = resolveFrameFile(
      { file: '/app/dist/orders/orders.controller.js' },
      ['src/orders/orders.controller.ts', 'orders/orders.controller.ts'],
    );
    expect(r).toEqual({
      status: 'ambiguous',
      file: null,
      method: null,
      confidence: 0,
      candidates: ['orders/orders.controller.ts', 'src/orders/orders.controller.ts'],
    });
  });

  it('a .ts and a .js source next to each other', () => {
    const r = resolveFrameFile({ file: '/app/dist/a.js' }, ['src/a.ts', 'src/a.js']);
    expect(r.status).toBe('ambiguous');
    expect(r.candidates).toEqual(['src/a.js', 'src/a.ts']);
  });

  it('equal suffix matches in two packages', () => {
    const r = resolveFrameFile(
      { file: '/srv/x/orders/orders.controller.js' },
      ['a/orders/orders.controller.ts', 'b/orders/orders.controller.ts'],
    );
    expect(r).toMatchObject({ status: 'ambiguous', candidates: ['a/orders/orders.controller.ts', 'b/orders/orders.controller.ts'] });
  });

  it('a file name that exists twice', () => {
    const r = resolveFrameFile({ file: 'orders.controller.js' }, ['a/orders.controller.ts', 'b/orders.controller.ts']);
    expect(r.status).toBe('ambiguous');
  });

  it('unique basename and no match', () => {
    expect(resolveFrameFile({ file: 'orders.controller.js' }, ['x/orders.controller.ts'])).toMatchObject({
      status: 'matched',
      method: 'basename',
      confidence: 0.6,
    });
    expect(resolveFrameFile({ file: '/app/dist/zzz.js' }, NEST_REPO).status).toBe('unmatched');
    expect(resolveFrameFile({ file: '', isNative: true }, NEST_REPO).status).toBe('unmatched');
  });
});

describe('resolveFrameFile: Python', () => {
  const PY_REPO = ['app/routes/orders.py', 'app/routes/users.py', 'requirements.txt'];

  it('matches an app path inside the container', () => {
    expect(resolveFrameFile({ file: '/app/app/routes/orders.py' }, PY_REPO)).toMatchObject({
      status: 'matched',
      file: 'app/routes/orders.py',
      method: 'exact',
    });
  });

  it.each([
    '/usr/local/lib/python3.12/site-packages/myapp/routes/orders.py',
    '/app/.venv/lib/python3.11/site-packages/myapp/routes/orders.py',
    '/opt/venv/lib/python3.12/site-packages/myapp/routes/__pycache__/orders.cpython-312.pyc',
    'C:\\venvs\\svc\\Lib\\site-packages\\myapp\\routes\\orders.py',
  ])('strips site-packages / virtualenv prefixes: %s', (file) => {
    const r = resolveFrameFile({ file }, ['src/myapp/routes/orders.py', 'src/myapp/routes/users.py']);
    expect(r).toMatchObject({ status: 'matched', file: 'src/myapp/routes/orders.py', method: 'python-package' });
  });

  it('package-relative ambiguity is reported', () => {
    const r = resolveFrameFile(
      { file: '/usr/lib/python3/dist-packages/myapp/x.py' },
      ['myapp/x.py', 'src/myapp/x.py'],
    );
    expect(r).toMatchObject({ status: 'ambiguous', candidates: ['myapp/x.py', 'src/myapp/x.py'] });
  });
});

describe('path mapping configuration', () => {
  it('per-project output dirs and roots extend the defaults', () => {
    const cfg = mergePathMapping({ outputDirs: { compiled: ['source'] } }, ['/srv/myapp/current/']);
    expect(cfg.outputDirs.dist).toEqual(DEFAULT_PATH_MAPPING.outputDirs.dist);
    expect(resolveFrameFile({ file: '/srv/myapp/current/compiled/a/b.js' }, ['source/a/b.ts'], cfg)).toMatchObject({
      status: 'matched',
      file: 'source/a/b.ts',
      method: 'mapped',
    });
  });

  it('a project can turn a mapping off', () => {
    const cfg = mergePathMapping({ outputDirs: { lib: [] } });
    // lib/x.js no longer maps to src/x.ts, but the .js -> .ts swap still applies in place
    expect(resolveFrameFile({ file: '/app/lib/x.js' }, ['src/x.ts'], cfg).method).not.toBe('mapped');
  });

  it('invalid mappings are rejected by detector-config validation', () => {
    expect(validatePathMapping({ extensions: { js: ['ts'] } as never })).toHaveLength(1);
    expect(validatePathMapping({ outputDirs: { dist: 'src' as never } })).toHaveLength(1);
    const cfg = { ...DEFAULT_DETECTOR_CONFIG, parser: { pathMapping: { pythonSourceRoots: 'src' as never } } };
    expect(validateDetectorConfig(cfg).join(' ')).toContain('parser.pathMapping.pythonSourceRoots');
    expect(validateDetectorConfig(DEFAULT_DETECTOR_CONFIG)).toEqual([]);
  });
});
