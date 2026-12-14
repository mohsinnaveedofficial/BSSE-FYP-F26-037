import { RepoSnapshot } from '../onboarding.types';
import { detectStack } from '../detection/stack-detection';
import { OnboardingPlan, buildOnboardingPlan, pullRequestBody } from './onboarding-plan';

const NEST_MAIN = [
  "import { NestFactory } from '@nestjs/core';",
  "import { AppModule } from './app.module';",
  '',
  'async function bootstrap() {',
  '  const app = await NestFactory.create(AppModule, {',
  '    rawBody: true,',
  '  });',
  '  await app.listen(process.env.PORT ?? 4000);',
  '}',
  'bootstrap();',
  '',
].join('\n');

const NEST_PACKAGE = JSON.stringify(
  {
    name: 'shop-api',
    version: '1.4.2',
    engines: { node: '>=20' },
    scripts: { build: 'nest build', test: 'jest', 'start:prod': 'node dist/main' },
    dependencies: { '@nestjs/core': '^11.0.0', '@nestjs/common': '^11.0.0' },
  },
  null,
  2,
) + '\n';

const FASTAPI_MAIN = [
  'from fastapi import FastAPI',
  '',
  'app = FastAPI(',
  '    title="ledger",',
  ')',
  '',
  '@app.get("/users")',
  'def users():',
  '    return []',
  '',
].join('\n');

function nestSnapshot(overrides: Record<string, string | null> = {}): RepoSnapshot {
  const files: Record<string, string | null> = {
    'package.json': NEST_PACKAGE,
    'package-lock.json': '{}',
    'nest-cli.json': '{}',
    'src/main.ts': NEST_MAIN,
    'Dockerfile': null,
    'Dockerfile.opsintel': null,
    '.github/workflows/opsintel-ci.yml': null,
    '.github/workflows/opsintel-ci.generated.yml': null,
    'src/observability/index.ts': null,
    'src/observability/logger.ts': null,
    'src/observability/metrics.ts': null,
    ...overrides,
  };
  return { files };
}

function fastApiSnapshot(overrides: Record<string, string | null> = {}): RepoSnapshot {
  const files: Record<string, string | null> = {
    'requirements.txt': 'fastapi==0.115.6\nuvicorn==0.34.0\n',
    'app/main.py': FASTAPI_MAIN,
    'main.py': null,
    'Dockerfile': null,
    'Dockerfile.opsintel': null,
    '.github/workflows/opsintel-ci.yml': null,
    '.github/workflows/opsintel-ci.generated.yml': null,
    'app/observability/__init__.py': null,
    'app/observability/json_logging.py': null,
    'app/observability/metrics.py': null,
    'observability/__init__.py': null,
    'observability/json_logging.py': null,
    'observability/metrics.py': null,
    ...overrides,
  };
  return { files };
}

function plan(snapshot: RepoSnapshot, appName = 'shop-api'): OnboardingPlan {
  return buildOnboardingPlan({
    appName,
    defaultBranch: 'main',
    detection: detectStack(snapshot),
    snapshot,
  });
}

function fileAt(result: OnboardingPlan, path: string) {
  const file = result.files.find((item) => item.path === path);
  if (!file) {
    throw new Error(`no planned file at ${path}`);
  }
  return file;
}

/** Writes every planned change into a copy of the snapshot, as a merged PR would. */
function applyPlan(snapshot: RepoSnapshot, result: OnboardingPlan): RepoSnapshot {
  const files = { ...snapshot.files };
  for (const file of result.files) {
    files[file.path] = file.content;
  }
  return { files };
}

describe('buildOnboardingPlan (NestJS)', () => {
  let result: OnboardingPlan;

  beforeEach(() => {
    result = plan(nestSnapshot());
  });

  it('plans the Dockerfile, workflow, observability module and wiring on a fresh repo', () => {
    expect(result.blockers).toEqual([]);
    expect(result.files.map((file) => [file.path, file.action])).toEqual([
      ['Dockerfile', 'create'],
      ['.github/workflows/opsintel-ci.yml', 'create'],
      ['src/observability/index.ts', 'create'],
      ['src/observability/logger.ts', 'create'],
      ['src/observability/metrics.ts', 'create'],
      ['package.json', 'patch'],
      ['src/main.ts', 'patch'],
    ]);
  });

  it('builds a multi-stage, non-root Dockerfile from the detected values', () => {
    const dockerfile = fileAt(result, 'Dockerfile').content;
    expect(dockerfile).toContain('FROM node:20-alpine AS builder');
    expect(dockerfile).toContain('FROM node:20-alpine AS runner');
    expect(dockerfile).toContain('COPY package.json package-lock.json ./');
    expect(dockerfile).toContain('RUN npm ci || { echo "::warning title=Lockfile out of sync::');
    expect(dockerfile).toContain('; npm install; }');
    expect(dockerfile).toContain('RUN npm run build');
    expect(dockerfile).toContain('COPY nest-cli.json ./');
    expect(dockerfile).toContain('RUN npm ci --omit=dev || { echo "::warning title=Lockfile out of sync::');
    expect(dockerfile).toContain('; npm install --omit=dev; }');
    expect(dockerfile).toContain('USER appuser');
    expect(dockerfile).toContain('PORT=4000');
    expect(dockerfile).toContain('EXPOSE 4000');
    // start:prod is "node dist/main" in this fixture, so the detected entry is kept as written.
    expect(dockerfile).toContain('CMD ["node","--enable-source-maps","dist/main"]');
    expect(dockerfile).toContain('LABEL app="shop-api"');
    expect(dockerfile).not.toContain('\r');
    expect(/^[\x00-\x7F\n]*$/.test(dockerfile)).toBe(true);
  });

  it('uses npm ci with a visible npm install fallback in the PR body and the workflow', () => {
    const workflow = fileAt(result, '.github/workflows/opsintel-ci.yml').content;
    expect(workflow).toContain('run: npm ci || { echo "::warning title=Lockfile out of sync::');
    expect(workflow).toContain('; npm install; }');
    const body = pullRequestBody(result, detectStack(nestSnapshot()), 'shop-api');
    expect(body).toContain('### Lockfile check');
    expect(body).toContain('`npm ci`');
    expect(body).toContain('fall back to `npm install`');
  });

  it('builds a CI workflow that matches nest-demo.yml and adds PR and redeploy paths', () => {
    const workflow = fileAt(result, '.github/workflows/opsintel-ci.yml').content;
    expect(workflow).toContain('name: OpsIntel CI');
    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('branches: ["main"]');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('image_tag:');
    expect(workflow).toContain('deployments: write');
    expect(workflow).toContain('node-version: "20"');
    expect(workflow).toContain('cache: npm');
    expect(workflow).toContain('run: npm run build');
    expect(workflow).toContain('run: npm test');
    expect(workflow).toContain("state: 'in_progress'");
    expect(workflow).toContain("state: 'success'");
    expect(workflow).toContain("state: 'failure'");
    expect(workflow).toContain('ghcr.io/${REPOSITORY,,}');
    expect(workflow).toContain('file: ./Dockerfile');
    expect(workflow).toContain('tags: ${{ steps.image.outputs.name }}:${{ github.sha }}');
    expect(workflow).toContain('docker buildx imagetools inspect');
  });

  it('fills every template token', () => {
    for (const file of result.files) {
      expect(file.content).not.toMatch(/__[A-Z][A-Z0-9_]*__/);
    }
  });

  it('adds only the missing dependencies and keeps existing entries unchanged', () => {
    const pkg = JSON.parse(fileAt(result, 'package.json').content) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies['prom-client']).toBe('^15.1.3');
    expect(pkg.dependencies.pino).toBe('^9.0.0');
    expect(pkg.dependencies['@nestjs/core']).toBe('^11.0.0');
    expect(fileAt(result, 'package.json').content).toContain('  "name": "shop-api"');
  });

  it('wires setupObservability into src/main.ts after the NestFactory.create call', () => {
    const main = fileAt(result, 'src/main.ts').content;
    expect(main.startsWith("import { setupObservability } from './observability';\n")).toBe(true);
    expect(main).toContain("  const app = await NestFactory.create(AppModule, {\n    rawBody: true,\n  });\n  setupObservability(app);\n");
  });

  it('is idempotent: re-planning after the PR merges proposes no changes', () => {
    const merged = applyPlan(nestSnapshot(), result);
    const second = plan(merged);
    expect(second.blockers).toEqual([]);
    expect(second.files).toEqual([]);
  });

  it('keeps an existing Dockerfile and generates Dockerfile.opsintel beside it with a diff', () => {
    const existing = 'FROM node:18\nCMD ["node", "index.js"]\n';
    const withDockerfile = plan(nestSnapshot({ Dockerfile: existing }));
    expect(withDockerfile.files.find((file) => file.path === 'Dockerfile')).toBeUndefined();
    const alt = fileAt(withDockerfile, 'Dockerfile.opsintel');
    expect(alt.action).toBe('create-alternative');
    expect(alt.existingPath).toBe('Dockerfile');
    expect(alt.diff).toContain('--- Dockerfile');
    expect(alt.diff).toContain('-FROM node:18');
    expect(alt.diff).toContain('+FROM node:20-alpine AS builder');
    const workflow = fileAt(withDockerfile, '.github/workflows/opsintel-ci.yml').content;
    expect(workflow).toContain('file: ./Dockerfile.opsintel');
  });

  it('puts the workflow beside an existing workflow file', () => {
    const existing = 'name: Existing\non: push\n';
    const withWorkflow = plan(nestSnapshot({ '.github/workflows/opsintel-ci.yml': existing }));
    const alt = fileAt(withWorkflow, '.github/workflows/opsintel-ci.generated.yml');
    expect(alt.action).toBe('create-alternative');
    expect(alt.existingPath).toBe('.github/workflows/opsintel-ci.yml');
    expect(alt.diff).toContain('-name: Existing');
  });

  it('plans nothing for a Dockerfile that already matches the generated one', () => {
    const generated = fileAt(result, 'Dockerfile').content;
    const same = plan(nestSnapshot({ Dockerfile: generated }));
    expect(same.files.find((file) => file.path === 'Dockerfile')).toBeUndefined();
    expect(same.files.find((file) => file.path === 'Dockerfile.opsintel')).toBeUndefined();
  });

  it('blocks when the alternative name is already taken by a different file', () => {
    const blocked = plan(
      nestSnapshot({ Dockerfile: 'FROM scratch\n', 'Dockerfile.opsintel': 'FROM alpine\n' }),
    );
    expect(blocked.blockers.join(' ')).toContain('Dockerfile.opsintel already exists');
  });

  it('blocks when an observability file exists with different content, and never overwrites it', () => {
    const blocked = plan(nestSnapshot({ 'src/observability/logger.ts': '// mine\n' }));
    expect(blocked.blockers.join(' ')).toContain('src/observability/logger.ts already exists');
    expect(blocked.files.find((file) => file.path === 'src/observability/logger.ts')).toBeUndefined();
  });

  it('blocks when package.json has no build script', () => {
    const pkg = JSON.stringify({ dependencies: { '@nestjs/core': '^11.0.0' } });
    const blocked = plan(nestSnapshot({ 'package.json': pkg }));
    expect(blocked.blockers.join(' ')).toContain('no "build" script');
    expect(blocked.files).toEqual([]);
  });

  it('asks for manual wiring when src/main.ts does not have the expected pattern', () => {
    const odd = plan(nestSnapshot({ 'src/main.ts': 'bootstrap();\n' }));
    expect(odd.blockers).toEqual([]);
    expect(odd.files.find((file) => file.path === 'src/main.ts')).toBeUndefined();
    expect(odd.manualSteps.join(' ')).toContain("setupObservability(app)");
  });
});

describe('buildOnboardingPlan (FastAPI)', () => {
  let result: OnboardingPlan;

  beforeEach(() => {
    result = plan(fastApiSnapshot(), 'Ledger API');
  });

  it('plans the Dockerfile, workflow, observability package, requirements and entry wiring', () => {
    expect(result.blockers).toEqual([]);
    expect(result.files.map((file) => [file.path, file.action])).toEqual([
      ['Dockerfile', 'create'],
      ['.github/workflows/opsintel-ci.yml', 'create'],
      ['app/observability/__init__.py', 'create'],
      ['app/observability/json_logging.py', 'create'],
      ['app/observability/metrics.py', 'create'],
      ['requirements.txt', 'patch'],
      ['app/main.py', 'patch'],
    ]);
  });

  it('builds a non-root Dockerfile that runs uvicorn on the detected module', () => {
    const dockerfile = fileAt(result, 'Dockerfile').content;
    expect(dockerfile).toContain('FROM python:3.12-slim AS builder');
    expect(dockerfile).toContain('pip install --no-cache-dir --prefix=/install -r requirements.txt');
    expect(dockerfile).toContain('COPY app ./app');
    expect(dockerfile).toContain('USER appuser');
    expect(dockerfile).toContain('uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log');
    expect(dockerfile).toContain('LABEL app="ledger-api"');
  });

  it('adds prometheus-client for the request metrics and app_info without duplicating fastapi', () => {
    const requirements = fileAt(result, 'requirements.txt').content;
    expect(requirements).toContain('prometheus-client==0.21.1');
    expect(requirements).not.toContain('prometheus-fastapi-instrumentator');
    expect(requirements).toContain('fastapi==0.115.6');
    expect(requirements.match(/^uvicorn/gm)).toHaveLength(1);
    expect(requirements.match(/^fastapi/gm)).toHaveLength(1);
  });

  it('wires setup_observability between the app import and the FastAPI call', () => {
    const entry = fileAt(result, 'app/main.py').content;
    expect(entry).toContain('from app.observability import setup_observability\napp = FastAPI(');
    expect(entry).toContain(')\nsetup_observability(app)\n');
  });

  it('is idempotent: re-planning after the PR merges proposes no changes', () => {
    const second = plan(applyPlan(fastApiSnapshot(), result), 'Ledger API');
    expect(second.blockers).toEqual([]);
    expect(second.files).toEqual([]);
  });

  it('copies a root-level main.py and observability package when the app is not in a package', () => {
    const rootApp = plan(
      fastApiSnapshot({
        'app/main.py': null,
        'main.py': FASTAPI_MAIN,
      }),
      'ledger',
    );
    const dockerfile = fileAt(rootApp, 'Dockerfile').content;
    expect(dockerfile).toContain('COPY *.py ./\nCOPY observability ./observability');
    expect(dockerfile).toContain('uvicorn main:app');
    expect(fileAt(rootApp, 'observability/metrics.py').content).toContain('from .json_logging import');
    const entry = fileAt(rootApp, 'main.py').content;
    expect(entry).toContain('from observability import setup_observability');
  });

  it('blocks without requirements.txt, because the Dockerfile installs from it', () => {
    const blocked = plan(
      fastApiSnapshot({
        'requirements.txt': null,
        'pyproject.toml': '[project]\ndependencies = ["fastapi>=0.110"]\n',
      }),
    );
    expect(blocked.blockers.join(' ')).toContain('needs requirements.txt');
    expect(blocked.files).toEqual([]);
  });

  it('keeps the existing Dockerfile when one is present', () => {
    const withDockerfile = plan(fastApiSnapshot({ Dockerfile: 'FROM python:3.9\n' }));
    expect(fileAt(withDockerfile, 'Dockerfile.opsintel').action).toBe('create-alternative');
  });
});
