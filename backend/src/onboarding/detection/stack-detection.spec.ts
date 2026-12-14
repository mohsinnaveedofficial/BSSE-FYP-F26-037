import { ProjectStack } from '../../projects/enums/project-stack.enum';
import { RepoSnapshot } from '../onboarding.types';
import { detectStack } from './stack-detection';

function snapshot(files: Record<string, string>): RepoSnapshot {
  const all: Record<string, string | null> = {};
  for (const path of [
    'package.json',
    'package-lock.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'requirements.txt',
    'pyproject.toml',
    'src/main.ts',
    'app/main.py',
    'main.py',
  ]) {
    all[path] = null;
  }
  return { files: { ...all, ...files } };
}

const nestPackage = JSON.stringify({
  name: 'shop-api',
  version: '1.4.2',
  engines: { node: '>=20.11' },
  scripts: {
    build: 'nest build',
    test: 'jest',
    'start:prod': 'node dist/main',
  },
  dependencies: { '@nestjs/core': '^11.0.0' },
});

describe('detectStack', () => {
  describe('NestJS', () => {
    it('detects @nestjs/core and reads the runtime, scripts, port and version', () => {
      const result = detectStack(
        snapshot({
          'package.json': nestPackage,
          'package-lock.json': '{}',
          'src/main.ts': 'await app.listen(process.env.PORT ?? 4000);',
        }),
      );

      expect(result.stack).toBe(ProjectStack.NESTJS);
      expect(result.reason).toBeNull();
      expect(result.settings).toEqual({
        framework: 'nestjs',
        runtimeVersion: '20',
        runtimeVersionSource: 'engines.node',
        packageManager: 'npm',
        lockfile: 'package-lock.json',
        installCommand: 'npm ci',
        buildCommand: 'npm run build',
        testCommand: 'npm test',
        startCommand: 'node dist/main',
        port: 4000,
        portSource: 'source',
        entryFile: 'src/main.ts',
        appVersion: '1.4.2',
      });
    });

    it('detects @nestjs/core in devDependencies too', () => {
      const pkg = JSON.stringify({ devDependencies: { '@nestjs/core': '^11.0.0' } });
      const result = detectStack(snapshot({ 'package.json': pkg }));
      expect(result.stack).toBe(ProjectStack.NESTJS);
    });

    it('uses pnpm and its frozen-lockfile install when pnpm-lock.yaml exists', () => {
      const result = detectStack(
        snapshot({
          'package.json': nestPackage,
          'pnpm-lock.yaml': 'lockfileVersion: 9',
          'src/main.ts': 'const x = 1;',
        }),
      );
      expect(result.settings?.packageManager).toBe('pnpm');
      expect(result.settings?.installCommand).toBe('pnpm install --frozen-lockfile');
      expect(result.settings?.buildCommand).toBe('pnpm run build');
      expect(result.settings?.testCommand).toBe('pnpm test');
    });

    it('falls back to the packageManager field and the Node 22 default', () => {
      const pkg = JSON.stringify({
        packageManager: 'yarn@4.1.0',
        scripts: { build: 'tsc' },
        dependencies: { '@nestjs/core': '^11.0.0' },
      });
      const result = detectStack(snapshot({ 'package.json': pkg, 'src/main.ts': '' }));
      expect(result.settings?.packageManager).toBe('yarn');
      expect(result.settings?.installCommand).toBe('yarn install --frozen-lockfile');
      expect(result.settings?.runtimeVersion).toBe('22');
      expect(result.settings?.runtimeVersionSource).toBe('default');
      expect(result.settings?.port).toBe(3000);
      expect(result.settings?.portSource).toBe('default');
      expect(result.settings?.appVersion).toBe('dev');
    });

    it('leaves buildCommand null when there is no build script', () => {
      const pkg = JSON.stringify({ dependencies: { '@nestjs/core': '^11.0.0' } });
      const result = detectStack(snapshot({ 'package.json': pkg, 'src/main.ts': '' }));
      expect(result.stack).toBe(ProjectStack.NESTJS);
      expect(result.settings?.buildCommand).toBeNull();
    });

    it('treats the npm placeholder test script as no tests', () => {
      const pkg = JSON.stringify({
        scripts: { test: 'echo "Error: no test specified" && exit 1' },
        dependencies: { '@nestjs/core': '^11.0.0' },
      });
      const result = detectStack(snapshot({ 'package.json': pkg }));
      expect(result.settings?.testCommand).toBeNull();
    });
  });

  describe('FastAPI', () => {
    it('detects fastapi in requirements.txt and finds the app in app/main.py', () => {
      const result = detectStack(
        snapshot({
          'requirements.txt': 'fastapi==0.115.6\nuvicorn==0.34.0\npytest==8.3.4\n',
          'app/main.py': 'from fastapi import FastAPI\napp = FastAPI(title="x")\n',
        }),
      );

      expect(result.stack).toBe(ProjectStack.FASTAPI);
      expect(result.settings).toEqual({
        framework: 'fastapi',
        runtimeVersion: '3.12',
        runtimeVersionSource: 'default',
        packageManager: 'pip',
        lockfile: null,
        installCommand: 'pip install -r requirements.txt',
        buildCommand: null,
        testCommand: 'pytest',
        startCommand: 'uvicorn app.main:app',
        port: 8000,
        portSource: 'default',
        entryFile: 'app/main.py',
        appVersion: 'dev',
      });
    });

    it('reads the Python version and version from pyproject.toml', () => {
      const pyproject = [
        '[project]',
        'name = "ledger"',
        'version = "0.3.0"',
        'requires-python = ">=3.11"',
        'dependencies = ["fastapi>=0.110"]',
      ].join('\n');
      const result = detectStack(
        snapshot({ 'pyproject.toml': pyproject, 'main.py': 'app = FastAPI()\n' }),
      );
      expect(result.stack).toBe(ProjectStack.FASTAPI);
      expect(result.settings?.runtimeVersion).toBe('3.11');
      expect(result.settings?.runtimeVersionSource).toBe('requires-python');
      expect(result.settings?.appVersion).toBe('0.3.0');
      expect(result.settings?.installCommand).toBe('pip install .');
      expect(result.settings?.entryFile).toBe('main.py');
    });

    it('does not match packages that only start with fastapi', () => {
      const result = detectStack(snapshot({ 'requirements.txt': 'fastapi-utils==0.2.1\n' }));
      expect(result.stack).toBe(ProjectStack.UNKNOWN);
    });
  });

  describe('UNKNOWN', () => {
    it('explains a package.json without @nestjs/core', () => {
      const pkg = JSON.stringify({ dependencies: { express: '^4.0.0' } });
      const result = detectStack(snapshot({ 'package.json': pkg }));
      expect(result.stack).toBe(ProjectStack.UNKNOWN);
      expect(result.settings).toBeNull();
      expect(result.reason).toContain('@nestjs/core');
    });

    it('explains a repository with no manifests', () => {
      const result = detectStack(snapshot({ 'README.md': '# hi' }));
      expect(result.stack).toBe(ProjectStack.UNKNOWN);
      expect(result.reason).toContain('No package.json, requirements.txt or pyproject.toml');
    });

    it('explains an invalid package.json', () => {
      const result = detectStack(snapshot({ 'package.json': '{ not json' }));
      expect(result.stack).toBe(ProjectStack.UNKNOWN);
      expect(result.reason).toBe('package.json is not valid JSON.');
    });

    it('refuses to guess when both NestJS and FastAPI are present', () => {
      const result = detectStack(
        snapshot({
          'package.json': nestPackage,
          'requirements.txt': 'fastapi==0.115.6\n',
        }),
      );
      expect(result.stack).toBe(ProjectStack.UNKNOWN);
      expect(result.reason).toContain('Both NestJS');
    });
  });
});
