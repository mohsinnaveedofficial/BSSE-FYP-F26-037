/** Name of the generated workflow. Validation matches workflow_run events by this name. */
export const ONBOARDING_WORKFLOW_NAME = 'OpsIntel CI';

export const ONBOARDING_BRANCH_PREFIX = 'opsintel/onboarding-';
export const ONBOARDING_QUEUE = 'onboarding';

export const DOCKERFILE_PATH = 'Dockerfile';
export const DOCKERFILE_ALT_PATH = 'Dockerfile.opsintel';
export const WORKFLOW_PATH = '.github/workflows/opsintel-ci.yml';
export const WORKFLOW_ALT_PATH = '.github/workflows/opsintel-ci.generated.yml';

export const NEST_OBSERVABILITY_DIR = 'src/observability';
export const FASTAPI_OBSERVABILITY_DIR = 'observability';

/** Dependencies the generated NestJS module needs. Added only when missing. */
export const NEST_DEPENDENCIES: Record<string, string> = {
  'prom-client': '^15.1.3',
  pino: '^9.0.0',
};

/** Requirements the generated FastAPI module needs. Appended only when missing. */
export const FASTAPI_REQUIREMENTS: Record<string, string> = {
  // Same pin as the bench FastAPI demo. Requests are instrumented directly with
  // prometheus_client so the status label is the full code, as the detector expects.
  'prometheus-client': '0.21.1',
  uvicorn: '0.34.0',
};

/** Files read from the default branch to detect the stack and plan the PR. */
export const SNAPSHOT_PATHS = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'nest-cli.json',
  'src/main.ts',
  'src/index.ts',
  'src/server.ts',
  'src/app.ts',
  'index.js',
  'server.js',
  'app.js',
  'requirements.txt',
  'pyproject.toml',
  'app/main.py',
  'main.py',
  'app.py',
  'manage.py',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'Cargo.toml',
  'Gemfile',
  'composer.json',
  'global.json',
  'main.go',
  'gradlew',
  DOCKERFILE_PATH,
  DOCKERFILE_ALT_PATH,
  WORKFLOW_PATH,
  WORKFLOW_ALT_PATH,
  `${NEST_OBSERVABILITY_DIR}/index.ts`,
  `${NEST_OBSERVABILITY_DIR}/logger.ts`,
  `${NEST_OBSERVABILITY_DIR}/metrics.ts`,
  'app/observability/__init__.py',
  'app/observability/json_logging.py',
  'app/observability/metrics.py',
  'observability/__init__.py',
  'observability/json_logging.py',
  'observability/metrics.py',
];

export const DEFAULT_VALIDATION_TIMEOUT_MINUTES = 30;
