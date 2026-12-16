import { ProjectStack } from '../../projects/enums/project-stack.enum';
import { RepoSnapshot } from '../onboarding.types';
import { cargoPackageName, detectStack } from './stack-detection';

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
      expect(result.stack).toBe(ProjectStack.PYTHON);
      expect(result.settings?.framework).toBe('python');
    });
  });

  describe('other stacks', () => {
    it('detects Express as a generic Node.js app and reads its start script and entry file', () => {
      const pkg = JSON.stringify({
        scripts: { start: 'node server.js' },
        dependencies: { express: '^4.0.0' },
      });
      const result = detectStack(
        snapshot({ 'package.json': pkg, 'package-lock.json': '{}', 'server.js': 'app.listen(5000);' }),
      );
      expect(result.stack).toBe(ProjectStack.NODEJS);
      expect(result.settings?.framework).toBe('express');
      expect(result.settings?.entryFile).toBe('server.js');
      expect(result.settings?.port).toBe(5000);
      expect(result.settings?.startCommand).toBe('npm run start');
    });

    it.each([
      ['next', 'nextjs'],
      ['nuxt', 'nuxt'],
      ['fastify', 'fastify'],
      ['hono', 'hono'],
      ['koa', 'koa'],
      ['@hapi/hapi', 'hapi'],
    ])('labels a Node.js app that depends on %s as %s', (dependency, framework) => {
      const pkg = JSON.stringify({ dependencies: { [dependency]: '1.0.0' } });
      expect(detectStack(snapshot({ 'package.json': pkg })).settings?.framework).toBe(framework);
    });

    it('prefers the meta-framework over the library it wraps', () => {
      const pkg = JSON.stringify({ dependencies: { next: '14', express: '4' } });
      expect(detectStack(snapshot({ 'package.json': pkg })).settings?.framework).toBe('nextjs');
    });

    it('detects Django from manage.py and Flask from requirements.txt', () => {
      const django = detectStack(snapshot({ 'manage.py': '', 'requirements.txt': 'django\n' }));
      expect(django.stack).toBe(ProjectStack.PYTHON);
      expect(django.settings?.framework).toBe('django');
      expect(django.settings?.startCommand).toBe('python manage.py runserver 0.0.0.0:8000');
      const flask = detectStack(snapshot({ 'requirements.txt': 'Flask==3.0\n', 'app.py': '' }));
      expect(flask.settings?.framework).toBe('flask');
      expect(flask.settings?.port).toBe(5000);
    });

    it('detects Go, Java, Rust, Ruby, PHP and .NET from their manifests', () => {
      expect(detectStack(snapshot({ 'go.mod': 'module x\n\ngo 1.21\n' })).stack).toBe(ProjectStack.GO);
      expect(detectStack(snapshot({ 'pom.xml': '<project/>' })).settings?.framework).toBe('java-maven');
      expect(detectStack(snapshot({ 'build.gradle.kts': '' })).settings?.framework).toBe('java-gradle');
      expect(detectStack(snapshot({ 'Cargo.toml': '[package]\nname = "x"\n' })).stack).toBe(ProjectStack.RUST);
      expect(detectStack(snapshot({ Gemfile: 'gem "rails"' })).settings?.framework).toBe('rails');
      expect(detectStack(snapshot({ 'composer.json': '{}' })).stack).toBe(ProjectStack.PHP);
      expect(detectStack(snapshot({ 'global.json': '{}' })).stack).toBe(ProjectStack.DOTNET);
    });

    it('detects .NET from a root project or solution file when there is no global.json', () => {
      expect(detectStack({ files: {}, rootFiles: ['App.csproj'] }).stack).toBe(ProjectStack.DOTNET);
      expect(detectStack({ files: {}, rootFiles: ['App.sln'] }).stack).toBe(ProjectStack.DOTNET);
      expect(detectStack({ files: {}, rootFiles: ['App.fsproj'] }).stack).toBe(ProjectStack.DOTNET);
      expect(detectStack({ files: {}, rootFiles: ['notes.csproj.txt'] }).stack).toBe(ProjectStack.UNKNOWN);
    });

    it('reads the .NET SDK version from global.json', () => {
      const result = detectStack({ files: { 'global.json': '{"sdk":{"version":"9.0.100"}}' } });
      expect(result.settings?.runtimeVersion).toBe('9.0');
      expect(result.settings?.runtimeVersionSource).toBe('global.json');
    });

    it('reads Java versions in the formats Maven and Gradle use', () => {
      const version = (files: Record<string, string>) =>
        detectStack(snapshot(files)).settings?.runtimeVersion;
      expect(version({ 'pom.xml': '<java.version>21</java.version>' })).toBe('21');
      expect(version({ 'pom.xml': '<maven.compiler.release>17</maven.compiler.release>' })).toBe('17');
      expect(version({ 'pom.xml': '<java.version>1.8</java.version>' })).toBe('8');
      expect(version({ 'build.gradle': 'sourceCompatibility = JavaVersion.VERSION_11' })).toBe('11');
      expect(version({ 'build.gradle.kts': 'JavaLanguageVersion.of(17)' })).toBe('17');
      expect(version({ 'pom.xml': '<project/>' })).toBe('21');
    });

    it('names the Rust binary after the [package] name', () => {
      const cargo = '[package]\nname = "shop-api"\nversion = "1.2.3"\n\n[dependencies]\nname = "not-this"\n';
      const result = detectStack(snapshot({ 'Cargo.toml': cargo }));
      expect(result.settings?.startCommand).toBe('./target/release/shop-api');
      expect(result.settings?.appVersion).toBe('1.2.3');
      expect(cargoPackageName('[workspace]\nmembers = ["a"]\n')).toBeNull();
      expect(cargoPackageName('[package]\nname = "bad name; rm"\n')).toBeNull();
    });

    it('uses an existing Dockerfile when no language manifest is present', () => {
      const result = detectStack(snapshot({ Dockerfile: 'FROM nginx\n' }));
      expect(result.stack).toBe(ProjectStack.DOCKER);
      expect(result.settings?.packageManager).toBe('docker');
    });
  });

  describe('UNKNOWN', () => {
    it('explains a repository with no manifests', () => {
      const result = detectStack(snapshot({ 'README.md': '# hi' }));
      expect(result.stack).toBe(ProjectStack.UNKNOWN);
      expect(result.settings).toBeNull();
      expect(result.reason).toContain('No supported manifest');
      expect(result.reason).toContain('package.json');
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
