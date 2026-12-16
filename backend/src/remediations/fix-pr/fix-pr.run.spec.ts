import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { loadFixPrConfig } from '../remediation-config';
import { Redactor } from '../../llm/redaction/redactor';
import { FixAttemptStatus } from '../enums/fix-attempt.enums';
import { FixPrService } from './fix-pr.service';
import type { SandboxRunRequest, SandboxRunner } from './sandbox';

/**
 * End to end through run(): a real temporary repository, real git apply and
 * filesystem, a scripted sandbox and gateway, and mocked database and GitHub.
 * Checks the stage audit trail, the pull request, and the scratch cleanup.
 */

const ORIGIN = 'export function findOne(id: string) {\n  return store.get(id);\n}\n';
const FIXED = ORIGIN.replace('return store.get(id);', 'return store.get(id) ?? null;');
const PACKAGE = JSON.stringify({ scripts: { test: 'jest' }, devDependencies: { jest: '29.0.0' } });
const INCIDENT_ID = '99999999-aaaa-4bbb-8ccc-dddddddddddd';

describe('FixPrService.run (end to end, offline)', () => {
  it('opens one PR from opsintel/fix-<id> onto the default branch, audits every stage, and removes the scratch directory', async () => {
    let scratchParent: string | null = null;
    const state = { status: FixAttemptStatus.QUEUED as string };
    const audits: string[] = [];

    const repoSource = {
      fetchAt: jest.fn(async ({ targetDir }: { targetDir: string }) => {
        scratchParent = dirname(targetDir);
        await mkdir(join(targetDir, 'src'), { recursive: true });
        await writeFile(join(targetDir, 'src/orders.controller.ts'), ORIGIN, 'utf8');
        await writeFile(join(targetDir, 'package.json'), PACKAGE, 'utf8');
        await writeFile(join(targetDir, 'package-lock.json'), '{}', 'utf8');
      }),
    };

    const sandbox: SandboxRunner = {
      run: async (req: SandboxRunRequest) => {
        if (req.step === 'install') {
          return { exitCode: 0, timedOut: false, stdout: '', stderr: '', durationMs: 1, truncated: false };
        }
        const patched = readFileSync(join(req.workspace, 'src/orders.controller.ts'), 'utf8').includes('?? null');
        const out = patched ? 'Tests:       3 passed, 3 total\n' : 'Tests:       1 failed, 2 passed, 3 total\n● Orders › returns null\n';
        return { exitCode: patched ? 0 : 1, timedOut: false, stdout: out, stderr: '', durationMs: 1, truncated: false };
      },
    };

    const generate = jest.fn(async () => ({
      ok: true,
      data: {
        unified_diff: [
          '--- a/src/orders.controller.ts',
          '+++ b/src/orders.controller.ts',
          '@@ -1,3 +1,3 @@',
          ' export function findOne(id: string) {',
          '-  return store.get(id);',
          '+  return store.get(id) ?? null;',
          ' }',
        ].join('\n'),
        rationale: 'The lookup returns undefined for a missing id, so return null.',
        regression_test_path: '',
        regression_test_content: '',
      },
      model: 'test-model',
      provider: 'test-provider',
      promptVersion: 'fix-pr-draft.v1',
      usage: undefined,
    }));

    const attemptRow = {
      id: 'att-1',
      projectId: 'proj-1',
      remediationId: 'rem-1',
      attemptNumber: 1,
      incidentId: INCIDENT_ID,
      incident: {
        id: INCIDENT_ID,
        projectId: 'proj-1',
        state: 'SUSPECT_FOUND',
        title: 'Degradation detected after release abc1234',
        explanation: null,
        release: { id: 'rel-2', sha: 'a'.repeat(40), statusOccurredAt: new Date('2026-01-02T00:00:00Z') },
        suspects: [{ sha: 'b'.repeat(40), matchedFiles: ['src/orders.controller.ts'], score: 90 }],
        errorGroups: [
          {
            count: 3,
            message: 'x is null',
            frames: [{ file: '/app/dist/orders.controller.js', function: 'findOne', line: 2, isApp: true, repoPath: 'src/orders.controller.ts' }],
          },
        ],
        project: {
          id: 'proj-1',
          githubRepoFullName: 'acme/shop',
          fixPrEnabled: true,
          stackDetection: {
            settings: { framework: 'nestjs', packageManager: 'npm', lockfile: 'package-lock.json', installCommand: 'npm ci', testCommand: 'npm test' },
          },
        },
      },
    };
    const attempts = {
      findOne: jest.fn(async (args?: { where?: { id?: string }; select?: unknown }) => {
        if (args?.select) return { id: 'att-1', status: state.status };
        return { ...attemptRow, status: state.status };
      }),
      update: jest.fn(async (where: unknown, patch: { status?: string }) => {
        if (patch.status) {
          state.status = patch.status;
        }
        return { affected: 1 };
      }),
      count: jest.fn().mockResolvedValue(0),
      find: jest.fn(),
    };
    const github = {
      getInstallationToken: jest.fn().mockResolvedValue('token'),
      fetchRepo: jest.fn().mockResolvedValue({ fullName: 'acme/shop', defaultBranch: 'main' }),
      fetchRepoFile: jest.fn().mockResolvedValue(ORIGIN),
      openPullRequest: jest.fn().mockResolvedValue({ number: 11, htmlUrl: 'https://github.com/acme/shop/pull/11' }),
    };
    const audit = {
      record: jest.fn(async (entry: { action: string }) => {
        audits.push(entry.action);
        return {};
      }),
    };
    const remediations = { update: jest.fn().mockResolvedValue({ affected: 1 }) };

    const service = new FixPrService(
      attempts as never,
      {} as never,
      remediations as never,
      {} as never,
      { count: jest.fn().mockResolvedValue(0) } as never,
      { findOne: jest.fn().mockResolvedValue(null) } as never,
      { findOne: jest.fn().mockResolvedValue({ installationId: '900' }) } as never,
      { add: jest.fn() } as never,
      { findOne: jest.fn().mockResolvedValue({ id: 'proj-1' }) } as never,
      github as never,
      { createRedactor: () => new Redactor() } as never,
      audit as never,
      { result: jest.fn() } as never,
      { get: jest.fn((key: string) => (key === 'FRONTEND_URL' ? 'https://app.example' : undefined)) } as never,
      { fixPr: loadFixPrConfig((key) => ({ FIXPR_ENABLED: 'true' } as Record<string, string>)[key]) } as never,
      sandbox as never,
      repoSource as never,
    );
    // The drafter goes through the gateway. Replace the gateway's generate with the scripted reply.
    (service as unknown as { gateway: { generate: typeof generate } }).gateway.generate = generate;

    await service.run('att-1');

    expect(state.status).toBe(FixAttemptStatus.PR_OPENED);
    expect(github.openPullRequest).toHaveBeenCalledTimes(1);
    const input = github.openPullRequest.mock.calls[0][2];
    expect(input.baseBranch).toBe('main');
    expect(input.headBranch).toBe('opsintel/fix-99999999');
    expect(input.headBranch).not.toBe(input.baseBranch);
    expect(input.files).toEqual([{ path: 'src/orders.controller.ts', content: FIXED }]);

    const order = ['fix_attempt.preparing', 'fix_attempt.drafting', 'fix_attempt.validating_patch', 'fix_attempt.testing', 'fix_attempt.tests_passed', 'fix_attempt.pr_opened'];
    const seen = audits.filter((a) => order.includes(a));
    expect(seen).toEqual(order);

    expect(scratchParent).not.toBeNull();
    expect(existsSync(scratchParent as unknown as string)).toBe(false);
  });

  it('stops before drafting when the attempt is abandoned during install, and opens nothing', async () => {
    const state = { status: FixAttemptStatus.QUEUED as string };
    const generate = jest.fn();
    const github = {
      getInstallationToken: jest.fn().mockResolvedValue('token'),
      fetchRepo: jest.fn().mockResolvedValue({ fullName: 'acme/shop', defaultBranch: 'main' }),
      fetchRepoFile: jest.fn().mockResolvedValue(ORIGIN),
      openPullRequest: jest.fn(),
    };
    const repoSource = {
      fetchAt: jest.fn(async ({ targetDir }: { targetDir: string }) => {
        await mkdir(join(targetDir, 'src'), { recursive: true });
        await writeFile(join(targetDir, 'src/orders.controller.ts'), ORIGIN, 'utf8');
        await writeFile(join(targetDir, 'package.json'), PACKAGE, 'utf8');
        await writeFile(join(targetDir, 'package-lock.json'), '{}', 'utf8');
      }),
    };
    const sandbox: SandboxRunner = {
      run: async (req: SandboxRunRequest) => {
        if (req.step === 'install') {
          // A user abandons the attempt while the dependencies are installing.
          state.status = FixAttemptStatus.ABANDONED;
        }
        return {
          exitCode: 0,
          timedOut: false,
          stdout: 'Tests:       1 failed, 2 passed, 3 total\n● Orders › returns null\n',
          stderr: '',
          durationMs: 1,
          truncated: false,
        };
      },
    };
    const attemptRow = {
      id: 'att-1',
      projectId: 'proj-1',
      remediationId: 'rem-1',
      attemptNumber: 1,
      incidentId: INCIDENT_ID,
      incident: {
        id: INCIDENT_ID,
        projectId: 'proj-1',
        state: 'SUSPECT_FOUND',
        title: 'x',
        explanation: null,
        release: { id: 'rel-2', sha: 'a'.repeat(40), statusOccurredAt: new Date('2026-01-02T00:00:00Z') },
        suspects: [{ sha: 'b'.repeat(40), matchedFiles: ['src/orders.controller.ts'], score: 90 }],
        errorGroups: [{ count: 3, message: 'x', frames: [{ file: '/app/x.js', function: 'f', isApp: true, repoPath: 'src/orders.controller.ts' }] }],
        project: {
          id: 'proj-1',
          githubRepoFullName: 'acme/shop',
          fixPrEnabled: true,
          stackDetection: { settings: { framework: 'nestjs', packageManager: 'npm', lockfile: 'package-lock.json', installCommand: 'npm ci', testCommand: 'npm test' } },
        },
      },
    };
    const attempts = {
      findOne: jest.fn(async (args?: { select?: unknown }) =>
        args?.select ? { id: 'att-1', status: state.status } : { ...attemptRow, status: state.status },
      ),
      update: jest.fn(async (_where: unknown, patch: { status?: string }) => {
        if (patch.status) state.status = patch.status;
        return { affected: 1 };
      }),
      count: jest.fn().mockResolvedValue(0),
      find: jest.fn(),
    };
    const service = new FixPrService(
      attempts as never, {} as never, { update: jest.fn().mockResolvedValue({ affected: 1 }) } as never, {} as never,
      { count: jest.fn().mockResolvedValue(0) } as never, { findOne: jest.fn().mockResolvedValue(null) } as never,
      { findOne: jest.fn().mockResolvedValue({ installationId: '900' }) } as never, { add: jest.fn() } as never,
      { findOne: jest.fn().mockResolvedValue({ id: 'proj-1' }) } as never, github as never,
      { createRedactor: () => new Redactor(), generate } as never, { record: jest.fn().mockResolvedValue({}) } as never,
      { result: jest.fn() } as never, { get: jest.fn() } as never,
      { fixPr: loadFixPrConfig((key) => ({ FIXPR_ENABLED: 'true' } as Record<string, string>)[key]) } as never,
      sandbox as never, repoSource as never,
    );

    await service.run('att-1');

    expect(generate).not.toHaveBeenCalled();
    expect(github.openPullRequest).not.toHaveBeenCalled();
    expect(state.status).toBe(FixAttemptStatus.ABANDONED);
  });
});
