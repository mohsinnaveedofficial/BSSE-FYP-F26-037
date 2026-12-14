import { detectStack } from '../detection/stack-detection';
import { SNAPSHOT_PATHS } from '../onboarding.constants';
import { RepoSnapshot } from '../onboarding.types';
import {
  OnboardingPlan,
  buildOnboardingPlan,
  pullRequestBody,
  pullRequestTitle,
} from './onboarding-plan';

/** A snapshot where every path the service reads is missing, plus the given files. */
function snap(files: Record<string, string>, rootFiles?: string[]): RepoSnapshot {
  const all: Record<string, string | null> = {};
  for (const path of SNAPSHOT_PATHS) {
    all[path] = null;
  }
  return { files: { ...all, ...files }, rootFiles };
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
    throw new Error(`no planned file at ${path}; planned: ${result.files.map((f) => f.path).join(', ')}`);
  }
  return file;
}

function applyPlan(snapshot: RepoSnapshot, result: OnboardingPlan): RepoSnapshot {
  const files = { ...snapshot.files };
  for (const file of result.files) {
    files[file.path] = file.content;
  }
  return { files, rootFiles: snapshot.rootFiles };
}

const WORKFLOW = '.github/workflows/opsintel-ci.yml';

const EXPRESS_PACKAGE = JSON.stringify({
  name: 'shop-api',
  version: '2.0.1',
  scripts: { start: 'node server.js', test: 'jest' },
  dependencies: { express: '^4.19.0' },
});

const FIXTURES: Array<{ name: string; snapshot: () => RepoSnapshot; framework: string }> = [
  {
    name: 'Express',
    framework: 'express',
    snapshot: () =>
      snap({ 'package.json': EXPRESS_PACKAGE, 'package-lock.json': '{}', 'server.js': 'app.listen(5000);' }),
  },
  {
    name: 'Django',
    framework: 'django',
    snapshot: () =>
      snap({ 'requirements.txt': 'Django==5.0\npytest\n', 'manage.py': '#!/usr/bin/env python\n' }),
  },
  {
    name: 'Flask',
    framework: 'flask',
    snapshot: () => snap({ 'requirements.txt': 'flask==3.0.0\n', 'app.py': 'from flask import Flask\n' }),
  },
  {
    name: 'Go',
    framework: 'go',
    snapshot: () => snap({ 'go.mod': 'module example.com/shop\n\ngo 1.22\n', 'main.go': 'package main\n' }),
  },
  {
    name: 'Maven',
    framework: 'java-maven',
    snapshot: () =>
      snap({ 'pom.xml': '<project><properties><java.version>17</java.version></properties></project>' }),
  },
  {
    name: 'Gradle',
    framework: 'java-gradle',
    snapshot: () =>
      snap({ 'build.gradle': "sourceCompatibility = '21'\n", gradlew: '#!/bin/sh\n' }),
  },
  {
    name: 'Rust',
    framework: 'rust',
    snapshot: () => snap({ 'Cargo.toml': '[package]\nname = "shop-api"\nversion = "0.2.0"\n' }),
  },
  {
    name: 'Rails',
    framework: 'rails',
    snapshot: () => snap({ Gemfile: 'source "https://rubygems.org"\nruby "3.2.2"\ngem "rails"\n' }),
  },
  {
    name: 'Laravel',
    framework: 'laravel',
    snapshot: () =>
      snap({ 'composer.json': '{"require":{"php":"^8.2","laravel/framework":"^11.0"},"require-dev":{"phpunit/phpunit":"^11"}}' }),
  },
  {
    name: '.NET',
    framework: 'dotnet',
    snapshot: () => snap({}, ['Shop.csproj', 'README.md']),
  },
];

describe('buildOnboardingPlan (other stacks)', () => {
  describe.each(FIXTURES)('$name', ({ snapshot, framework }) => {
    it('detects the framework and plans a Dockerfile and a workflow without blockers', () => {
      const repo = snapshot();
      expect(detectStack(repo).settings?.framework).toBe(framework);
      const result = plan(repo);
      expect(result.blockers).toEqual([]);
      expect(result.files.map((file) => [file.path, file.action])).toEqual([
        ['Dockerfile', 'create'],
        [WORKFLOW, 'create'],
      ]);
    });

    it('fills every template token and builds a non-root image', () => {
      const result = plan(snapshot());
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).not.toMatch(/__[A-Z][A-Z0-9_]*__/);
      expect(dockerfile).toContain('USER appuser');
      expect(dockerfile).toContain('ARG GIT_SHA=unknown');
      expect(dockerfile).toContain('logging="promtail"');
      const workflow = fileAt(result, WORKFLOW).content;
      expect(workflow).not.toMatch(/__[A-Z][A-Z0-9_]*__/);
      expect(workflow).toContain('name: OpsIntel CI');
      expect(workflow).toContain('file: ./Dockerfile');
      expect(workflow).toContain('- name: Install dependencies');
    });

    it('does not change application code or add observability files', () => {
      const result = plan(snapshot());
      expect(result.files.some((file) => file.action === 'patch')).toBe(false);
      expect(result.manualSteps.join('\n')).toContain('/metrics');
    });

    it('is idempotent: re-planning after the PR merges proposes no changes', () => {
      const repo = snapshot();
      const merged = applyPlan(repo, plan(repo));
      const again = plan(merged);
      expect(again.blockers).toEqual([]);
      expect(again.files).toEqual([]);
    });

    it('keeps an existing Dockerfile and builds the generated copy beside it', () => {
      const repo = snapshot();
      repo.files['Dockerfile'] = 'FROM scratch\n';
      const result = plan(repo);
      const alternative = fileAt(result, 'Dockerfile.opsintel');
      expect(alternative.action).toBe('create-alternative');
      expect(alternative.diff).toContain('FROM scratch');
      expect(fileAt(result, WORKFLOW).content).toContain('file: ./Dockerfile.opsintel');
    });
  });

  describe('Node.js apps', () => {
    it('builds, prunes dev dependencies, and runs the start script through npm', () => {
      const dockerfile = fileAt(
        plan(
          snap({
            'package.json': JSON.stringify({
              scripts: { build: 'tsc', start: 'node dist/index.js' },
              dependencies: { express: '^4' },
            }),
            'package-lock.json': '{}',
          }),
        ),
        'Dockerfile',
      ).content;
      expect(dockerfile).toContain('COPY package.json package-lock.json ./');
      expect(dockerfile).toContain('RUN npm ci || { echo "::warning');
      expect(dockerfile).toContain('RUN npm run build');
      expect(dockerfile).toContain('RUN npm prune --omit=dev');
      expect(dockerfile).toContain('CMD ["npm","run","start"]');
    });

    it('uses pnpm for install and prune, and enables corepack in the CI workflow', () => {
      const result = plan(
        snap({
          'package.json': JSON.stringify({
            scripts: { start: 'next start', build: 'next build' },
            dependencies: { next: '^14' },
          }),
          'pnpm-lock.yaml': 'lockfileVersion: 9',
        }),
      );
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('RUN corepack enable');
      expect(dockerfile).toContain('RUN pnpm install --frozen-lockfile');
      expect(dockerfile).toContain('RUN pnpm prune --prod');
      expect(fileAt(result, WORKFLOW).content).toContain('run: corepack enable');
      expect(pullRequestTitle(detectStack(snap({ 'package.json': '{"dependencies":{"next":"1"},"scripts":{"start":"x"}}' })))).toContain('Next.js');
    });

    it('runs a plain .js entry file when there is no start script', () => {
      const dockerfile = fileAt(
        plan(snap({ 'package.json': '{"dependencies":{"express":"^4"}}', 'server.js': '' })),
        'Dockerfile',
      ).content;
      expect(dockerfile).toContain('CMD ["node","server.js"]');
    });

    it('blocks when the only entry point is TypeScript and there is no start script', () => {
      const result = plan(
        snap({ 'package.json': '{"dependencies":{"express":"^4"}}', 'src/index.ts': '' }),
      );
      expect(result.files).toEqual([]);
      expect(result.blockers[0]).toContain('"start" script');
    });

    it('blocks a static Vite app, which has no server to run', () => {
      const result = plan(
        snap({ 'package.json': '{"scripts":{"build":"vite build"},"devDependencies":{"vite":"^5"}}' }),
      );
      expect(result.blockers[0]).toContain('"start" script');
    });

    it('adds the workflow test step only when a test script exists', () => {
      const withTests = fileAt(plan(snap({ 'package.json': EXPRESS_PACKAGE, 'server.js': '' })), WORKFLOW);
      expect(withTests.content).toContain('- name: Test');
      const without = plan(
        snap({ 'package.json': '{"scripts":{"start":"node a.js"},"dependencies":{"express":"4"}}' }),
      );
      expect(fileAt(without, WORKFLOW).content).not.toContain('- name: Test');
      expect(without.manualSteps.join('\n')).toContain('No test script');
    });
  });

  describe('Python apps', () => {
    it('installs from requirements.txt into a prefix and starts Django on its port', () => {
      const result = plan(snap({ 'requirements.txt': 'django==5.0\n', 'manage.py': '' }));
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM python:3.12 AS builder');
      expect(dockerfile).toContain('FROM python:3.12-slim AS runner');
      expect(dockerfile).toContain('COPY requirements.txt ./');
      expect(dockerfile).toContain('RUN pip install --no-cache-dir --prefix=/install -r requirements.txt');
      expect(dockerfile).toContain('CMD ["python","manage.py","runserver","0.0.0.0:8000"]');
      expect(result.manualSteps.join('\n')).toContain('development server');
      const workflow = fileAt(result, WORKFLOW).content;
      expect(workflow).toContain('actions/setup-python@v5');
      expect(workflow).toContain('cache-dependency-path: requirements.txt');
      expect(workflow).toContain('run: python manage.py test');
    });

    it('installs a pyproject-only project with pip install . and caches on pyproject.toml', () => {
      const result = plan(
        snap({
          'pyproject.toml': '[project]\nname="x"\nrequires-python=">=3.11"\ndependencies=["flask>=3"]\n',
          'app.py': '',
        }),
      );
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM python:3.11 AS builder');
      expect(dockerfile).toContain('RUN pip install --no-cache-dir --prefix=/install .');
      expect(fileAt(result, WORKFLOW).content).toContain('cache-dependency-path: pyproject.toml');
    });

    it('blocks when there is no entry file to run', () => {
      const result = plan(snap({ 'requirements.txt': 'requests\n' }));
      expect(result.blockers[0]).toContain('No Python entry file');
    });
  });

  describe('Go', () => {
    it('builds a static binary from the root package and reads the Go version from go.mod', () => {
      const result = plan(snap({ 'go.mod': 'module x\n\ngo 1.22\n', 'main.go': 'package main\n' }));
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM golang:1.22-alpine AS builder');
      expect(dockerfile).toContain('COPY go.mod go.su[m] ./');
      expect(dockerfile).toContain('CGO_ENABLED=0 go build');
      const workflow = fileAt(result, WORKFLOW).content;
      expect(workflow).toContain('go-version: "1.22"');
      expect(workflow).toContain('run: go test ./...');
    });

    it('blocks when main.go is not at the repository root', () => {
      const result = plan(snap({ 'go.mod': 'module x\n\ngo 1.22\n' }));
      expect(result.blockers[0]).toContain('main.go');
    });
  });

  describe('Java', () => {
    it('builds a Maven jar on a matching JDK and runs it on a JRE', () => {
      const result = plan(
        snap({ 'pom.xml': '<project><properties><java.version>17</java.version></properties></project>' }),
      );
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM maven:3.9-eclipse-temurin-17 AS builder');
      expect(dockerfile).toContain('RUN mvn package -DskipTests');
      expect(dockerfile).toContain("find target -maxdepth 1 -name '*.jar'");
      expect(dockerfile).toContain('FROM eclipse-temurin:17-jre AS runner');
      const workflow = fileAt(result, WORKFLOW).content;
      expect(workflow).toContain('actions/setup-java@v4');
      expect(workflow).toContain('java-version: "17"');
      expect(workflow).toContain('cache: maven');
    });

    it('reads a legacy 1.8 version as Java 8', () => {
      const detection = detectStack(
        snap({ 'pom.xml': '<project><properties><java.version>1.8</java.version></properties></project>' }),
      );
      expect(detection.settings?.runtimeVersion).toBe('8');
    });

    it('builds a Gradle jar with the wrapper and skips the plain jar', () => {
      const result = plan(snap({ 'build.gradle': 'plugins {}', gradlew: '#!/bin/sh\n' }));
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM eclipse-temurin:21-jdk AS builder');
      expect(dockerfile).toContain('RUN chmod +x gradlew && ./gradlew build -x test');
      expect(dockerfile).toContain("! -name '*-plain.jar'");
      const workflow = fileAt(result, WORKFLOW).content;
      expect(workflow).toContain('run: chmod +x gradlew && ./gradlew dependencies');
      expect(workflow).toContain('cache: gradle');
    });

    it('blocks a Gradle project without the wrapper', () => {
      const result = plan(snap({ 'build.gradle': 'plugins {}' }));
      expect(result.blockers[0]).toContain('Gradle wrapper');
    });
  });

  describe('Rust', () => {
    it('copies the binary named by [package] and uses no setup step', () => {
      const result = plan(snap({ 'Cargo.toml': '[package]\nname = "shop-api"\nversion = "0.2.0"\n\n[dependencies]\n' }));
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('cp target/release/shop-api /out-app');
      expect(dockerfile).toContain('FROM rust:1-slim-bookworm AS builder');
      expect(dockerfile).toContain('FROM debian:bookworm-slim AS runner');
      const workflow = fileAt(result, WORKFLOW).content;
      expect(workflow).toContain('run: cargo build --release');
      expect(workflow).not.toMatch(/uses: (?:actions\/setup-|ruby\/setup-|shivammathur\/)/);
      expect(detectStack(snap({ 'Cargo.toml': '[package]\nname = "shop-api"\nversion = "0.2.0"\n' })).settings?.appVersion).toBe('0.2.0');
    });

    it('blocks a workspace root without a package name', () => {
      const result = plan(snap({ 'Cargo.toml': '[workspace]\nmembers = ["a"]\n' }));
      expect(result.blockers[0]).toContain('[package] name');
    });
  });

  describe('Ruby and PHP', () => {
    it('installs gems and starts Rails bound to all interfaces', () => {
      const result = plan(snap({ Gemfile: 'ruby "3.2.2"\ngem "rails"\n' }));
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM ruby:3.2');
      expect(dockerfile).toContain('COPY Gemfile Gemfile.lock* ./');
      expect(dockerfile).toContain('CMD ["bundle","exec","rails","server","-b","0.0.0.0"]');
      expect(fileAt(result, WORKFLOW).content).toContain('ruby-version: "3.2"');
      expect(result.manualSteps.join('\n')).toContain('SECRET_KEY_BASE');
    });

    it('installs production Composer dependencies and serves Laravel on 8000', () => {
      const result = plan(
        snap({ 'composer.json': '{"require":{"php":"^8.2","laravel/framework":"^11"}}' }),
      );
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('FROM php:8.2-cli AS runner');
      expect(dockerfile).toContain('composer install --no-dev');
      expect(dockerfile).toContain('"php","artisan","serve","--host=0.0.0.0","--port=8000"');
      expect(dockerfile).toContain('PORT=8000');
      expect(fileAt(result, WORKFLOW).content).toContain('shivammathur/setup-php@v2');
    });
  });

  describe('.NET', () => {
    it('is detected from a root project file even without global.json', () => {
      const detection = detectStack(snap({}, ['Shop.Api.csproj']));
      expect(detection.stack).toBe('DOTNET');
    });

    it('publishes the single root project and starts the entry assembly it produced', () => {
      const result = plan(snap({ 'global.json': '{"sdk":{"version":"9.0.100"}}' }, ['Shop.csproj']));
      const dockerfile = fileAt(result, 'Dockerfile').content;
      expect(dockerfile).toContain('mcr.microsoft.com/dotnet/sdk:9.0 AS builder');
      expect(dockerfile).toContain('mcr.microsoft.com/dotnet/aspnet:9.0 AS runner');
      expect(dockerfile).toContain('ASPNETCORE_URLS=http://+:8080');
      expect(dockerfile).toContain('*.runtimeconfig.json');
      expect(fileAt(result, WORKFLOW).content).toContain('dotnet-version: "9.0.x"');
    });

    it('blocks a solution without a root project file', () => {
      const result = plan(snap({}, ['Shop.sln']));
      expect(result.blockers[0]).toContain('exactly one');
    });

    it('blocks when the root has more than one project file', () => {
      const result = plan(snap({}, ['A.csproj', 'B.csproj']));
      expect(result.blockers[0]).toContain('A.csproj, B.csproj');
    });
  });

  describe('repositories that only have a Dockerfile', () => {
    it('adds only the workflow and builds the existing Dockerfile', () => {
      const repo = snap({ Dockerfile: 'FROM nginx\n' });
      const result = plan(repo);
      expect(result.blockers).toEqual([]);
      expect(result.files.map((file) => file.path)).toEqual([WORKFLOW]);
      const workflow = result.files[0].content;
      expect(workflow).toContain('file: ./Dockerfile');
      expect(workflow).not.toContain('Install dependencies');
      expect(workflow).not.toMatch(/uses: (?:actions\/setup-|ruby\/setup-|shivammathur\/)/);
      expect(result.manualSteps.join('\n')).toContain('already has a Dockerfile');
    });
  });

  describe('pull request text', () => {
    it('names the detected framework and runtime instead of NestJS or FastAPI', () => {
      const repo = snap({ 'requirements.txt': 'django==5.0\n', 'manage.py': '' });
      const detection = detectStack(repo);
      const result = plan(repo);
      expect(pullRequestTitle(detection)).toBe('Add OpsIntel onboarding for Django (Dockerfile and CI)');
      const body = pullRequestBody(result, detection, 'shop-api');
      expect(body).toContain('- Stack: Django');
      expect(body).toContain('- Runtime: Python 3.12');
      expect(body).toContain('- `Dockerfile` (new)');
      expect(body).toContain('### Manual steps');
      expect(body).not.toContain('`/metrics` and `/health` answer without authentication');
      expect(body).not.toContain('NestJS');
    });

    it('keeps the metrics note for NestJS and FastAPI', () => {
      const repo = snap({
        'package.json': JSON.stringify({ scripts: { build: 'nest build' }, dependencies: { '@nestjs/core': '^11' } }),
        'src/main.ts': 'const app = await NestFactory.create(AppModule);\n',
      });
      const detection = detectStack(repo);
      expect(pullRequestTitle(detection)).toBe(
        'Add OpsIntel onboarding for NestJS (Dockerfile, CI, metrics and logs)',
      );
      expect(pullRequestBody(plan(repo), detection, 'shop-api')).toContain(
        '`/metrics` and `/health` answer without authentication',
      );
    });
  });

  it('blocks an unknown stack with the detection reason', () => {
    const result = plan(snap({ 'README.md': '# hi' }));
    expect(result.files).toEqual([]);
    expect(result.blockers[0]).toContain('No supported manifest');
  });
});
