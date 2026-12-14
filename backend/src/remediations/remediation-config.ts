/**
 * Runtime settings for recommendations, safety rules, rollback execution and
 * verification. Every value has a documented default and an environment
 * variable (see docs/REMEDIATION.md and backend/.env.example).
 */
export interface RemediationConfig {
  /** Minutes a pending remediation stays open before it expires. */
  ttlMinutes: number;
  /** Minimum top-suspect score (ranker points) before a rollback is recommended. */
  rollbackMinSuspectScore: number;
  /** Rollbacks allowed per project inside the flap window. */
  rollbackMaxPerWindow: number;
  /** Anti-flapping window length. */
  rollbackWindowMinutes: number;
  /** How long to wait for a GitHub-dispatched rollback to show up as a successful release. */
  rollbackDeployTimeoutMinutes: number;
  /** Poll interval while waiting for that release. */
  rollbackDeployPollMs: number;
  health: {
    retries: number;
    retryDelayMs: number;
    timeoutMs: number;
  };
  recovery: {
    /** Post-rollback window measured for 5xx share and error-log rate. */
    windowMinutes: number;
    /** Current value may be up to baseline * maxRatio + slack. */
    maxRatio: number;
    /** Absolute 5xx share slack (0.005 = 0.5 percentage points). */
    shareSlack: number;
    /** Absolute error-log slack, in errors per minute. */
    errorSlackPerMinute: number;
  };
  /** Per-project rollout lock lifetime. Must exceed the longest rollback. */
  lockTtlMinutes: number;
  github: {
    /** workflow_dispatch input that receives the rollback image tag. */
    imageInput: string;
  };
  localCompose: {
    enabled: boolean;
    file: string | null;
    service: string | null;
    /** Environment variable the compose file reads for the image tag. */
    imageTagVariable: string;
  };
  /** Fix-PR generation (see docs/FIXPR.md). Optional so older test fixtures still type-check. */
  fixPr?: FixPrConfig;
}

/** Settings for fix-PR attempts. Off unless FIXPR_ENABLED is true and the project also opts in. */
export interface FixPrConfig {
  /** Environment switch. A project must also set fixPrEnabled. */
  enabled: boolean;
  /** Attempts started per project per UTC day. 0 blocks every attempt. */
  dailyLimitPerProject: number;
  /** Files a patch may touch. */
  maxFiles: number;
  /** Added plus removed lines a patch may contain. */
  maxChangedLines: number;
  /** Wall-clock budget for one attempt. */
  maxRuntimeMinutes: number;
  installTimeoutSeconds: number;
  testTimeoutSeconds: number;
  /** Stored output per test run, in characters. */
  outputMaxChars: number;
  /** Characters of file and log context sent to the model, per attempt. */
  contextMaxChars: number;
  sandbox: {
    dockerBin: string;
    nodeImage: string;
    pythonImage: string;
    /** Docker memory limit, for example 1g. */
    memory: string;
    cpus: string;
    pidsLimit: number;
  };
}

const IMAGE_NAME = /^[a-z0-9][a-z0-9._/:@-]{0,199}$/;
const MEMORY = /^\d{1,6}[bkmg]?$/i;
const CPUS = /^\d{1,2}(\.\d{1,2})?$/;

function image(get: ConfigGetter, key: string, fallback: string): string {
  const value = str(get, key, fallback);
  return IMAGE_NAME.test(value) ? value : fallback;
}

export function loadFixPrConfig(get: ConfigGetter): FixPrConfig {
  const memory = str(get, 'FIXPR_SANDBOX_MEMORY', '1g');
  const cpus = str(get, 'FIXPR_SANDBOX_CPUS', '1');
  return {
    enabled: bool(get, 'FIXPR_ENABLED', false),
    dailyLimitPerProject: num(get, 'FIXPR_DAILY_LIMIT_PER_PROJECT', 3),
    maxFiles: num(get, 'FIXPR_MAX_FILES', 3),
    maxChangedLines: num(get, 'FIXPR_MAX_CHANGED_LINES', 80),
    maxRuntimeMinutes: num(get, 'FIXPR_MAX_RUNTIME_MINUTES', 30),
    installTimeoutSeconds: num(get, 'FIXPR_INSTALL_TIMEOUT_SECONDS', 600),
    testTimeoutSeconds: num(get, 'FIXPR_TEST_TIMEOUT_SECONDS', 300),
    outputMaxChars: num(get, 'FIXPR_OUTPUT_MAX_CHARS', 8000),
    contextMaxChars: num(get, 'FIXPR_CONTEXT_MAX_CHARS', 24000),
    sandbox: {
      dockerBin: str(get, 'FIXPR_DOCKER_BIN', 'docker'),
      nodeImage: image(get, 'FIXPR_SANDBOX_NODE_IMAGE', 'node:22-alpine'),
      pythonImage: image(get, 'FIXPR_SANDBOX_PYTHON_IMAGE', 'python:3.12-slim'),
      memory: MEMORY.test(memory) ? memory : '1g',
      cpus: CPUS.test(cpus) ? cpus : '1',
      pidsLimit: num(get, 'FIXPR_SANDBOX_PIDS_LIMIT', 256),
    },
  };
}

type ConfigGetter = (key: string) => unknown;

function num(get: ConfigGetter, key: string, fallback: number): number {
  const raw = get(key);
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function str(get: ConfigGetter, key: string, fallback: string): string {
  const raw = get(key);
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : fallback;
}

function bool(get: ConfigGetter, key: string, fallback: boolean): boolean {
  const raw = get(key);
  if (raw === undefined || raw === null || raw === '') return fallback;
  return String(raw).toLowerCase() === 'true';
}

export function loadRemediationConfig(get: ConfigGetter): RemediationConfig {
  return {
    ttlMinutes: num(get, 'REMEDIATION_TTL_MINUTES', 120),
    rollbackMinSuspectScore: num(get, 'REMEDIATION_ROLLBACK_MIN_SUSPECT_SCORE', 40),
    rollbackMaxPerWindow: num(get, 'REMEDIATION_ROLLBACK_MAX_PER_WINDOW', 2),
    rollbackWindowMinutes: num(get, 'REMEDIATION_ROLLBACK_WINDOW_MINUTES', 60),
    rollbackDeployTimeoutMinutes: num(get, 'REMEDIATION_ROLLBACK_DEPLOY_TIMEOUT_MINUTES', 15),
    rollbackDeployPollMs: num(get, 'REMEDIATION_ROLLBACK_DEPLOY_POLL_MS', 15_000),
    health: {
      retries: num(get, 'REMEDIATION_HEALTH_RETRIES', 5),
      retryDelayMs: num(get, 'REMEDIATION_HEALTH_RETRY_DELAY_MS', 5_000),
      timeoutMs: num(get, 'REMEDIATION_HEALTH_TIMEOUT_MS', 5_000),
    },
    recovery: {
      windowMinutes: num(get, 'REMEDIATION_RECOVERY_WINDOW_MINUTES', 5),
      maxRatio: num(get, 'REMEDIATION_RECOVERY_MAX_RATIO', 1.5),
      shareSlack: num(get, 'REMEDIATION_RECOVERY_SHARE_SLACK', 0.005),
      errorSlackPerMinute: num(get, 'REMEDIATION_RECOVERY_ERROR_SLACK_PER_MINUTE', 0.5),
    },
    lockTtlMinutes: num(get, 'REMEDIATION_LOCK_TTL_MINUTES', 30),
    github: {
      imageInput: str(get, 'REMEDIATION_WORKFLOW_IMAGE_INPUT', 'image_tag'),
    },
    localCompose: {
      enabled: bool(get, 'LOCAL_COMPOSE_ROLLBACK_ENABLED', false),
      file: str(get, 'LOCAL_COMPOSE_FILE', '') || null,
      service: str(get, 'LOCAL_COMPOSE_SERVICE', '') || null,
      imageTagVariable: str(get, 'LOCAL_COMPOSE_IMAGE_TAG_VARIABLE', 'OPSINTEL_IMAGE_TAG'),
    },
    fixPr: loadFixPrConfig(get),
  };
}
