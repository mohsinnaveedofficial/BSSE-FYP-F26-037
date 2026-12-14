import { cargoPackageName, dotnetProjectFiles } from '../detection/stack-detection';
import { RepoSnapshot, StackSettings } from '../onboarding.types';

/** Shown as a workflow annotation or a Docker build log line when the lockfile is out of sync. */
export const LOCKFILE_FALLBACK_WARNING =
  'package-lock.json does not match package.json. Falling back to npm install. Regenerate the lockfile with npm install and commit it.';

const FRAMEWORK_LABELS: Record<string, string> = {
  nestjs: 'NestJS',
  fastapi: 'FastAPI',
  nextjs: 'Next.js',
  nuxt: 'Nuxt',
  remix: 'Remix',
  sveltekit: 'SvelteKit',
  adonisjs: 'AdonisJS',
  express: 'Express',
  fastify: 'Fastify',
  hono: 'Hono',
  koa: 'Koa',
  hapi: 'hapi',
  vite: 'Vite',
  nodejs: 'Node.js',
  django: 'Django',
  flask: 'Flask',
  starlette: 'Starlette',
  litestar: 'Litestar',
  sanic: 'Sanic',
  aiohttp: 'aiohttp',
  tornado: 'Tornado',
  python: 'Python',
  go: 'Go',
  'java-maven': 'Java (Maven)',
  'java-gradle': 'Java (Gradle)',
  rust: 'Rust',
  rails: 'Ruby on Rails',
  ruby: 'Ruby',
  laravel: 'Laravel',
  php: 'PHP',
  dotnet: '.NET',
  docker: 'Docker',
};

/** Human name of the detected framework, for the PR title and body. */
export function frameworkLabel(settings: StackSettings): string {
  return FRAMEWORK_LABELS[settings.framework] ?? settings.framework;
}

/** Human name of the language runtime, for the PR body. */
export function runtimeLabel(settings: StackSettings): string {
  switch (settings.packageManager) {
    case 'npm':
    case 'pnpm':
    case 'yarn':
      return 'Node.js';
    case 'pip':
      return 'Python';
    case 'go':
      return 'Go';
    case 'maven':
    case 'gradle':
      return 'Java';
    case 'cargo':
      return 'Rust';
    case 'bundler':
      return 'Ruby';
    case 'composer':
      return 'PHP';
    case 'dotnet':
      return '.NET';
    case 'docker':
      return 'Docker';
  }
}

/** The stack needs the generated observability module and entry wiring (NestJS and FastAPI). */
export function hasObservabilityModule(settings: StackSettings): boolean {
  return settings.framework === 'nestjs' || settings.framework === 'fastapi';
}

/**
 * npm ci fails when the lockfile is out of sync with package.json. For npm projects
 * with a lockfile, the command falls back to npm install and prints a visible warning.
 * Returns null for other package managers and for projects without a lockfile.
 */
export function lockfileInstall(settings: StackSettings, omitDev: boolean): string | null {
  if (settings.packageManager !== 'npm' || !settings.lockfile) return null;
  const omit = omitDev ? ' --omit=dev' : '';
  return `npm ci${omit} || { echo "::warning title=Lockfile out of sync::${LOCKFILE_FALLBACK_WARNING}"; npm install${omit}; }`;
}

export function nodeProdInstall(settings: StackSettings): string {
  if (settings.packageManager === 'pnpm') return 'pnpm install --frozen-lockfile --prod';
  if (settings.packageManager === 'yarn') return 'yarn install --frozen-lockfile --production';
  return settings.lockfile ? 'npm ci --omit=dev' : 'npm install --omit=dev';
}

/** Install command for the CI workflow and the Docker build. */
export function installCommand(settings: StackSettings): string {
  const command = lockfileInstall(settings, false) ?? settings.installCommand;
  // A checked-out gradlew can lack the executable bit.
  return settings.packageManager === 'gradle' ? `chmod +x gradlew && ${command}` : command;
}

/** `node dist/main.js` becomes `["node", "--enable-source-maps", "dist/main.js"]` in the CMD. */
export function startArgs(startCommand: string): string[] {
  const [runtime, ...rest] = startCommand.split(/\s+/);
  return [runtime, '--enable-source-maps', ...rest];
}

/**
 * The `uses:` steps that install the language toolchain in the CI workflow.
 * Indented for the `steps:` list of the workflow template.
 */
export function workflowSetupLines(settings: StackSettings, snapshot: RepoSnapshot): string[] {
  const version = settings.runtimeVersion;
  switch (settings.packageManager) {
    case 'npm':
    case 'pnpm':
    case 'yarn':
      return [
        '      - name: Set up Node.js',
        '        uses: actions/setup-node@v4',
        '        with:',
        `          node-version: "${version}"`,
        ...(settings.packageManager === 'npm' && settings.lockfile ? ['          cache: npm'] : []),
        ...(settings.packageManager === 'npm'
          ? []
          : ['', '      - name: Enable corepack', '        run: corepack enable']),
      ];
    case 'pip': {
      const dependencyFile = ['requirements.txt', 'pyproject.toml'].find(
        (path) => snapshot.files[path] != null,
      );
      return [
        '      - name: Set up Python',
        '        uses: actions/setup-python@v5',
        '        with:',
        `          python-version: "${version}"`,
        ...(dependencyFile
          ? ['          cache: pip', `          cache-dependency-path: ${dependencyFile}`]
          : []),
      ];
    }
    case 'go':
      return [
        '      - name: Set up Go',
        '        uses: actions/setup-go@v5',
        '        with:',
        `          go-version: "${version}"`,
      ];
    case 'maven':
    case 'gradle':
      return [
        '      - name: Set up Java',
        '        uses: actions/setup-java@v4',
        '        with:',
        '          distribution: temurin',
        `          java-version: "${version}"`,
        `          cache: ${settings.packageManager}`,
      ];
    case 'bundler':
      return [
        '      - name: Set up Ruby',
        '        uses: ruby/setup-ruby@v1',
        '        with:',
        `          ruby-version: "${version}"`,
        '          bundler-cache: true',
      ];
    case 'composer':
      return [
        '      - name: Set up PHP',
        '        uses: shivammathur/setup-php@v2',
        '        with:',
        `          php-version: "${version}"`,
        '          tools: composer',
      ];
    case 'dotnet':
      return [
        '      - name: Set up .NET',
        '        uses: actions/setup-dotnet@v4',
        '        with:',
        `          dotnet-version: "${version}.x"`,
      ];
    case 'cargo':
    case 'docker':
      // GitHub-hosted Ubuntu runners ship a stable Rust toolchain. A Docker-only
      // repository has no toolchain to install.
      return [];
  }
}

export type GenericDockerfile = {
  /** Template path under templates/. */
  template: string;
  values: Record<string, string>;
  purpose: string;
};

export type GenericProfile = {
  /** Null when the repository's own Dockerfile is used as is. */
  dockerfile: GenericDockerfile | null;
  blockers: string[];
  manualSteps: string[];
};

const OBSERVABILITY_STEP =
  'OpsIntel did not change your application code. To see metrics and logs in OpsIntel, expose `GET /health`, serve Prometheus metrics at `/metrics`, and write logs as JSON to stdout.';

/**
 * Dockerfile inputs, blockers and manual steps for every stack other than
 * NestJS and FastAPI. A blocker means the generated Dockerfile would not build.
 */
export function genericProfile(
  settings: StackSettings,
  snapshot: RepoSnapshot,
  appName: string,
): GenericProfile {
  const common = {
    APP_NAME: appName,
    APP_VERSION: settings.appVersion,
    PORT: String(settings.port),
    FRAMEWORK_LABEL: frameworkLabel(settings),
  };
  const profile: GenericProfile = { dockerfile: null, blockers: [], manualSteps: [] };

  switch (settings.packageManager) {
    case 'docker':
      profile.manualSteps.push(
        'This repository already has a Dockerfile, so OpsIntel added only the CI workflow. The workflow builds that Dockerfile as it is.',
        OBSERVABILITY_STEP,
      );
      return profile;
    case 'npm':
    case 'pnpm':
    case 'yarn':
      return nodeProfile(settings, snapshot, common, profile);
    case 'pip':
      return pythonProfile(settings, snapshot, common, profile);
    case 'go':
      return goProfile(settings, snapshot, common, profile);
    case 'maven':
    case 'gradle':
      return javaProfile(settings, snapshot, common, profile);
    case 'cargo':
      return rustProfile(snapshot, common, profile);
    case 'bundler':
      return rubyProfile(settings, common, profile);
    case 'composer':
      return phpProfile(settings, common, profile);
    case 'dotnet':
      return dotnetProfile(settings, snapshot, common, profile);
  }
}

type Common = Record<'APP_NAME' | 'APP_VERSION' | 'PORT' | 'FRAMEWORK_LABEL', string>;

function nodeProfile(
  settings: StackSettings,
  snapshot: RepoSnapshot,
  common: Common,
  profile: GenericProfile,
): GenericProfile {
  const scripts = readScripts(snapshot);
  const entry = settings.entryFile;
  const runsFromSource = entry !== null && /\.(?:ts|tsx|mts|cts)$/.test(entry);
  if (!scripts.start && (entry === null || runsFromSource)) {
    profile.blockers.push(
      'package.json has no "start" script, and there is no plain .js entry file (index.js, server.js or app.js) to run. The image needs one of them to start the app.',
    );
    return profile;
  }
  const manifests = settings.lockfile ? `package.json ${settings.lockfile}` : 'package.json';
  const cmd = scripts.start ? ['npm', 'run', 'start'] : ['node', entry as string];
  profile.dockerfile = {
    template: 'generic/node.Dockerfile.tmpl',
    values: {
      ...common,
      NODE_VERSION: settings.runtimeVersion,
      COREPACK_LINE: settings.packageManager === 'npm' ? '' : 'RUN corepack enable',
      MANIFESTS: manifests,
      INSTALL_CMD: installCommand(settings),
      BUILD_LINE: settings.buildCommand ? `RUN ${settings.buildCommand}` : '',
      PRUNE_CMD: pruneCommand(settings),
      CMD_JSON: JSON.stringify(cmd),
    },
    purpose:
      'Multi-stage build. Stage 1 installs, builds and removes dev dependencies, and stage 2 runs the start script as a non-root user.',
  };
  profile.manualSteps.push(OBSERVABILITY_STEP);
  if (!settings.testCommand) {
    profile.manualSteps.push('No test script was found, so the workflow builds the image without running tests.');
  }
  return profile;
}

function pythonProfile(
  settings: StackSettings,
  snapshot: RepoSnapshot,
  common: Common,
  profile: GenericProfile,
): GenericProfile {
  const hasRequirements = snapshot.files['requirements.txt'] != null;
  const isDjango = settings.framework === 'django';
  if (!settings.entryFile) {
    profile.blockers.push(
      'No Python entry file found. Expected manage.py, app.py, main.py or app/main.py.',
    );
    return profile;
  }
  profile.dockerfile = {
    template: 'generic/python.Dockerfile.tmpl',
    values: {
      ...common,
      PY_VERSION: settings.runtimeVersion,
      PRE_INSTALL_COPY: hasRequirements ? 'COPY requirements.txt ./' : 'COPY . .',
      PIP_INSTALL: `pip install --no-cache-dir --prefix=/install ${hasRequirements ? '-r requirements.txt' : '.'}`,
      CMD_JSON: JSON.stringify((settings.startCommand ?? `python ${settings.entryFile}`).split(/\s+/)),
    },
    purpose:
      'Multi-stage build. Stage 1 installs dependencies into a prefix, and stage 2 runs the app as a non-root user.',
  };
  profile.manualSteps.push(
    `The container starts with \`${settings.startCommand}\`. ${isDjango
      ? 'That is the Django development server. Switch to gunicorn or uvicorn before sending real traffic.'
      : 'Check that it listens on 0.0.0.0 and the port the image exposes, or change the CMD in the Dockerfile.'
    }`,
    OBSERVABILITY_STEP,
  );
  if (!settings.testCommand) {
    profile.manualSteps.push('No test runner was found, so the workflow builds the image without running tests.');
  }
  return profile;
}

function goProfile(
  settings: StackSettings,
  snapshot: RepoSnapshot,
  common: Common,
  profile: GenericProfile,
): GenericProfile {
  if (snapshot.files['main.go'] == null) {
    profile.blockers.push(
      'No main.go at the repository root. The generated Dockerfile builds the root package. Apps that keep main under cmd/ are not supported yet.',
    );
    return profile;
  }
  profile.dockerfile = {
    template: 'generic/go.Dockerfile.tmpl',
    values: { ...common, GO_VERSION: settings.runtimeVersion },
    purpose: 'Multi-stage build. Stage 1 compiles a static binary, and stage 2 runs it on Alpine as a non-root user.',
  };
  profile.manualSteps.push(
    'The image sets the `PORT` environment variable. Make the app listen on it, or on the port the image exposes.',
    OBSERVABILITY_STEP,
  );
  return profile;
}

function javaProfile(
  settings: StackSettings,
  snapshot: RepoSnapshot,
  common: Common,
  profile: GenericProfile,
): GenericProfile {
  const isMaven = settings.packageManager === 'maven';
  if (!isMaven && snapshot.files['gradlew'] == null) {
    profile.blockers.push(
      'No Gradle wrapper (gradlew) at the repository root. Add it with `gradle wrapper` and commit it, then retry.',
    );
    return profile;
  }
  const javaVersion = Number(settings.runtimeVersion) >= 8 ? settings.runtimeVersion : '21';
  profile.dockerfile = {
    template: 'generic/java.Dockerfile.tmpl',
    values: {
      ...common,
      JAVA_VERSION: javaVersion,
      BUILDER_IMAGE: isMaven
        ? `maven:3.9-eclipse-temurin-${javaVersion}`
        : `eclipse-temurin:${javaVersion}-jdk`,
      BUILD_RUN: isMaven
        ? `RUN ${settings.buildCommand ?? 'mvn package -DskipTests'}`
        : `RUN chmod +x gradlew && ${settings.buildCommand ?? './gradlew build -x test'}`,
      JAR_FIND: isMaven
        ? "find target -maxdepth 1 -name '*.jar' ! -name 'original-*' ! -name '*-sources.jar' ! -name '*-javadoc.jar'"
        : "find build/libs -maxdepth 1 -name '*.jar' ! -name '*-plain.jar' ! -name '*-sources.jar' ! -name '*-javadoc.jar'",
    },
    purpose:
      'Multi-stage build. Stage 1 builds the jar, and stage 2 runs it on a JRE as a non-root user.',
  };
  profile.manualSteps.push(
    `The image runs the first runnable jar in \`${isMaven ? 'target/' : 'build/libs/'}\`. For a multi-module build, point the Dockerfile at the module that holds the application.`,
    'The image sets the `PORT` environment variable. Spring Boot reads `SERVER_PORT`, so set `server.port=${PORT:8080}` in your configuration if the app does not listen on the exposed port.',
    OBSERVABILITY_STEP,
  );
  return profile;
}

function rustProfile(
  snapshot: RepoSnapshot,
  common: Common,
  profile: GenericProfile,
): GenericProfile {
  const name = cargoPackageName(snapshot.files['Cargo.toml'] ?? '');
  if (!name) {
    profile.blockers.push(
      'Cargo.toml has no [package] name. Workspace roots are not supported yet, because the Dockerfile needs the binary name.',
    );
    return profile;
  }
  profile.dockerfile = {
    template: 'generic/rust.Dockerfile.tmpl',
    values: { ...common, BIN_NAME: name },
    purpose:
      'Multi-stage build. Stage 1 compiles in release mode, and stage 2 runs the binary on Debian as a non-root user.',
  };
  profile.manualSteps.push(
    `The Dockerfile copies \`target/release/${name}\`. If your \`[[bin]]\` sets a different name, update it.`,
    OBSERVABILITY_STEP,
  );
  return profile;
}

function rubyProfile(settings: StackSettings, common: Common, profile: GenericProfile): GenericProfile {
  const isRails = settings.framework === 'rails';
  profile.dockerfile = {
    template: 'generic/ruby.Dockerfile.tmpl',
    values: {
      ...common,
      RUBY_VERSION: settings.runtimeVersion,
      CMD_JSON: JSON.stringify((settings.startCommand ?? 'bundle exec ruby app.rb').split(/\s+/)),
    },
    purpose: 'Installs gems with Bundler and runs the app as a non-root user.',
  };
  profile.manualSteps.push(
    `The container starts with \`${settings.startCommand}\`.${isRails
      ? ' Rails needs `RAILS_ENV=production` and `SECRET_KEY_BASE` at runtime. Provide them through your deploy environment, not the image.'
      : ' Check that it listens on 0.0.0.0 and the port the image exposes.'
    }`,
    OBSERVABILITY_STEP,
  );
  return profile;
}

function phpProfile(settings: StackSettings, common: Common, profile: GenericProfile): GenericProfile {
  profile.dockerfile = {
    template: 'generic/php.Dockerfile.tmpl',
    values: {
      ...common,
      PHP_VERSION: settings.runtimeVersion,
      CMD_JSON: JSON.stringify((settings.startCommand ?? 'php -S 0.0.0.0:8000').split(/\s+/)),
    },
    purpose:
      'Multi-stage build. Stage 1 installs production Composer dependencies, and stage 2 runs the app on the PHP CLI image as a non-root user.',
  };
  profile.manualSteps.push(
    `The container starts with \`${settings.startCommand}\`, a built-in development server. Use PHP-FPM or Apache for real traffic.`,
    'The image has no extra PHP extensions. Add `docker-php-ext-install` lines to the Dockerfile for the extensions your app needs.',
    OBSERVABILITY_STEP,
  );
  return profile;
}

function dotnetProfile(
  settings: StackSettings,
  snapshot: RepoSnapshot,
  common: Common,
  profile: GenericProfile,
): GenericProfile {
  const projects = dotnetProjectFiles(snapshot);
  if (projects.length !== 1) {
    profile.blockers.push(
      projects.length === 0
        ? '.NET onboarding needs exactly one .csproj, .fsproj or .vbproj file at the repository root. None was found.'
        : `.NET onboarding needs exactly one project file at the repository root. Found ${projects.length}: ${projects.join(', ')}.`,
    );
    return profile;
  }
  profile.dockerfile = {
    template: 'generic/dotnet.Dockerfile.tmpl',
    values: { ...common, DOTNET_VERSION: settings.runtimeVersion },
    purpose:
      'Multi-stage build. Stage 1 publishes the project, and stage 2 runs it on the ASP.NET runtime image as a non-root user.',
  };
  profile.manualSteps.push(
    `The workflow and Dockerfile use .NET ${settings.runtimeVersion}. If \`${projects[0]}\` targets another version, add a global.json or update both.`,
    OBSERVABILITY_STEP,
  );
  return profile;
}

function pruneCommand(settings: StackSettings): string {
  if (settings.packageManager === 'pnpm') return 'pnpm prune --prod';
  if (settings.packageManager === 'yarn') return 'yarn install --frozen-lockfile --production';
  return 'npm prune --omit=dev';
}

function readScripts(snapshot: RepoSnapshot): Record<string, string> {
  try {
    const pkg = JSON.parse(snapshot.files['package.json'] ?? '{}') as {
      scripts?: Record<string, string>;
    };
    return pkg.scripts ?? {};
  } catch {
    return {};
  }
}
