import { ProjectStack } from '../../projects/enums/project-stack.enum';
import {
  RepoSnapshot,
  StackDetection,
  StackSettings,
} from '../onboarding.types';

const DEFAULT_NODE_VERSION = '22';
const DEFAULT_PYTHON_VERSION = '3.12';
const DEFAULT_GO_VERSION = '1.23';
const DEFAULT_JAVA_VERSION = '21';
const DEFAULT_RUBY_VERSION = '3.3';
const DEFAULT_PHP_VERSION = '8.3';
const DEFAULT_DOTNET_VERSION = '8.0';
const DEFAULT_NODE_PORT = 3000;
const DEFAULT_FASTAPI_PORT = 8000;
const DEFAULT_WEB_PORT = 8080;
const FASTAPI_CANDIDATES = ['app/main.py', 'main.py'];
const NODE_ENTRY_CANDIDATES = [
  'src/main.ts',
  'src/index.ts',
  'src/server.ts',
  'src/app.ts',
  'index.js',
  'server.js',
  'app.js',
];

/** Dependency to framework id, in priority order. Meta-frameworks come before the libraries they wrap. */
const NODE_FRAMEWORKS: ReadonlyArray<readonly [string, string]> = [
  ['next', 'nextjs'],
  ['nuxt', 'nuxt'],
  ['@remix-run/node', 'remix'],
  ['@sveltejs/kit', 'sveltekit'],
  ['@adonisjs/core', 'adonisjs'],
  ['express', 'express'],
  ['fastify', 'fastify'],
  ['hono', 'hono'],
  ['koa', 'koa'],
  ['@hapi/hapi', 'hapi'],
  ['vite', 'vite'],
];

/** Python web frameworks that need no special start command, named only for the PR text. */
const PYTHON_FRAMEWORKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^starlette\b/im, 'starlette'],
  [/^litestar\b/im, 'litestar'],
  [/^sanic\b/im, 'sanic'],
  [/^aiohttp\b/im, 'aiohttp'],
  [/^tornado\b/im, 'tornado'],
];

type PackageJson = {
  version?: string;
  packageManager?: string;
  engines?: { node?: string };
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/**
 * Detects the repository stack across Node.js (NestJS, Next.js, Express, etc.),
 * Python (FastAPI, Django, Flask, etc.), Go, Java, Rust, Ruby, PHP, .NET, or
 * generic Docker repositories. Reads only the snapshot; no network I/O.
 */
export function detectStack(snapshot: RepoSnapshot): StackDetection {
  const packageRaw = snapshot.files['package.json'] ?? null;
  const requirements = snapshot.files['requirements.txt'] ?? null;
  const pyproject = snapshot.files['pyproject.toml'] ?? null;

  let pkg: PackageJson | null = null;
  let packageInvalid = false;
  if (packageRaw !== null) {
    try {
      pkg = JSON.parse(packageRaw) as PackageJson;
    } catch {
      packageInvalid = true;
    }
  }

  const isNest = pkg !== null && hasDependency(pkg, '@nestjs/core');
  const isFastApi = hasFastApi(requirements, pyproject);

  if (isNest && isFastApi) {
    return unknown(
      'Both NestJS (@nestjs/core) and FastAPI were found. Onboarding needs one stack.',
    );
  }
  if (isNest && pkg) {
    return {
      stack: ProjectStack.NESTJS,
      reason: null,
      settings: nestSettings(snapshot, pkg),
    };
  }
  if (isFastApi) {
    return {
      stack: ProjectStack.FASTAPI,
      reason: null,
      settings: fastApiSettings(snapshot),
    };
  }
  if (packageInvalid) {
    return unknown('package.json is not valid JSON.');
  }
  if (pkg !== null) {
    return {
      stack: ProjectStack.NODEJS,
      reason: null,
      settings: genericNodeSettings(snapshot, pkg),
    };
  }
  if (requirements !== null || pyproject !== null || snapshot.files['manage.py'] != null) {
    return {
      stack: ProjectStack.PYTHON,
      reason: null,
      settings: genericPythonSettings(snapshot),
    };
  }
  if (snapshot.files['go.mod'] != null) {
    return {
      stack: ProjectStack.GO,
      reason: null,
      settings: goSettings(snapshot),
    };
  }
  if (
    snapshot.files['pom.xml'] != null ||
    snapshot.files['build.gradle'] != null ||
    snapshot.files['build.gradle.kts'] != null
  ) {
    return {
      stack: ProjectStack.JAVA,
      reason: null,
      settings: javaSettings(snapshot),
    };
  }
  if (snapshot.files['Cargo.toml'] != null) {
    return {
      stack: ProjectStack.RUST,
      reason: null,
      settings: rustSettings(snapshot),
    };
  }
  if (snapshot.files['Gemfile'] != null) {
    return {
      stack: ProjectStack.RUBY,
      reason: null,
      settings: rubySettings(snapshot),
    };
  }
  if (snapshot.files['composer.json'] != null) {
    return {
      stack: ProjectStack.PHP,
      reason: null,
      settings: phpSettings(snapshot),
    };
  }
  if (snapshot.files['global.json'] != null || dotnetRootFiles(snapshot).length > 0) {
    return {
      stack: ProjectStack.DOTNET,
      reason: null,
      settings: dotnetSettings(snapshot),
    };
  }
  if (snapshot.files['Dockerfile'] != null) {
    return {
      stack: ProjectStack.DOCKER,
      reason: null,
      settings: dockerSettings(),
    };
  }
  return unknown(
    'No supported manifest (package.json, requirements.txt, pyproject.toml, go.mod, pom.xml, build.gradle, Cargo.toml, Gemfile, composer.json, a .NET project or solution file) or Dockerfile found at the repository root.',
  );
}

const DOTNET_PROJECT_FILE = /\.(?:cs|fs|vb)proj$/i;
const DOTNET_SOLUTION_FILE = /\.(?:sln|slnx)$/i;

/** .NET project and solution files at the repository root. */
export function dotnetRootFiles(snapshot: RepoSnapshot): string[] {
  return (snapshot.rootFiles ?? []).filter(
    (name) => DOTNET_PROJECT_FILE.test(name) || DOTNET_SOLUTION_FILE.test(name),
  );
}

/** Only the project files (`*.csproj`, `*.fsproj`, `*.vbproj`) at the repository root. */
export function dotnetProjectFiles(snapshot: RepoSnapshot): string[] {
  return (snapshot.rootFiles ?? []).filter((name) => DOTNET_PROJECT_FILE.test(name));
}

/**
 * The `name` under `[package]` in Cargo.toml, which is the binary Cargo builds.
 * Returns null for a workspace root without a package, or for an unusual name.
 */
export function cargoPackageName(cargoToml: string): string | null {
  const section = /^\[package\][^\n]*\n((?:(?!\[)[^\n]*\n?)*)/m.exec(cargoToml);
  const name = section ? /^name\s*=\s*["']([^"']+)["']/m.exec(section[1])?.[1] : undefined;
  return name && /^[A-Za-z0-9][\w.-]{0,63}$/.test(name) ? name : null;
}

function unknown(reason: string): StackDetection {
  return { stack: ProjectStack.UNKNOWN, reason, settings: null };
}

function hasDependency(pkg: PackageJson, name: string): boolean {
  return Boolean(
    pkg.dependencies?.[name] !== undefined || pkg.devDependencies?.[name] !== undefined,
  );
}

function hasFastApi(requirements: string | null, pyproject: string | null): boolean {
  const fromRequirements =
    requirements !== null && /^fastapi(\[[^\]]*\])?\s*(?:[=<>!~;@].*)?$/im.test(requirements);
  const fromPyproject =
    pyproject !== null && /["']fastapi(\[[^\]]*\])?\s*(?:[=<>!~;@][^"']*)?["']/i.test(pyproject);
  return fromRequirements || fromPyproject;
}

function nestSettings(snapshot: RepoSnapshot, pkg: PackageJson): StackSettings {
  const lockfile = detectLockfile(snapshot);
  const packageManager = lockfile
    ? lockfileManager(lockfile)
    : managerFromField(pkg.packageManager) ?? 'npm';
  const scripts = pkg.scripts ?? {};
  const testScript = scripts.test;
  const nodeMajor = /(\d+)/.exec(pkg.engines?.node ?? '')?.[1];
  const runtimeFromEngines = nodeMajor !== undefined && Number(nodeMajor) >= 16 && Number(nodeMajor) <= 40;
  const startFromScript = /^node\s+([\w./-]+)$/.exec((scripts['start:prod'] ?? '').trim());
  const mainSource = snapshot.files['src/main.ts'] ?? '';
  const detectedPort = detectPort(mainSource);

  return {
    framework: 'nestjs',
    runtimeVersion: runtimeFromEngines ? nodeMajor! : DEFAULT_NODE_VERSION,
    runtimeVersionSource: runtimeFromEngines ? 'engines.node' : 'default',
    packageManager,
    lockfile,
    installCommand: nodeInstallCommand(packageManager, lockfile !== null),
    buildCommand: scripts.build ? nodeScriptCommand(packageManager, 'build') : null,
    testCommand:
      testScript && !/no test specified/i.test(testScript)
        ? nodeScriptCommand(packageManager, 'test')
        : null,
    startCommand: startFromScript ? `node ${startFromScript[1]}` : 'node dist/main.js',
    port: detectedPort ?? DEFAULT_NODE_PORT,
    portSource: detectedPort !== null ? 'source' : 'default',
    entryFile: snapshot.files['src/main.ts'] !== undefined && snapshot.files['src/main.ts'] !== null
      ? 'src/main.ts'
      : null,
    appVersion: sanitizeVersion(pkg.version),
  };
}

function genericNodeSettings(snapshot: RepoSnapshot, pkg: PackageJson): StackSettings {
  const lockfile = detectLockfile(snapshot);
  const packageManager = lockfile
    ? lockfileManager(lockfile)
    : managerFromField(pkg.packageManager) ?? 'npm';
  const scripts = pkg.scripts ?? {};
  const testScript = scripts.test;
  const nodeMajor = /(\d+)/.exec(pkg.engines?.node ?? '')?.[1];
  const runtimeFromEngines = nodeMajor !== undefined && Number(nodeMajor) >= 16 && Number(nodeMajor) <= 40;
  const entryFile =
    NODE_ENTRY_CANDIDATES.find((path) => snapshot.files[path] != null) ?? null;
  const entrySource = entryFile ? (snapshot.files[entryFile] ?? '') : '';
  const detectedPort = detectPort(entrySource);

  const framework =
    NODE_FRAMEWORKS.find(([dependency]) => hasDependency(pkg, dependency))?.[1] ?? 'nodejs';

  const startCommand = scripts.start
    ? nodeScriptCommand(packageManager, 'start')
    : entryFile
      ? `node ${entryFile}`
      : 'npm start';

  return {
    framework,
    runtimeVersion: runtimeFromEngines ? nodeMajor! : DEFAULT_NODE_VERSION,
    runtimeVersionSource: runtimeFromEngines ? 'engines.node' : 'default',
    packageManager,
    lockfile,
    installCommand: nodeInstallCommand(packageManager, lockfile !== null),
    buildCommand: scripts.build ? nodeScriptCommand(packageManager, 'build') : null,
    testCommand:
      testScript && !/no test specified/i.test(testScript)
        ? nodeScriptCommand(packageManager, 'test')
        : null,
    startCommand,
    port: detectedPort ?? DEFAULT_NODE_PORT,
    portSource: detectedPort !== null ? 'source' : 'default',
    entryFile,
    appVersion: sanitizeVersion(pkg.version),
  };
}

function genericPythonSettings(snapshot: RepoSnapshot): StackSettings {
  const requirements = snapshot.files['requirements.txt'] ?? null;
  const pyproject = snapshot.files['pyproject.toml'] ?? '';
  const requires = /requires-python\s*=\s*["'][^"']*?(\d+)\.(\d+)/.exec(pyproject);
  const pythonMinor = requires ? Number(requires[2]) : NaN;
  const runtimeFromPyproject =
    requires !== null && requires[1] === '3' && pythonMinor >= 8 && pythonMinor <= 14;
  const version = /^version\s*=\s*["']([^"']+)["']/m.exec(pyproject)?.[1];
  const pytestListed =
    (requirements !== null && /^pytest(\[[^\]]*\])?\s*(?:[=<>!~;@].*)?$/im.test(requirements)) ||
    /pytest/i.test(pyproject);

  const isDjango =
    snapshot.files['manage.py'] != null ||
    (requirements !== null && /^django(\[[^\]]*\])?\b/im.test(requirements)) ||
    /["']django\b/i.test(pyproject);
  const isFlask =
    (requirements !== null && /^flask(\[[^\]]*\])?\b/im.test(requirements)) ||
    /["']flask\b/i.test(pyproject);

  const otherFramework = PYTHON_FRAMEWORKS.find(
    ([pattern, name]) =>
      (requirements !== null && pattern.test(requirements)) ||
      new RegExp(`["']${name}\\b`, 'i').test(pyproject),
  )?.[1];
  const framework = isDjango ? 'django' : isFlask ? 'flask' : (otherFramework ?? 'python');
  const entryFile = isDjango
    ? 'manage.py'
    : (['app.py', 'main.py', 'app/main.py'].find((p) => snapshot.files[p] != null) ?? null);
  const startCommand = isDjango
    ? 'python manage.py runserver 0.0.0.0:8000'
    : entryFile
      ? `python ${entryFile}`
      : 'python main.py';

  return {
    framework,
    runtimeVersion: runtimeFromPyproject ? `3.${pythonMinor}` : DEFAULT_PYTHON_VERSION,
    runtimeVersionSource: runtimeFromPyproject ? 'requires-python' : 'default',
    packageManager: 'pip',
    lockfile: null,
    installCommand: requirements !== null ? 'pip install -r requirements.txt' : 'pip install .',
    buildCommand: null,
    testCommand: isDjango ? 'python manage.py test' : pytestListed ? 'pytest' : null,
    startCommand,
    port: isFlask ? 5000 : DEFAULT_FASTAPI_PORT,
    portSource: 'default',
    entryFile,
    appVersion: sanitizeVersion(version),
  };
}

function goSettings(snapshot: RepoSnapshot): StackSettings {
  const goMod = snapshot.files['go.mod'] ?? '';
  const match = /^go\s+(\d+\.\d+)/m.exec(goMod);
  return {
    framework: 'go',
    runtimeVersion: match?.[1] ?? DEFAULT_GO_VERSION,
    runtimeVersionSource: match ? 'go.mod' : 'default',
    packageManager: 'go',
    lockfile: 'go.sum',
    installCommand: 'go mod download',
    buildCommand: 'go build ./...',
    testCommand: 'go test ./...',
    startCommand: './app',
    port: DEFAULT_WEB_PORT,
    portSource: 'default',
    entryFile: null,
    appVersion: 'dev',
  };
}

function javaSettings(snapshot: RepoSnapshot): StackSettings {
  const isMaven = snapshot.files['pom.xml'] != null;
  const buildFile = snapshot.files['pom.xml'] ?? snapshot.files['build.gradle'] ?? snapshot.files['build.gradle.kts'] ?? '';
  // "1.8" means Java 8, so the leading "1." is skipped.
  const javaMatch = /<(?:java\.version|maven\.compiler\.source|maven\.compiler\.release)>(?:1\.)?(\d+)</.exec(buildFile) ??
    /sourceCompatibility\s*=\s*['"]?(?:JavaVersion\.VERSION_(?:1_)?)?(?:1\.)?(\d+)/.exec(buildFile) ??
    /JavaLanguageVersion\.of\(\s*(\d+)\s*\)/.exec(buildFile);
  return {
    framework: isMaven ? 'java-maven' : 'java-gradle',
    runtimeVersion: javaMatch?.[1] ?? DEFAULT_JAVA_VERSION,
    runtimeVersionSource: javaMatch ? (isMaven ? 'pom.xml' : 'gradle') : 'default',
    packageManager: isMaven ? 'maven' : 'gradle',
    lockfile: null,
    installCommand: isMaven ? 'mvn dependency:resolve' : './gradlew dependencies',
    buildCommand: isMaven ? 'mvn package -DskipTests' : './gradlew build -x test',
    testCommand: isMaven ? 'mvn test' : './gradlew test',
    startCommand: 'java -jar app.jar',
    port: DEFAULT_WEB_PORT,
    portSource: 'default',
    entryFile: null,
    appVersion: 'dev',
  };
}

function rustSettings(snapshot: RepoSnapshot): StackSettings {
  const cargo = snapshot.files['Cargo.toml'] ?? '';
  const version = /^version\s*=\s*["']([^"']+)["']/m.exec(cargo)?.[1];
  const binary = cargoPackageName(cargo);
  return {
    framework: 'rust',
    runtimeVersion: 'stable',
    runtimeVersionSource: 'default',
    packageManager: 'cargo',
    lockfile: 'Cargo.lock',
    installCommand: 'cargo fetch',
    buildCommand: 'cargo build --release',
    testCommand: 'cargo test',
    startCommand: `./target/release/${binary ?? 'app'}`,
    port: DEFAULT_WEB_PORT,
    portSource: 'default',
    entryFile: null,
    appVersion: sanitizeVersion(version),
  };
}

function rubySettings(snapshot: RepoSnapshot): StackSettings {
  const gemfile = snapshot.files['Gemfile'] ?? '';
  const rubyMatch = /ruby\s+["'](\d+\.\d+)/.exec(gemfile);
  const isRails = /\brails\b/.test(gemfile);
  return {
    framework: isRails ? 'rails' : 'ruby',
    runtimeVersion: rubyMatch?.[1] ?? DEFAULT_RUBY_VERSION,
    runtimeVersionSource: rubyMatch ? 'Gemfile' : 'default',
    packageManager: 'bundler',
    lockfile: 'Gemfile.lock',
    installCommand: 'bundle install',
    buildCommand: null,
    testCommand: isRails ? 'bundle exec rails test' : 'bundle exec rspec',
    startCommand: isRails ? 'bundle exec rails server -b 0.0.0.0' : 'bundle exec ruby app.rb',
    port: DEFAULT_NODE_PORT,
    portSource: 'default',
    entryFile: null,
    appVersion: 'dev',
  };
}

function phpSettings(snapshot: RepoSnapshot): StackSettings {
  const composerRaw = snapshot.files['composer.json'] ?? '';
  const phpMatch = /"php"\s*:\s*"[^"]*?(\d+\.\d+)/.exec(composerRaw);
  const isLaravel = /"laravel\/framework"/.test(composerRaw);
  return {
    framework: isLaravel ? 'laravel' : 'php',
    runtimeVersion: phpMatch?.[1] ?? DEFAULT_PHP_VERSION,
    runtimeVersionSource: phpMatch ? 'composer.json' : 'default',
    packageManager: 'composer',
    lockfile: 'composer.lock',
    installCommand: 'composer install --no-interaction --prefer-dist',
    buildCommand: null,
    testCommand: /"phpunit\/phpunit"/.test(composerRaw) ? 'vendor/bin/phpunit' : null,
    startCommand: isLaravel ? 'php artisan serve --host=0.0.0.0 --port=8000' : 'php -S 0.0.0.0:8000',
    port: DEFAULT_FASTAPI_PORT,
    portSource: 'default',
    entryFile: null,
    appVersion: 'dev',
  };
}

function dotnetSettings(snapshot: RepoSnapshot): StackSettings {
  const globalJson = snapshot.files['global.json'] ?? '';
  const sdkMatch = /"version"\s*:\s*"(\d+\.\d+)/.exec(globalJson);
  return {
    framework: 'dotnet',
    runtimeVersion: sdkMatch?.[1] ?? DEFAULT_DOTNET_VERSION,
    runtimeVersionSource: sdkMatch ? 'global.json' : 'default',
    packageManager: 'dotnet',
    lockfile: null,
    installCommand: 'dotnet restore',
    buildCommand: 'dotnet build --no-restore -c Release',
    testCommand: 'dotnet test --no-build -c Release',
    startCommand: 'dotnet run --no-build -c Release',
    port: DEFAULT_WEB_PORT,
    portSource: 'default',
    entryFile: null,
    appVersion: 'dev',
  };
}

function dockerSettings(): StackSettings {
  return {
    framework: 'docker',
    runtimeVersion: 'latest',
    runtimeVersionSource: 'Dockerfile',
    packageManager: 'docker',
    lockfile: null,
    installCommand: 'echo "Using existing Dockerfile"',
    buildCommand: null,
    testCommand: null,
    startCommand: null,
    port: DEFAULT_WEB_PORT,
    portSource: 'default',
    entryFile: 'Dockerfile',
    appVersion: 'dev',
  };
}

function fastApiSettings(snapshot: RepoSnapshot): StackSettings {
  const requirements = snapshot.files['requirements.txt'] ?? null;
  const pyproject = snapshot.files['pyproject.toml'] ?? '';
  const requires = /requires-python\s*=\s*["'][^"']*?(\d+)\.(\d+)/.exec(pyproject);
  const pythonMinor = requires ? Number(requires[2]) : NaN;
  const runtimeFromPyproject =
    requires !== null && requires[1] === '3' && pythonMinor >= 8 && pythonMinor <= 14;
  const version = /^version\s*=\s*["']([^"']+)["']/m.exec(pyproject)?.[1];
  const entryFile =
    FASTAPI_CANDIDATES.find((path) => {
      const source = snapshot.files[path];
      return typeof source === 'string' && /^app\s*=\s*FastAPI\s*\(/m.test(source);
    }) ?? null;
  const entryModule = entryFile
    ? entryFile.replace(/\.py$/, '').replace(/\//g, '.')
    : null;
  const pytestListed =
    requirements !== null && /^pytest(\[[^\]]*\])?\s*(?:[=<>!~;@].*)?$/im.test(requirements);

  return {
    framework: 'fastapi',
    runtimeVersion: runtimeFromPyproject ? `3.${pythonMinor}` : DEFAULT_PYTHON_VERSION,
    runtimeVersionSource: runtimeFromPyproject ? 'requires-python' : 'default',
    packageManager: 'pip',
    lockfile: null,
    installCommand: requirements !== null ? 'pip install -r requirements.txt' : 'pip install .',
    buildCommand: null,
    testCommand: pytestListed ? 'pytest' : null,
    startCommand: entryModule ? `uvicorn ${entryModule}:app` : null,
    port: DEFAULT_FASTAPI_PORT,
    portSource: 'default',
    entryFile,
    appVersion: sanitizeVersion(version),
  };
}

function detectLockfile(snapshot: RepoSnapshot): string | null {
  const candidates = ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json'];
  // A lockfile over 1 MB comes back as an empty string. Presence is all we need.
  return candidates.find((name) => snapshot.files[name] !== undefined && snapshot.files[name] !== null) ?? null;
}

function lockfileManager(lockfile: string): StackSettings['packageManager'] {
  if (lockfile === 'pnpm-lock.yaml') return 'pnpm';
  if (lockfile === 'yarn.lock') return 'yarn';
  return 'npm';
}

function managerFromField(field: string | undefined): StackSettings['packageManager'] | null {
  const name = field?.split('@')[0];
  return name === 'npm' || name === 'pnpm' || name === 'yarn' ? name : null;
}

function nodeInstallCommand(
  manager: StackSettings['packageManager'],
  hasLockfile: boolean,
): string {
  if (manager === 'pnpm') return 'pnpm install --frozen-lockfile';
  if (manager === 'yarn') return 'yarn install --frozen-lockfile';
  return hasLockfile ? 'npm ci' : 'npm install';
}

function nodeScriptCommand(manager: StackSettings['packageManager'], script: string): string {
  if (script === 'test') return `${manager} test`;
  return manager === 'yarn' ? `yarn ${script}` : `${manager} run ${script}`;
}

function detectPort(mainSource: string): number | null {
  const fromEnv = /process\.env\.PORT\s*(?:\?\?|\|\|)\s*['"]?(\d{2,5})/.exec(mainSource);
  const fromListen = /\.listen\(\s*['"]?(\d{2,5})/.exec(mainSource);
  const raw = fromEnv?.[1] ?? fromListen?.[1];
  if (!raw) {
    return null;
  }
  const port = Number(raw);
  return port >= 1 && port <= 65535 ? port : null;
}

function sanitizeVersion(version: string | undefined): string {
  return version && /^[\w.+-]{1,40}$/.test(version) ? version : 'dev';
}
