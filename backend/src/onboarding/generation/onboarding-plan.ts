import { ProjectStack } from '../../projects/enums/project-stack.enum';
import {
  DOCKERFILE_ALT_PATH,
  DOCKERFILE_PATH,
  FASTAPI_OBSERVABILITY_DIR,
  FASTAPI_REQUIREMENTS,
  NEST_DEPENDENCIES,
  NEST_OBSERVABILITY_DIR,
  ONBOARDING_WORKFLOW_NAME,
  WORKFLOW_ALT_PATH,
  WORKFLOW_PATH,
} from '../onboarding.constants';
import { RepoSnapshot, StackDetection, StackSettings } from '../onboarding.types';
import {
  appendRequirements,
  patchFastApiEntry,
  patchNestMain,
  patchPackageJson,
} from './entry-patch';
import { renderTemplate } from './render';
import { unifiedDiff } from './line-diff';

export type PlannedFile = {
  path: string;
  /**
   * create: new file. create-alternative: the existing file at `existingPath`
   * was left alone, and this file is the generated one. patch: an existing file
   * with lines added.
   */
  action: 'create' | 'create-alternative' | 'patch';
  content: string;
  existingPath: string | null;
  /** Diff from the existing content to `content`. Null for new files. */
  diff: string | null;
  purpose: string;
};

export type OnboardingPlan = {
  files: PlannedFile[];
  /** Changes the developer must make by hand. These do not stop the PR. */
  manualSteps: string[];
  /** Problems that stop the PR from opening. */
  blockers: string[];
};

export type PlanInput = {
  appName: string;
  defaultBranch: string;
  detection: StackDetection;
  snapshot: RepoSnapshot;
};

type Context = {
  plan: OnboardingPlan;
  snapshot: RepoSnapshot;
  settings: StackSettings;
  appName: string;
  defaultBranch: string;
};

const BRANCH_NAME = /^[\w./-]+$/;

/**
 * Turns the detected stack and the default branch's files into the files to
 * change in the onboarding PR. Existing Dockerfile and workflow files are never
 * overwritten: the generated copy goes under an alternative name and the diff
 * is shown. Pure: it reads only the snapshot.
 */
export function buildOnboardingPlan(input: PlanInput): OnboardingPlan {
  const plan: OnboardingPlan = { files: [], manualSteps: [], blockers: [] };
  const { settings } = input.detection;
  if (input.detection.stack === ProjectStack.UNKNOWN || !settings) {
    plan.blockers.push(input.detection.reason ?? 'This stack is not supported yet.');
    return plan;
  }
  if (!BRANCH_NAME.test(input.defaultBranch)) {
    plan.blockers.push(`Default branch name "${input.defaultBranch}" has characters this planner does not support.`);
    return plan;
  }
  const ctx: Context = {
    plan,
    snapshot: input.snapshot,
    settings,
    appName: sanitizeAppName(input.appName),
    defaultBranch: input.defaultBranch,
  };
  if (settings.framework === 'nestjs') {
    planNestJs(ctx);
  } else {
    planFastApi(ctx);
  }
  return plan;
}

export function pullRequestTitle(detection: StackDetection): string {
  const framework = detection.settings?.framework === 'fastapi' ? 'FastAPI' : 'NestJS';
  return `Add OpsIntel onboarding for ${framework} (Dockerfile, CI, metrics and logs)`;
}

export function pullRequestBody(
  plan: OnboardingPlan,
  detection: StackDetection,
  appName: string,
): string {
  const lines = [
    `This pull request was opened by OpsIntel onboarding for \`${appName}\`.`,
    '',
    'OpsIntel checks this pull request by watching the "OpsIntel CI" workflow run. The repository is marked validated when that run passes.',
    '',
    '### Files',
    '',
    ...plan.files.map((file) => {
      const action =
        file.action === 'create'
          ? 'new'
          : file.action === 'patch'
            ? 'updated'
            : `new, alongside \`${file.existingPath}\` (existing file left unchanged)`;
      return `- \`${file.path}\` (${action}): ${file.purpose}`;
    }),
  ];
  if (plan.manualSteps.length > 0) {
    lines.push('', '### Manual steps', '', ...plan.manualSteps.map((step) => `- ${step}`));
  }
  const settings = detection.settings;
  if (settings) {
    lines.push(
      '',
      '### Detected settings',
      '',
      `- Stack: ${settings.framework === 'fastapi' ? 'FastAPI' : 'NestJS'}`,
      `- Runtime: ${settings.framework === 'fastapi' ? 'Python' : 'Node.js'} ${settings.runtimeVersion} (from ${settings.runtimeVersionSource})`,
      `- Install: \`${settings.installCommand}\``,
      `- Build: ${settings.buildCommand ? `\`${settings.buildCommand}\`` : 'none'}`,
      `- Test: ${settings.testCommand ? `\`${settings.testCommand}\`` : 'none (no test script found)'}`,
      `- Port: ${settings.port} (${settings.portSource === 'source' ? 'from source' : 'default'})`,
    );
    if (settings.packageManager === 'npm' && settings.lockfile) {
      lines.push(
        '',
        '### Lockfile check',
        '',
        `- Installs run \`npm ci\`. If \`${settings.lockfile}\` is out of sync with \`package.json\`, the workflow and the Docker build fall back to \`npm install\` and show a warning.`,
        '- A fallback install does not fail the build, but it can pull different dependency versions than the lockfile pins. Regenerate the lockfile with `npm install` and commit it to make the check clean.',
      );
    }
  }
  lines.push(
    '',
    '### Notes',
    '',
    '- The image runs as a non-root user and contains no secrets. Secrets stay in your CI environment.',
    '- `/metrics` and `/health` answer without authentication. Restrict `/metrics` at the network level.',
    '- Pushes to the default branch publish `ghcr.io/<owner>/<repo>:<commit SHA>` and record a GitHub Deployment.',
    '- To redeploy an existing image, run the "OpsIntel CI" workflow manually and set `image_tag` to its commit SHA.',
  );
  return lines.join('\n');
}

function planNestJs(ctx: Context): void {
  const { snapshot, settings, plan } = ctx;
  if (!settings.buildCommand) {
    plan.blockers.push(
      'package.json has no "build" script. The Dockerfile needs one to compile dist/.',
    );
  }
  const mainSource = snapshot.files['src/main.ts'] ?? null;
  if (mainSource === null) {
    plan.blockers.push(
      'src/main.ts was not found. NestJS onboarding expects the entry file at src/main.ts.',
    );
  }
  const packageSource = snapshot.files['package.json'] ?? null;
  if (packageSource === null) {
    plan.blockers.push('package.json was not found.');
  }
  if (plan.blockers.length > 0) {
    return;
  }

  const manifests = settings.lockfile ? `package.json ${settings.lockfile}` : 'package.json';
  const dockerfilePath = placeGenerated(ctx, {
    path: DOCKERFILE_PATH,
    altPath: DOCKERFILE_ALT_PATH,
    content: renderTemplate('nestjs/Dockerfile.tmpl', {
      APP_NAME: ctx.appName,
      NODE_VERSION: settings.runtimeVersion,
      APP_VERSION: settings.appVersion,
      PORT: String(settings.port),
      MANIFESTS: manifests,
      COREPACK_LINE: settings.packageManager === 'npm' ? '' : 'RUN corepack enable',
      INSTALL_CMD: lockfileInstall(settings, false) ?? settings.installCommand,
      PROD_INSTALL_CMD: lockfileInstall(settings, true) ?? nodeProdInstall(settings),
      BUILD_CMD: settings.buildCommand ?? 'npm run build',
      NEST_CLI_LINE: snapshot.files['nest-cli.json'] != null ? 'COPY nest-cli.json ./' : '',
      CMD_JSON: JSON.stringify(startArgs(settings.startCommand ?? 'node dist/main.js')),
    }),
    purpose:
      'Multi-stage build. Stage 1 compiles, stage 2 runs as a non-root user with production dependencies only.',
  });

  placeGenerated(ctx, {
    path: WORKFLOW_PATH,
    altPath: WORKFLOW_ALT_PATH,
    content: renderWorkflow(ctx, dockerfilePath),
    purpose: `Runs on pull requests (build and test) and on pushes to ${ctx.defaultBranch} (build, push to GHCR, record a GitHub Deployment). Also supports a manual redeploy by image tag.`,
  });

  for (const name of ['index.ts', 'logger.ts', 'metrics.ts']) {
    placeNewFile(ctx, `${NEST_OBSERVABILITY_DIR}/${name}`, renderTemplate(`nestjs/observability/${name}.tmpl`, {
      APP_NAME: ctx.appName,
      APP_VERSION: settings.appVersion,
    }), 'Prometheus /metrics (prom-client), /health, and JSON request and error logs (pino).');
  }

  const pkg = patchPackageJson(packageSource!, NEST_DEPENDENCIES);
  if (pkg.status === 'manual') {
    plan.blockers.push(pkg.reason);
  } else if (pkg.status === 'patched') {
    plan.files.push(patchedFile('package.json', packageSource!, pkg.content, `Adds ${(pkg.added ?? []).join(' and ')} to dependencies.`));
  }

  const entry = patchNestMain(mainSource!, './observability');
  if (entry.status === 'patched') {
    plan.files.push(patchedFile('src/main.ts', mainSource!, entry.content, 'Calls setupObservability(app) once, before app.listen().'));
  } else if (entry.status === 'manual') {
    plan.manualSteps.push(
      `Wire the observability module in src/main.ts: add \`import { setupObservability } from './observability';\` and call \`setupObservability(app);\` right after the app is created. (${entry.reason})`,
    );
  }
}

function planFastApi(ctx: Context): void {
  const { snapshot, settings, plan } = ctx;
  const requirementsSource = snapshot.files['requirements.txt'] ?? null;
  if (requirementsSource === null) {
    plan.blockers.push(
      'FastAPI onboarding needs requirements.txt. Projects that only use pyproject.toml are not supported yet.',
    );
  }
  if (!settings.entryFile) {
    plan.blockers.push(
      'No FastAPI app found. Expected "app = FastAPI(" in app/main.py or main.py.',
    );
  }
  if (plan.blockers.length > 0 || !settings.entryFile) {
    return;
  }

  const entryFile = settings.entryFile;
  const entrySource = snapshot.files[entryFile] ?? '';
  const packageDir = entryFile.includes('/') ? entryFile.slice(0, entryFile.lastIndexOf('/')) : '';
  const observabilityDir = packageDir ? `${packageDir}/${FASTAPI_OBSERVABILITY_DIR}` : FASTAPI_OBSERVABILITY_DIR;
  const observabilityModule = observabilityDir.replace(/\//g, '.');
  const entryModule = entryFile.replace(/\.py$/, '').replace(/\//g, '.');
  const copySource = packageDir
    ? `COPY ${packageDir} ./${packageDir}`
    : `COPY *.py ./\nCOPY ${FASTAPI_OBSERVABILITY_DIR} ./${FASTAPI_OBSERVABILITY_DIR}`;

  const dockerfilePath = placeGenerated(ctx, {
    path: DOCKERFILE_PATH,
    altPath: DOCKERFILE_ALT_PATH,
    content: renderTemplate('fastapi/Dockerfile.tmpl', {
      APP_NAME: ctx.appName,
      PY_VERSION: settings.runtimeVersion,
      APP_VERSION: settings.appVersion,
      PORT: String(settings.port),
      COPY_SOURCE_LINES: copySource,
      MODULE: entryModule,
    }),
    purpose:
      'Multi-stage build. Dependencies install into a prefix in stage 1, and stage 2 runs uvicorn as a non-root user.',
  });

  placeGenerated(ctx, {
    path: WORKFLOW_PATH,
    altPath: WORKFLOW_ALT_PATH,
    content: renderWorkflow(ctx, dockerfilePath),
    purpose: `Runs on pull requests (install, pytest if listed, Docker build) and on pushes to ${ctx.defaultBranch} (build, push to GHCR, record a GitHub Deployment). Also supports a manual redeploy by image tag.`,
  });

  for (const name of ['__init__.py', 'json_logging.py', 'metrics.py']) {
    placeNewFile(ctx, `${observabilityDir}/${name}`, renderTemplate(`fastapi/observability/${name}.tmpl`, {
      APP_NAME: ctx.appName,
      APP_VERSION: settings.appVersion,
    }), 'Prometheus /metrics (prometheus-fastapi-instrumentator), /health, and JSON request and error logs.');
  }

  const requirements = appendRequirements(requirementsSource!, FASTAPI_REQUIREMENTS);
  if (requirements.status === 'patched') {
    plan.files.push(patchedFile('requirements.txt', requirementsSource!, requirements.content, `Adds ${(requirements.added ?? []).join(', ')} (pinned).`));
  }

  const entry = patchFastApiEntry(entrySource, observabilityModule);
  if (entry.status === 'patched') {
    plan.files.push(patchedFile(entryFile, entrySource, entry.content, `Imports and calls setup_observability(app) right after the app is created.`));
  } else if (entry.status === 'manual') {
    plan.manualSteps.push(
      `Wire the observability module in ${entryFile}: add \`from ${observabilityModule} import setup_observability\` and call \`setup_observability(app)\` after \`app = FastAPI(...)\`. (${entry.reason})`,
    );
  }
}

/**
 * Places a generated Dockerfile or workflow. Returns the path the file lives at,
 * so the workflow can name the Dockerfile it builds.
 */
function placeGenerated(
  ctx: Context,
  target: { path: string; altPath: string; content: string; purpose: string },
): string {
  const existing = ctx.snapshot.files[target.path] ?? null;
  if (existing === null) {
    ctx.plan.files.push({
      path: target.path,
      action: 'create',
      content: target.content,
      existingPath: null,
      diff: null,
      purpose: target.purpose,
    });
    return target.path;
  }
  if (existing === target.content) {
    return target.path;
  }
  const alternative = ctx.snapshot.files[target.altPath] ?? null;
  if (alternative !== null) {
    if (alternative !== target.content) {
      ctx.plan.blockers.push(
        `${target.altPath} already exists with different content. Move or delete it, then retry.`,
      );
    }
    return target.altPath;
  }
  ctx.plan.files.push({
    path: target.altPath,
    action: 'create-alternative',
    content: target.content,
    existingPath: target.path,
    diff: unifiedDiff(existing, target.content, target.path, target.altPath),
    purpose: target.purpose,
  });
  return target.altPath;
}

function placeNewFile(ctx: Context, path: string, content: string, purpose: string): void {
  const existing = ctx.snapshot.files[path] ?? null;
  if (existing === null) {
    ctx.plan.files.push({ path, action: 'create', content, existingPath: null, diff: null, purpose });
  } else if (existing !== content) {
    ctx.plan.blockers.push(`${path} already exists with different content. Remove or rename it, then retry.`);
  }
}

function patchedFile(
  path: string,
  before: string,
  after: string,
  purpose: string,
): PlannedFile {
  return {
    path,
    action: 'patch',
    content: after,
    existingPath: path,
    diff: unifiedDiff(before, after, path, path),
    purpose,
  };
}

function renderWorkflow(ctx: Context, dockerfilePath: string): string {
  const { settings } = ctx;
  const isPython = settings.framework === 'fastapi';
  const setup = isPython
    ? [
      '      - name: Set up Python',
      '        uses: actions/setup-python@v5',
      '        with:',
      `          python-version: "${settings.runtimeVersion}"`,
      '          cache: pip',
      '          cache-dependency-path: requirements.txt',
    ]
    : [
      '      - name: Set up Node.js',
      '        uses: actions/setup-node@v4',
      '        with:',
      `          node-version: "${settings.runtimeVersion}"`,
      ...(settings.packageManager === 'npm' && settings.lockfile ? ['          cache: npm'] : []),
      ...(settings.packageManager === 'npm' ? [] : ['', '      - name: Enable corepack', '        run: corepack enable']),
    ];
  const buildLines = settings.buildCommand
    ? ['', '      - name: Build', `        run: ${settings.buildCommand}`]
    : [];
  const testLines = settings.testCommand
    ? ['', '      - name: Test', `        run: ${settings.testCommand}`]
    : [];
  return renderTemplate('ci/opsintel-ci.yml.tmpl', {
    WORKFLOW_NAME: ONBOARDING_WORKFLOW_NAME,
    DEFAULT_BRANCH: ctx.defaultBranch,
    APP_NAME: ctx.appName,
    APP_VERSION: settings.appVersion,
    DOCKERFILE: `./${dockerfilePath}`,
    SETUP_LINES: setup.join('\n'),
    INSTALL_CMD: lockfileInstall(settings, false) ?? settings.installCommand,
    BUILD_LINES: buildLines.join('\n'),
    TEST_LINES: testLines.join('\n'),
  });
}

/** Shown as a workflow annotation or a Docker build log line when the lockfile is out of sync. */
export const LOCKFILE_FALLBACK_WARNING =
  'package-lock.json does not match package.json. Falling back to npm install. Regenerate the lockfile with npm install and commit it.';

/**
 * npm ci fails when the lockfile is out of sync with package.json. For npm projects
 * with a lockfile, the command falls back to npm install and prints a visible warning.
 * Returns null for other package managers and for projects without a lockfile.
 */
function lockfileInstall(settings: StackSettings, omitDev: boolean): string | null {
  if (settings.packageManager !== 'npm' || !settings.lockfile) return null;
  const omit = omitDev ? ' --omit=dev' : '';
  return `npm ci${omit} || { echo "::warning title=Lockfile out of sync::${LOCKFILE_FALLBACK_WARNING}"; npm install${omit}; }`;
}

function nodeProdInstall(settings: StackSettings): string {
  if (settings.packageManager === 'pnpm') return 'pnpm install --frozen-lockfile --prod';
  if (settings.packageManager === 'yarn') return 'yarn install --frozen-lockfile --production';
  return settings.lockfile ? 'npm ci --omit=dev' : 'npm install --omit=dev';
}

/** `node dist/main.js` becomes `["node", "--enable-source-maps", "dist/main.js"]` in the CMD. */
function startArgs(startCommand: string): string[] {
  const [runtime, ...rest] = startCommand.split(/\s+/);
  return [runtime, '--enable-source-maps', ...rest];
}

/** Lowercase letters, digits and dashes. Used in labels, metric labels and file content. */
export function sanitizeAppName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'app';
}
