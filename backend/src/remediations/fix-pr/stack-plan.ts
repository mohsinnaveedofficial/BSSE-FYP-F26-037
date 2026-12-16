import type { StackSettings } from '../../onboarding/onboarding.types';

/**
 * How to install dependencies and run tests for a stack the fix pipeline supports.
 * Anything else returns a reason instead of a plan, and the attempt fails with it.
 */
export interface FixRunnerPlan {
  framework: 'jest' | 'pytest';
  imageKind: 'node' | 'python';
  /** Install steps, run in order, with network. */
  installArgv: string[][];
  /** The whole test suite. */
  testArgv: string[];
  /** One test file, used for the regression check. */
  singleFileArgv(path: string): string[];
}

const NPM_FLAGS = ['--ignore-scripts', '--no-audit', '--no-fund', '--cache', '/tmp/npm-cache'];
const PY_VENV = '/workspace/.venv';

export function planForStack(
  settings: StackSettings | null | undefined,
  hasLockfile: boolean,
): { plan: FixRunnerPlan } | { reason: string } {
  const unsupported =
    'Fix PRs support NestJS and Node.js apps tested with npm and Jest, and FastAPI and Python apps tested with pytest.';
  if (!settings) return { reason: `${unsupported} The stack has not been detected.` };

  if (settings.packageManager === 'npm') {
    if (!settings.testCommand) {
      return { reason: 'The project has no test script, so a fix cannot be checked.' };
    }
    return {
      plan: {
        framework: 'jest',
        imageKind: 'node',
        installArgv: [[
          'npm',
          hasLockfile ? 'ci' : 'install',
          ...NPM_FLAGS,
        ]],
        testArgv: ['npm', 'test'],
        singleFileArgv: (path: string) => ['npm', 'test', '--', path],
      },
    };
  }

  if (settings.packageManager === 'pip' && settings.testCommand) {
    const requirements = settings.installCommand.includes('requirements.txt');
    const installProject = requirements ? ['-r', 'requirements.txt'] : ['.'];
    return {
      plan: {
        framework: 'pytest',
        imageKind: 'python',
        installArgv: [
          ['python', '-m', 'venv', PY_VENV],
          [
            `${PY_VENV}/bin/pip`,
            'install',
            '--no-input',
            '--cache-dir',
            '/tmp/pip-cache',
            ...installProject,
            'pytest',
          ],
        ],
        testArgv: [`${PY_VENV}/bin/python`, '-m', 'pytest', '-q'],
        singleFileArgv: (path: string) => [`${PY_VENV}/bin/python`, '-m', 'pytest', '-q', path],
      },
    };
  }

  return { reason: unsupported };
}
