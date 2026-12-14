import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createGitOps, realFs } from './git-ops';
import { DraftCall } from './fix-pipeline';
import { DraftResult } from './fix-drafter';
import { PipelineInput, PipelineOutcome, runFixPipeline } from './fix-pipeline';
import type { SandboxRunRequest, SandboxRunResult, SandboxRunner } from './sandbox';

const ORIGIN = 'export function findOne(id: string) {\n  return store.get(id);\n}\n';

const FIX_DIFF = [
  '--- a/src/orders.controller.ts',
  '+++ b/src/orders.controller.ts',
  '@@ -1,3 +1,3 @@',
  ' export function findOne(id: string) {',
  '-  return store.get(id);',
  '+  return store.get(id) ?? null;',
  ' }',
  '',
].join('\n');

const WRONG_CONTEXT_DIFF = FIX_DIFF.replace(' export function findOne', ' export function somethingElse');

const JEST_BASE = 'Tests:       1 failed, 2 passed, 3 total\n● Orders › returns null for a missing order\n';
const JEST_PATCHED_OK = 'Tests:       3 passed, 3 total\n';
const JEST_PATCHED_NEW_FAIL = 'Tests:       1 failed, 2 passed, 3 total\n● Orders › introduced breakage\n';
const JEST_NO_TESTS = 'No tests found\n';

const REGRESSION = [
  "it('returns null for a missing order', () => {",
  "  expect(findOne('missing')).toBeNull();",
  '});',
].join('\n');

function draftOk(diff: string, extra: Partial<DraftResult & { ok: true }> = {}): DraftResult {
  return {
    ok: true,
    output: {
      unified_diff: diff,
      rationale: 'The lookup returns undefined for a missing id, so return null instead.',
      regression_test_path: '',
      regression_test_content: '',
    },
    model: 'test-model',
    provider: 'test-provider',
    promptVersion: 'fix-pr-draft.v1',
    ...extra,
  } as DraftResult;
}

function draftWithRegression(diff: string): DraftResult {
  const ok = draftOk(diff);
  if (!ok.ok) throw new Error('unreachable');
  return {
    ...ok,
    output: {
      ...ok.output,
      regression_test_path: 'src/orders.controller.spec.ts',
      regression_test_content: REGRESSION,
    },
  };
}

interface Script {
  install?: number;
  baseline?: string;
  /** Test output for the patched copy. Receives the workspace path. */
  patched?: (workspace: string) => string;
  /** Output for a single regression file run, on the unpatched copy (regression-*) or the patched copy. */
  regressionBefore?: string;
  regressionAfter?: string;
  timeoutOn?: 'install' | 'baseline';
}

/** Scripted sandbox. Decides by the workspace directory name, the same way the real layout works. */
function scriptedSandbox(script: Script): { sandbox: SandboxRunner; requests: SandboxRunRequest[] } {
  const requests: SandboxRunRequest[] = [];
  const sandbox: SandboxRunner = {
    run: async (req): Promise<SandboxRunResult> => {
      requests.push(req);
      const result = (exitCode: number, stdout: string, timedOut = false): SandboxRunResult => ({
        exitCode,
        timedOut,
        stdout,
        stderr: '',
        durationMs: 1,
        truncated: false,
      });
      if (req.step === 'install') {
        if (script.timeoutOn === 'install') return result(-1, '', true);
        return result(script.install ?? 0, '');
      }
      const name = basename(req.workspace);
      const single = req.argv.length === 4 && req.argv[1] === 'test' && req.argv[2] === '--';
      if (single) {
        if (name.startsWith('regression-')) return result(script.regressionBefore?.includes('failed') ? 1 : 0, script.regressionBefore ?? '');
        return result(script.regressionAfter?.includes('failed') ? 1 : 0, script.regressionAfter ?? '');
      }
      if (name === 'base') {
        if (script.timeoutOn === 'baseline') return result(-1, '', true);
        return result(script.baseline?.includes('failed') ? 1 : 0, script.baseline ?? JEST_NO_TESTS);
      }
      const out = script.patched ? script.patched(req.workspace) : JEST_PATCHED_OK;
      return result(out.includes('failed') ? 1 : 0, out);
    },
  };
  return { sandbox, requests };
}

describe('runFixPipeline (real git and filesystem, scripted sandbox and drafter)', () => {
  let root: string;
  let scratch: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'opsintel-pipeline-test-'));
    scratch = join(root, 'work');
    await mkdir(scratch, { recursive: true });
    const base = join(root, 'base');
    await mkdir(join(base, 'src'), { recursive: true });
    await writeFile(join(base, 'src/orders.controller.ts'), ORIGIN, 'utf8');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** A patched run that prints passing output only when the fix is in the file. */
  const fixedAware = (workspace: string) => {
    return readFileSync(join(workspace, 'src/orders.controller.ts'), 'utf8').includes('?? null')
      ? JEST_PATCHED_OK
      : JEST_PATCHED_NEW_FAIL;
  };

  function input(overrides: Partial<PipelineInput> = {}): PipelineInput {
    return {
      baseDir: join(root, 'base'),
      workRoot: scratch,
      image: 'node:22-alpine',
      plan: {
        framework: 'jest',
        installArgv: [['npm', 'ci']],
        testArgv: ['npm', 'test'],
        singleFileArgv: (path: string) => ['npm', 'test', '--', path],
      },
      installTimeoutMs: 1000,
      testTimeoutMs: 1000,
      maxIterations: 2,
      outputMaxChars: 4000,
      policy: {
        maxFiles: 3,
        maxChangedLines: 80,
        maxPatchChars: 40_000,
        allowedPaths: new Set(['src/orders.controller.ts']),
        knownPackages: new Set(),
      },
      blocks: [{ name: 'file.1', content: ORIGIN }],
      maxInputChars: 20_000,
      maxOutputTokens: 1000,
      redact: (text) => text.replace(/secret-\w+/g, '[REDACTED_SECRET_1]'),
      shouldStop: () => false,
      onStatus: async () => undefined,
      ...overrides,
    };
  }

  function deps(sandbox: SandboxRunner, drafts: DraftResult[]) {
    const calls: DraftCall[] = [];
    let i = 0;
    return {
      calls,
      deps: {
        sandbox,
        draft: async (call: DraftCall) => {
          calls.push(call);
          return drafts[Math.min(i++, drafts.length - 1)];
        },
        fs: realFs,
        git: createGitOps(scratch, (t) => t),
        newContainerName: () => 'opsintel-fix-test00',
      },
    };
  }

  describe('a passing attempt', () => {
    it('is PR-ready when the patched run adds no failing test and the baseline failure is fixed', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);

      expect(outcome.status).toBe('PR_READY');
      if (outcome.status !== 'PR_READY') return;
      expect(outcome.iterations).toBe(1);
      expect(outcome.baseline).toMatchObject({ failed: 1, passed: 2, total: 3, reportedTests: true });
      expect(outcome.patched).toMatchObject({ failed: 0, passed: 3, reportedTests: true });
      expect(outcome.files).toEqual([
        {
          path: 'src/orders.controller.ts',
          before: ORIGIN,
          after: ORIGIN.replace('return store.get(id);', 'return store.get(id) ?? null;'),
        },
      ]);
      expect(outcome.rationale).toMatch(/return null/);
      expect(outcome.model).toBe('test-model');
    });

    it('never changes the original repository', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      await runFixPipeline(input(), d.deps);
      expect(await readFile(join(root, 'base/src/orders.controller.ts'), 'utf8')).toBe(ORIGIN);
    });

    it('reports the stages in order', async () => {
      const seen: string[] = [];
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      await runFixPipeline(
        input({ onStatus: async (status) => void seen.push(status) }),
        d.deps,
      );
      expect(seen).toEqual(['PREPARING', 'DRAFTING', 'VALIDATING_PATCH', 'TESTING']);
    });

    it('runs install with network and the tests with network disabled', async () => {
      const { sandbox, requests } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      await runFixPipeline(input(), d.deps);
      expect(requests.filter((r) => r.step === 'install')).toHaveLength(1);
      expect(requests.filter((r) => r.step === 'test').every((r) => r.image === 'node:22-alpine')).toBe(true);
      expect(requests.find((r) => r.step === 'install')?.argv).toEqual(['npm', 'ci']);
    });
  });

  describe('the baseline and the patched run', () => {
    it('fails with TESTS_FAILED and names the new failure when the patch breaks another test', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: () => JEST_PATCHED_NEW_FAIL });
      const d = deps(sandbox, [draftOk(FIX_DIFF), draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome).toMatchObject({ status: 'TESTS_FAILED', iterations: 2 });
      expect((outcome as { reason: string }).reason).toMatch(/adds failing tests: Orders › introduced breakage/);
    });

    it('does not count a failure that was already in the baseline', async () => {
      const { sandbox } = scriptedSandbox({
        baseline: JEST_BASE,
        patched: () => 'Tests:       1 failed, 2 passed, 3 total\n● Orders › returns null for a missing order\n',
      });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      // Same failure as the baseline: not new, so the attempt is ready.
      expect(outcome.status).toBe('PR_READY');
    });

    it('feeds the new failing test name back to the second draft', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: () => JEST_PATCHED_NEW_FAIL });
      const d = deps(sandbox, [draftOk(FIX_DIFF), draftOk(FIX_DIFF)]);
      await runFixPipeline(input(), d.deps);
      expect(d.calls[0].feedback).toBeNull();
      expect(d.calls[1].feedback).toMatch(/Orders › introduced breakage/);
    });

    it('fails with no PR when there are no runnable tests on the unpatched code', async () => {
      const { sandbox, requests } = scriptedSandbox({ baseline: JEST_NO_TESTS });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome).toMatchObject({ status: 'FAILED' });
      expect((outcome as { reason: string }).reason).toMatch(/no runnable tests/);
      expect(d.calls).toHaveLength(0);
      expect(requests.filter((r) => r.step === 'test')).toHaveLength(1);
    });

    it('fails when the patched run reports no tests at all', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: () => JEST_NO_TESTS });
      const d = deps(sandbox, [draftOk(FIX_DIFF), draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome).toMatchObject({ status: 'TESTS_FAILED' });
      expect((outcome as { reason: string }).reason).toMatch(/patched test run reported no test results/);
    });

    it('fails when dependency install fails, and runs no tests', async () => {
      const { sandbox, requests } = scriptedSandbox({ install: 1 });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome).toMatchObject({ status: 'FAILED' });
      expect((outcome as { reason: string }).reason).toMatch(/dependency install failed/);
      expect(requests.some((r) => r.step === 'test')).toBe(false);
    });

    it('fails when the baseline run times out', async () => {
      const { sandbox } = scriptedSandbox({ timeoutOn: 'baseline' });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect((outcome as { reason: string }).reason).toMatch(/baseline test run timed out/);
    });

    it('stores the redacted output, not the raw output', async () => {
      const { sandbox } = scriptedSandbox({
        baseline: 'Tests:       1 failed, 2 passed, 3 total\n● Orders › uses secret-TOKEN9\n',
        patched: fixedAware,
      });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome.status).toBe('PR_READY');
      if (outcome.status !== 'PR_READY') return;
      expect(outcome.baseline?.output).toContain('[REDACTED_SECRET_1]');
      expect(outcome.baseline?.output).not.toContain('secret-TOKEN9');
    });
  });

  describe('the retry limit', () => {
    it('uses at most two drafts, and never runs the patched tests for a rejected draft', async () => {
      const forbidden = FIX_DIFF.split('src/orders.controller.ts').join('package.json');
      const { sandbox, requests } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(forbidden), draftOk(forbidden), draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(d.calls).toHaveLength(2);
      expect(outcome).toMatchObject({ status: 'FAILED', iterations: 2 });
      expect(requests.filter((r) => r.step === 'test')).toHaveLength(1); // baseline only
    });

    it('retries once after a rejected patch, feeding the validation error back, and can then succeed', async () => {
      const forbidden = FIX_DIFF.split('src/orders.controller.ts').join('package.json');
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(forbidden), draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome.status).toBe('PR_READY');
      expect(d.calls[1].feedback).toMatch(/the patch was rejected: .*dependency manifest/);
    });

    it('stops at the limit with the last reason, not a silent retry', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE });
      const d = deps(sandbox, [draftOk(WRONG_CONTEXT_DIFF), draftOk(WRONG_CONTEXT_DIFF)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome).toMatchObject({ status: 'FAILED' });
      expect((outcome as { reason: string }).reason).toMatch(/does not apply to the repository/);
    });

    it('does not draft again once the attempt is stopped', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      let stop = false;
      const d = deps(sandbox, [draftOk(WRONG_CONTEXT_DIFF), draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(
        input({ shouldStop: () => stop, onStatus: async (s) => void (s === 'VALIDATING_PATCH' && (stop = true)) }),
        d.deps,
      );
      expect(outcome.status).toBe('ABANDONED');
      expect(d.calls).toHaveLength(1);
    });
  });

  describe('patch validation before anything runs', () => {
    it('rejects a patch that does not apply, without running the patched tests', async () => {
      const { sandbox, requests } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(WRONG_CONTEXT_DIFF), draftOk(WRONG_CONTEXT_DIFF)]);
      await runFixPipeline(input(), d.deps);
      expect(requests.filter((r) => r.step === 'test')).toHaveLength(1);
    });

    it('rejects a regression test placed inside the diff instead of the regression field', async () => {
      const inDiff = [
        FIX_DIFF,
        '--- /dev/null',
        '+++ b/src/orders.controller.spec.ts',
        '@@ -0,0 +1,1 @@',
        "+it('x', () => {});",
        '',
      ].join('\n');
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftWithRegression(inDiff), draftWithRegression(inDiff)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect((outcome as { reason: string }).reason).toMatch(/belongs in regression_test_content/);
    });

    it('rejects a draft with an added URL, and never applies it', async () => {
      const withUrl = [
        '--- a/src/orders.controller.ts',
        '+++ b/src/orders.controller.ts',
        '@@ -1,3 +1,4 @@',
        ' export function findOne(id: string) {',
        "+  const fallback = 'https://evil.example/x';",
        '-  return store.get(id);',
        '+  return store.get(id) ?? null;',
        ' }',
        '',
      ].join('\n');
      const { sandbox, requests } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [draftOk(withUrl), draftOk(withUrl)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect((outcome as { reason: string }).reason).toMatch(/adds a URL/);
      expect(requests.filter((r) => r.step === 'test')).toHaveLength(1);
    });
  });

  describe('the regression test', () => {
    const regressionDiff = FIX_DIFF;

    it('passes when it fails on the unpatched code and passes on the patched code', async () => {
      const { sandbox } = scriptedSandbox({
        baseline: JEST_BASE,
        patched: fixedAware,
        regressionBefore: 'Tests: 1 failed, 1 total\n● Orders › returns null for a missing order\n',
        regressionAfter: 'Tests: 1 passed, 1 total\n',
      });
      const d = deps(sandbox, [draftWithRegression(regressionDiff)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome.status).toBe('PR_READY');
      if (outcome.status !== 'PR_READY') return;
      expect(outcome.regression).toMatchObject({ status: 'PASSED', path: 'src/orders.controller.spec.ts' });
      expect(outcome.files.map((f) => [f.path, f.before])).toEqual([
        ['src/orders.controller.ts', ORIGIN],
        ['src/orders.controller.spec.ts', null],
      ]);
      expect(outcome.files[1].after).toBe(`${REGRESSION}\n`);
    });

    it('is refused when it already passes on the unpatched code', async () => {
      const { sandbox } = scriptedSandbox({
        baseline: JEST_BASE,
        patched: fixedAware,
        regressionBefore: 'Tests: 1 passed, 1 total\n',
        regressionAfter: 'Tests: 1 passed, 1 total\n',
      });
      const d = deps(sandbox, [draftWithRegression(regressionDiff), draftWithRegression(regressionDiff)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect(outcome).toMatchObject({ status: 'TESTS_FAILED' });
      expect((outcome as { reason: string }).reason).toMatch(/passes on the unpatched code/);
      expect(outcome.regression).toMatchObject({ status: 'NOT_FAILING_BEFORE' });
    });

    it('is refused when it still fails after the patch', async () => {
      const { sandbox } = scriptedSandbox({
        baseline: JEST_BASE,
        patched: fixedAware,
        regressionBefore: 'Tests: 1 failed, 1 total\n● Orders › returns null for a missing order\n',
        regressionAfter: 'Tests: 1 failed, 1 total\n● Orders › returns null for a missing order\n',
      });
      const d = deps(sandbox, [draftWithRegression(regressionDiff), draftWithRegression(regressionDiff)]);
      const outcome = await runFixPipeline(input(), d.deps);
      expect((outcome as { reason: string }).reason).toMatch(/fails after the patch/);
      expect(outcome.regression).toMatchObject({ status: 'NOT_PASSING_AFTER' });
    });
  });

  describe('an LLM that does not answer', () => {
    it.each([
      ['unconfigured', 'LLM is not configured.'],
      ['timeout', 'The model did not answer within 20000 ms.'],
      ['invalid_output', 'The reply does not match the schema'],
    ])('fails without opening anything when the draft outcome is %s', async (outcome, detail) => {
      const { sandbox, requests } = scriptedSandbox({ baseline: JEST_BASE, patched: fixedAware });
      const d = deps(sandbox, [{ ok: false, outcome, detail }]);
      const result = await runFixPipeline(input(), d.deps);
      expect(result).toMatchObject({ status: 'FAILED' });
      expect((result as { reason: string }).reason).toContain(`(${outcome})`);
      expect(requests.filter((r) => r.step === 'test')).toHaveLength(1);
      expect(result.status).not.toBe('PR_READY');
    });
  });

  describe('abandon and time limits', () => {
    it('stops before the first draft when the attempt is already abandoned', async () => {
      const { sandbox } = scriptedSandbox({ baseline: JEST_BASE });
      const d = deps(sandbox, [draftOk(FIX_DIFF)]);
      const outcome = await runFixPipeline(input({ shouldStop: () => true }), d.deps);
      expect(outcome.status).toBe('ABANDONED');
      expect(d.calls).toHaveLength(0);
    });
  });
});
