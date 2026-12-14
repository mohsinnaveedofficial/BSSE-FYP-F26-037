import {
  appendRequirements,
  patchFastApiEntry,
  patchNestMain,
  patchPackageJson,
} from './entry-patch';

describe('patchNestMain', () => {
  const source = [
    "import 'reflect-metadata';",
    "import { NestFactory } from '@nestjs/core';",
    "import { AppModule } from './app.module';",
    '',
    'async function bootstrap() {',
    '  const app = await NestFactory.create(AppModule, {',
    '    rawBody: true,',
    '  });',
    '  app.enableCors();',
    '  await app.listen(3000);',
    '}',
    '',
  ].join('\n');

  it('adds the import and the call once, after the create statement', () => {
    const result = patchNestMain(source, './observability');
    expect(result.status).toBe('patched');
    if (result.status !== 'patched') return;
    expect(result.content.startsWith("import { setupObservability } from './observability';\n")).toBe(true);
    expect(result.content).toContain(
      "  });\n  setupObservability(app);\n  app.enableCors();",
    );
  });

  it('is idempotent: a second pass reports unchanged and does not duplicate lines', () => {
    const first = patchNestMain(source, './observability');
    if (first.status !== 'patched') throw new Error('expected a patch');
    const second = patchNestMain(first.content, './observability');
    expect(second).toEqual({ status: 'unchanged' });
  });

  it('does not add a second import when one is already present', () => {
    const withImport = source.replace(
      "import { AppModule } from './app.module';",
      "import { AppModule } from './app.module';\nimport { setupObservability } from './observability';",
    );
    const result = patchNestMain(withImport, './observability');
    if (result.status !== 'patched') throw new Error('expected a patch');
    expect(result.content.match(/import \{ setupObservability \}/g)).toHaveLength(1);
  });

  it('reports manual wiring when the NestFactory.create pattern is missing', () => {
    const result = patchNestMain('console.log("no bootstrap here");\n', './observability');
    expect(result.status).toBe('manual');
  });

  it('skips string literals when finding the end of the call', () => {
    const tricky = "const app = await NestFactory.create(AppModule, { name: ')));' });\napp.listen(1);\n";
    const result = patchNestMain(tricky, './observability');
    if (result.status !== 'patched') throw new Error('expected a patch');
    expect(result.content).toContain("{ name: ')));' });\n  setupObservability(app);\napp.listen(1);");
  });
});

describe('patchFastApiEntry', () => {
  const source = [
    'from fastapi import FastAPI',
    '',
    'app = FastAPI(',
    '    title="ledger",',
    '    version="1.0",',
    ')',
    '',
    '@app.get("/")',
    'def root():',
    '    return {}',
    '',
  ].join('\n');

  it('adds the import above the app and the call below it', () => {
    const result = patchFastApiEntry(source, 'app.observability');
    if (result.status !== 'patched') throw new Error('expected a patch');
    expect(result.content).toContain(
      'from app.observability import setup_observability\napp = FastAPI(',
    );
    expect(result.content).toContain(')\nsetup_observability(app)\n\n@app.get');
  });

  it('is idempotent', () => {
    const first = patchFastApiEntry(source, 'app.observability');
    if (first.status !== 'patched') throw new Error('expected a patch');
    expect(patchFastApiEntry(first.content, 'app.observability')).toEqual({
      status: 'unchanged',
    });
  });

  it('reports manual wiring when there is no module-level app', () => {
    const result = patchFastApiEntry('def make_app():\n    return FastAPI()\n', 'app.observability');
    expect(result.status).toBe('manual');
  });
});

describe('patchPackageJson', () => {
  it('adds missing dependencies and keeps existing entries and indentation', () => {
    const source = JSON.stringify(
      { name: 'x', dependencies: { '@nestjs/core': '^11.0.0' } },
      null,
      4,
    ) + '\n';
    const result = patchPackageJson(source, { 'prom-client': '^15.1.3', pino: '^9.0.0' });
    if (result.status !== 'patched') throw new Error('expected a patch');
    expect(result.added).toEqual(['prom-client', 'pino']);
    expect(result.content).toContain('    "@nestjs/core": "^11.0.0",');
    expect(result.content).toContain('    "pino": "^9.0.0"');
    expect(result.content.endsWith('}\n')).toBe(true);
  });

  it('does not add a dependency that is already a devDependency', () => {
    const source = JSON.stringify({ devDependencies: { pino: '^8.0.0' } }, null, 2);
    const result = patchPackageJson(source, { pino: '^9.0.0' });
    expect(result).toEqual({ status: 'unchanged' });
  });

  it('keeps CRLF line endings', () => {
    const source = JSON.stringify({ dependencies: {} }, null, 2).replace(/\n/g, '\r\n');
    const result = patchPackageJson(source, { pino: '^9.0.0' });
    if (result.status !== 'patched') throw new Error('expected a patch');
    expect(result.content.includes('\r\n')).toBe(true);
    expect(/[^\r]\n/.test(result.content)).toBe(false);
  });

  it('reports manual when package.json is not valid JSON', () => {
    expect(patchPackageJson('{ nope', { pino: '^9.0.0' }).status).toBe('manual');
  });
});

describe('appendRequirements', () => {
  it('appends missing pins and treats pip-normalised names as present', () => {
    const source = 'fastapi==0.115.6\nPrometheus_Client==0.21.1\n';
    const result = appendRequirements(source, {
      'prometheus-client': '0.21.1',
      'prometheus-fastapi-instrumentator': '7.1.0',
      uvicorn: '0.34.0',
    });
    if (result.status !== 'patched') throw new Error('expected a patch');
    expect(result.added).toEqual(['prometheus-fastapi-instrumentator', 'uvicorn']);
    expect(result.content).toBe(
      'fastapi==0.115.6\nPrometheus_Client==0.21.1\nprometheus-fastapi-instrumentator==7.1.0\nuvicorn==0.34.0\n',
    );
  });

  it('is idempotent', () => {
    const once = appendRequirements('', { uvicorn: '0.34.0' });
    if (once.status !== 'patched') throw new Error('expected a patch');
    expect(appendRequirements(once.content, { uvicorn: '0.34.0' })).toEqual({ status: 'unchanged' });
  });
});
