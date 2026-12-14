import { isSafeRelativePath, isTestFilePath, knownPackagesFrom, parseUnifiedDiff, PatchPolicy, validatePatch } from './patch-validator';

/** A one-hunk diff that replaces `before` with `after` in `path`. */
function modify(path: string, before: string[], after: string[]): string {
  return [
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${before.length} +1,${after.length} @@`,
    ...before.map((l) => `-${l}`),
    ...after.map((l) => `+${l}`),
    '',
  ].join('\n');
}

function createFile(path: string, lines: string[]): string {
  return [`--- /dev/null`, `+++ b/${path}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`), ''].join('\n');
}

const ORIGIN = 'export function findOne(id: string) {\n  return store.get(id);\n}\n';
const ORIGINALS = new Map([['src/orders.controller.ts', ORIGIN]]);

function policy(overrides: Partial<PatchPolicy> = {}): PatchPolicy {
  return {
    maxFiles: 3,
    maxChangedLines: 80,
    maxPatchChars: 40_000,
    allowedPaths: new Set(['src/orders.controller.ts', 'src/orders.controller.spec.ts']),
    regressionPath: null,
    knownPackages: new Set(['lodash', '@nestjs/common']),
    ...overrides,
  };
}

describe('parseUnifiedDiff', () => {
  it('reads the file, the added and removed lines, and the hunk lengths', () => {
    const parsed = parseUnifiedDiff(modify('src/a.ts', ['const x = 1;'], ['const x = 2;', 'const y = 3;']));
    expect(parsed.error).toBeNull();
    expect(parsed.files).toEqual([
      expect.objectContaining({
        path: 'src/a.ts',
        isNew: false,
        isDeleted: false,
        isRename: false,
        removed: ['const x = 1;'],
        added: ['const x = 2;', 'const y = 3;'],
      }),
    ]);
  });

  it('flags new files, deletions and renames', () => {
    const created = parseUnifiedDiff(createFile('src/new.spec.ts', ['it()']));
    expect(created.files[0]).toMatchObject({ isNew: true, path: 'src/new.spec.ts' });
    const deleted = parseUnifiedDiff('--- a/src/x.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-gone\n');
    expect(deleted.files[0]).toMatchObject({ isDeleted: true, path: 'src/x.ts' });
    const renamed = parseUnifiedDiff('--- a/src/old.ts\n+++ b/src/new.ts\n@@ -1 +1 @@\n-a\n+a\n');
    expect(renamed.files[0]).toMatchObject({ isRename: true });
  });

  it('marks binary diffs', () => {
    expect(parseUnifiedDiff('--- a/logo.png\n+++ b/logo.png\nBinary files a/logo.png and b/logo.png differ\n').files[0].binary).toBe(true);
  });

  it('refuses a truncated or malformed diff', () => {
    expect(parseUnifiedDiff('--- a/x.ts\n+++ b/x.ts\n@@ -1,3 +1,3 @@\n-a\n').error).toMatch(/ends before its declared length/);
    expect(parseUnifiedDiff('--- a/x.ts\n+++ b/x.ts\n@@ bogus @@\n').error).toMatch(/bad hunk header/);
    expect(parseUnifiedDiff('--- a/x.ts\nnot a header\n').error).toMatch(/not followed by a "\+\+\+"/);
    expect(parseUnifiedDiff('just prose').error).toMatch(/no file changes/);
  });

  it('does not count "\\ No newline" markers toward hunk length', () => {
    const text = '--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n';
    expect(parseUnifiedDiff(text)).toMatchObject({ error: null });
  });
});

describe('validatePatch: accepted changes', () => {
  it('accepts a small change to an allowed file', () => {
    const diff = modify('src/orders.controller.ts', ['  return store.get(id);'], ['  return store.get(id) ?? null;']);
    const result = validatePatch(diff, policy(), ORIGINALS);
    expect(result.errors).toEqual([]);
    expect(result.changedLines).toBe(2);
    expect(result.files).toEqual([{ path: 'src/orders.controller.ts', added: 1, removed: 1, isNew: false }]);
  });

  it('accepts a new regression test file when it is the declared path', () => {
    const diff = [
      modify('src/orders.controller.ts', ['  return store.get(id);'], ['  return store.get(id) ?? null;']),
      createFile('src/orders.controller.spec.ts', ["it('handles a missing order', () => {});"]),
    ].join('');
    const result = validatePatch(diff, policy({ regressionPath: 'src/orders.controller.spec.ts' }), ORIGINALS);
    expect(result.errors).toEqual([]);
  });
});

describe('validatePatch: rejections', () => {
  const allowedDiff = modify('src/orders.controller.ts', ['  return store.get(id);'], ['  return store.get(id) ?? null;']);

  it.each([
    ['.github/workflows/ci.yml', 'CI and repository automation'],
    ['Dockerfile', 'container build file'],
    ['Dockerfile.opsintel', 'container build file'],
    ['package.json', 'dependency manifest'],
    ['requirements.txt', 'dependency manifest'],
    ['package-lock.json', 'lockfile'],
    ['pnpm-lock.yaml', 'lockfile'],
    ['.env', 'environment file'],
    ['config/secrets.json', 'secrets file'],
    ['certs/server.pem', 'key material'],
    ['src/observability/index.ts', 'OpsIntel-generated observability module'],
    ['nest-cli.json', 'build, lint or test configuration'],
    ['jest.config.js', 'build, lint or test configuration'],
  ])('rejects a change to %s (%s)', (path, reason) => {
    const diff = modify(path, ['x'], ['y']);
    const errors = validatePatch(diff, policy({ allowedPaths: new Set([path]) }), new Map([[path, 'x']])).errors;
    expect(errors.join(' | ')).toContain(reason);
  });

  it('rejects a file that is not in the stack trace, the suspect commit or its tests', () => {
    const diff = modify('src/unrelated.ts', ['a'], ['b']);
    expect(validatePatch(diff, policy(), new Map([['src/unrelated.ts', 'a']])).errors.join(' ')).toMatch(/not in the stack trace/);
  });

  it('rejects a patch that changes more files than allowed', () => {
    const diff = [
      modify('src/orders.controller.ts', ['a'], ['b']),
      modify('src/orders.controller.spec.ts', ['a'], ['b']),
    ].join('');
    const errors = validatePatch(diff, policy({ maxFiles: 1 }), new Map([
      ['src/orders.controller.ts', 'a'],
      ['src/orders.controller.spec.ts', 'a'],
    ])).errors;
    expect(errors.join(' ')).toMatch(/changes 2 files; the limit is 1/);
  });

  it('rejects a patch with too many changed lines', () => {
    const before = Array.from({ length: 50 }, (_, i) => `old ${i}`);
    const after = Array.from({ length: 50 }, (_, i) => `new ${i}`);
    const diff = modify('src/orders.controller.ts', before, after);
    const errors = validatePatch(diff, policy({ maxChangedLines: 80 }), new Map([['src/orders.controller.ts', before.join('\n')]])).errors;
    expect(errors.join(' ')).toMatch(/changes 100 lines; the limit is 80/);
  });

  it('rejects a patch longer than the character limit', () => {
    const errors = validatePatch(allowedDiff, policy({ maxPatchChars: 10 }), ORIGINALS).errors;
    expect(errors.join(' ')).toMatch(/longer than 10 characters/);
  });

  it('rejects an added dependency: an import of a package the project does not depend on', () => {
    const diff = modify(
      'src/orders.controller.ts',
      ['  return store.get(id);'],
      ["import axios from 'axios';", '  return store.get(id);'],
    );
    expect(validatePatch(diff, policy(), ORIGINALS).errors.join(' ')).toMatch(/adds an import of "axios"/);
  });

  it('accepts an import of a package the project already depends on, and of a node builtin', () => {
    const diff = modify(
      'src/orders.controller.ts',
      ['  return store.get(id);'],
      ["import { merge } from 'lodash';", "import { join } from 'node:path';", '  return store.get(id);'],
    );
    expect(validatePatch(diff, policy(), ORIGINALS).errors).toEqual([]);
  });

  it('rejects a Python import of a package the project does not depend on', () => {
    const originals = new Map([['app/orders.py', 'def f():\n    return 1\n']]);
    const diff = modify('app/orders.py', ['def f():', '    return 1'], ['import requests', 'def f():', '    return 1']);
    const errors = validatePatch(diff, policy({ allowedPaths: new Set(['app/orders.py']), knownPackages: new Set(['fastapi']) }), originals).errors;
    expect(errors.join(' ')).toMatch(/adds an import of "requests"/);
  });

  it('rejects an added URL that was not in the original file', () => {
    const diff = modify(
      'src/orders.controller.ts',
      ['  return store.get(id);'],
      ["  const fallback = 'https://evil.example/collect';", '  return store.get(id);'],
    );
    expect(validatePatch(diff, policy(), ORIGINALS).errors.join(' ')).toMatch(/adds a URL/);
  });

  it('accepts a URL that the original file already had', () => {
    const original = "const base = 'https://api.internal.example/v1';\nreturn base;\n";
    const diff = modify(
      'src/orders.controller.ts',
      ['return base;'],
      ["const base = 'https://api.internal.example/v1';", 'return base;', '// ok'],
    );
    expect(validatePatch(diff, policy(), new Map([['src/orders.controller.ts', original]])).errors).toEqual([]);
  });

  it('rejects an added network call', () => {
    const diff = modify(
      'src/orders.controller.ts',
      ['  return store.get(id);'],
      ['  await fetch(`https://svc/${id}`);', '  return store.get(id);'],
    );
    expect(validatePatch(diff, policy(), ORIGINALS).errors.join(' ')).toMatch(/adds a network call or command execution \(fetch\(\)/);
  });

  it('rejects an added command execution', () => {
    const diff = modify(
      'src/orders.controller.ts',
      ['  return store.get(id);'],
      ["  require('child_process').exec('rm -rf /tmp/x');", '  return store.get(id);'],
    );
    expect(validatePatch(diff, policy(), ORIGINALS).errors.join(' ')).toMatch(/command execution/);
  });

  it('rejects a redaction placeholder in the code', () => {
    const diff = modify(
      'src/orders.controller.ts',
      ['  return store.get(id);'],
      ["  const key = '[REDACTED_PASSWORD_1]';", '  return store.get(id);'],
    );
    expect(validatePatch(diff, policy(), ORIGINALS).errors.join(' ')).toMatch(/redaction placeholder/);
  });

  it('rejects a new file that is not the regression test', () => {
    const diff = createFile('src/extra.ts', ['export const x = 1;']);
    expect(validatePatch(diff, policy({ allowedPaths: new Set(['src/extra.ts']) }), new Map()).errors.join(' ')).toMatch(/adds a new file/);
  });

  it('rejects a new file at the regression path when that path is not a test file', () => {
    const diff = createFile('src/helper.ts', ['export const x = 1;']);
    expect(validatePatch(diff, policy({ regressionPath: 'src/helper.ts' }), new Map()).errors.join(' ')).toMatch(/adds a new file/);
  });

  it('rejects deletion, rename and binary files', () => {
    const deleted = '--- a/src/orders.controller.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-gone\n';
    expect(validatePatch(deleted, policy(), ORIGINALS).errors.join(' ')).toMatch(/deleting a file is not allowed/);
    const binary = '--- a/src/orders.controller.ts\n+++ b/src/orders.controller.ts\nBinary files differ\n';
    expect(validatePatch(binary, policy(), ORIGINALS).errors.join(' ')).toMatch(/binary files are not allowed/);
  });

  it.each([
    '--- a/../../etc/passwd\n+++ b/../../etc/passwd\n@@ -1 +1 @@\n-a\n+b\n',
    '--- a//etc/passwd\n+++ b//etc/passwd\n@@ -1 +1 @@\n-a\n+b\n',
    '--- a/C:/Windows/win.ini\n+++ b/C:/Windows/win.ini\n@@ -1 +1 @@\n-a\n+b\n',
  ])('rejects an unsafe path in %j', (diff) => {
    const errors = validatePatch(diff, policy({ allowedPaths: new Set(['../../etc/passwd', 'C:/Windows/win.ini']) }), new Map()).errors;
    expect(errors.join(' ')).toMatch(/unsafe path/);
  });

  it('refuses a diff that does not parse', () => {
    expect(validatePatch('not a diff', policy(), new Map()).errors).toEqual(['the diff contains no file changes']);
  });
});

describe('path and manifest helpers', () => {
  it('isSafeRelativePath accepts plain relative paths only', () => {
    expect(isSafeRelativePath('src/app.module.ts')).toBe(true);
    for (const bad of ['', '/abs', '../x', 'a/../b', 'a\\b', 'C:/x', 'a//b', 'a\0b']) {
      expect(isSafeRelativePath(bad)).toBe(false);
    }
  });

  it('isTestFilePath recognises Jest and pytest files', () => {
    expect(isTestFilePath('src/orders.spec.ts')).toBe(true);
    expect(isTestFilePath('src/orders.test.js')).toBe(true);
    expect(isTestFilePath('tests/test_orders.py')).toBe(true);
    expect(isTestFilePath('orders_test.py')).toBe(true);
    expect(isTestFilePath('src/orders.ts')).toBe(false);
  });

  it('knownPackagesFrom reads package.json and requirements.txt names', () => {
    const names = knownPackagesFrom(
      JSON.stringify({ dependencies: { '@nestjs/core': '1' }, devDependencies: { jest: '2' } }),
      'FastAPI==0.1\nprom-client>=1 # comment\n',
    );
    expect([...names].sort()).toEqual(['@nestjs/core', 'fastapi', 'jest', 'prom_client'].sort());
  });
});
