import { join } from 'node:path';
import type { LlmDataBlock } from '../../llm/llm.types';
import type { FixRegressionRecord, FixTestRunRecord, FixValidationRecord } from '../entities/fix-attempt.entity';
import type { DraftResult } from './fix-drafter';
import { newContainerName, SandboxRunner } from './sandbox';
import { parseUnifiedDiff, PatchPolicy, validatePatch } from './patch-validator';
import { newFailures, parseTestOutput } from './test-output';

/**
 * The fix pipeline: install, baseline tests, then up to two rounds of
 * draft, validate, apply, and test. A pull request is ready only when the
 * patched run adds no failing tests and any regression test fails before the
 * fix and passes after it. Nothing here talks to GitHub or the database. The
 * service does that with the outcome.
 */

export type PipelineStatus = 'PREPARING' | 'DRAFTING' | 'VALIDATING_PATCH' | 'TESTING';

export interface PipelineFs {
  copy(from: string, to: string): Promise<void>;
  /** Writes a file, creating parent directories. */
  write(path: string, content: string): Promise<void>;
  /** The file's content, or null when it does not exist. */
  read(path: string): Promise<string | null>;
}

export interface PipelineGit {
  /** Null when the patch applies cleanly in `dir`. Otherwise the reason. Does not modify `dir`. */
  check(dir: string, patch: string): Promise<string | null>;
  /** Applies the patch in `dir`. Throws when it does not apply. */
  apply(dir: string, patch: string): Promise<void>;
}

export interface PipelinePlan {
  framework: 'jest' | 'pytest';
  installArgv: string[][];
  testArgv: string[];
  singleFileArgv(path: string): string[];
}

export interface PipelineInput {
  /** Repository at the suspect commit. Dependencies are installed here first. Never modified by the pipeline. */
  baseDir: string;
  /** Scratch directory for copies. The caller removes it. */
  workRoot: string;
  image: string;
  plan: PipelinePlan;
  installTimeoutMs: number;
  testTimeoutMs: number;
  maxIterations: number;
  outputMaxChars: number;
  /** Patch limits and the files the fix may touch. regressionPath is filled per draft. */
  policy: Omit<PatchPolicy, 'regressionPath'>;
  /** Evidence and file contents for the first draft. */
  blocks: LlmDataBlock[];
  maxInputChars: number;
  maxOutputTokens: number;
  /** Redacts text before it is stored. */
  redact: (text: string) => string;
  /** True when the attempt was abandoned or ran out of time. Checked between steps. */
  shouldStop: () => boolean | Promise<boolean>;
  onStatus: (status: PipelineStatus, iteration: number) => Promise<void>;
}

/** One drafting call. The service adds the project and attempt ids and sends it through the gateway. */
export interface DraftCall {
  iteration: number;
  blocks: LlmDataBlock[];
  feedback: string | null;
  maxInputChars: number;
  maxOutputTokens: number;
}

export interface PipelineDeps {
  sandbox: SandboxRunner;
  draft: (call: DraftCall) => Promise<DraftResult>;
  fs: PipelineFs;
  git: PipelineGit;
  newContainerName?: () => string;
}

export interface PipelineFileChange {
  path: string;
  /** Content before the fix. Null for a new file. */
  before: string | null;
  after: string;
}

interface Shared {
  iterations: number;
  model: string | null;
  provider: string | null;
  promptVersion: string | null;
  patch: string | null;
  rationale: string | null;
  validation: FixValidationRecord | null;
  baseline: FixTestRunRecord | null;
  patched: FixTestRunRecord | null;
  regression: FixRegressionRecord | null;
}

export type PipelineOutcome =
  | (Shared & { status: 'PR_READY'; files: PipelineFileChange[] })
  | (Shared & { status: 'FAILED' | 'TESTS_FAILED'; reason: string })
  | (Shared & { status: 'ABANDONED'; reason: string });

function ensureNewline(text: string): string {
  return text.endsWith('\n') ? text : `${text}\n`;
}

/** A unified diff that creates `path` with `content`. */
export function newFileDiff(path: string, content: string): string {
  const body = ensureNewline(content).replace(/\n$/, '').split('\n');
  return [
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${body.length} @@`,
    ...body.map((line) => `+${line}`),
    '',
  ].join('\n');
}

export async function runFixPipeline(input: PipelineInput, deps: PipelineDeps): Promise<PipelineOutcome> {
  const newName = deps.newContainerName ?? newContainerName;
  const shared: Shared = {
    iterations: 0,
    model: null,
    provider: null,
    promptVersion: null,
    patch: null,
    rationale: null,
    validation: null,
    baseline: null,
    patched: null,
    regression: null,
  };
  const failed = (reason: string): PipelineOutcome => ({ ...shared, status: 'FAILED', reason });
  const abandoned = (): PipelineOutcome => ({
    ...shared,
    status: 'ABANDONED',
    reason: 'The attempt was abandoned or ran out of time.',
  });

  const execTests = async (dir: string, argv: string[]) => {
    const result = await deps.sandbox.run({
      step: 'test',
      workspace: dir,
      image: input.image,
      argv,
      timeoutMs: input.testTimeoutMs,
      containerName: newName(),
    });
    const combined = `${result.stdout}\n${result.stderr}`;
    const parsed = parseTestOutput(combined);
    const record: FixTestRunRecord = {
      framework: parsed.framework,
      command: argv.join(' '),
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      reportedTests: parsed.reportedTests,
      total: parsed.total,
      passed: parsed.passed,
      failed: parsed.failed,
      failingTests: parsed.failingTests,
      durationMs: result.durationMs,
      output: input.redact(combined.slice(-input.outputMaxChars)),
      outputTruncated: result.truncated || combined.length > input.outputMaxChars,
    };
    return { record, parsed, timedOut: result.timedOut, exitCode: result.exitCode };
  };

  // 1. Dependencies, then the baseline on the unpatched code.
  await input.onStatus('PREPARING', 0);
  if (await input.shouldStop()) return abandoned();
  for (const argv of input.plan.installArgv) {
    const install = await deps.sandbox.run({
      step: 'install',
      workspace: input.baseDir,
      image: input.image,
      argv,
      timeoutMs: input.installTimeoutMs,
      containerName: newName(),
    });
    if (install.timedOut) return failed('dependency install timed out');
    if (install.exitCode !== 0) return failed(`dependency install failed (exit ${install.exitCode ?? 'none'})`);
  }
  const base = await execTests(input.baseDir, input.plan.testArgv);
  shared.baseline = base.record;
  if (base.timedOut) return failed('the baseline test run timed out');
  if (!base.parsed.reportedTests) {
    return failed(
      'no runnable tests: the test run on the unpatched code reported no test results. A fix PR needs a test suite that runs.',
    );
  }

  // 2. Draft, validate, apply, test. Two drafts at most.
  let last: PipelineOutcome | null = null;
  let feedback: string | null = null;
  const reject = (reason: string, status: 'FAILED' | 'TESTS_FAILED' = 'FAILED') => {
    last = { ...shared, status, reason };
    feedback = reason;
  };

  for (let iteration = 1; iteration <= input.maxIterations; iteration++) {
    if (await input.shouldStop()) return abandoned();
    shared.iterations = iteration;

    await input.onStatus('DRAFTING', iteration);
    const draft = await deps.draft({
      iteration,
      blocks: input.blocks,
      feedback,
      maxInputChars: input.maxInputChars,
      maxOutputTokens: input.maxOutputTokens,
    });
    if (!draft.ok) return failed(`the model did not return a usable draft (${draft.outcome}): ${draft.detail}`);
    shared.model = draft.model;
    shared.provider = draft.provider;
    shared.promptVersion = draft.promptVersion;

    await input.onStatus('VALIDATING_PATCH', iteration);
    const regressionPath = draft.output.regression_test_path || null;
    const diffBody = draft.output.unified_diff.trim() === '' ? '' : ensureNewline(draft.output.unified_diff);
    const parsed = parseUnifiedDiff(diffBody);
    if (parsed.error) {
      reject(`the patch was rejected: ${parsed.error}`);
      continue;
    }
    if (regressionPath && parsed.files.some((file) => file.path === regressionPath)) {
      reject('the patch was rejected: the regression test belongs in regression_test_content, not in unified_diff');
      continue;
    }
    const regressionContent = regressionPath ? ensureNewline(draft.output.regression_test_content) : '';
    if (regressionPath && regressionContent.trim() === '') {
      reject('the patch was rejected: regression_test_content is empty');
      continue;
    }
    const combined = diffBody + (regressionPath ? newFileDiff(regressionPath, regressionContent) : '');
    if (combined.trim() === '') {
      reject('the patch was rejected: the draft changes nothing');
      continue;
    }

    const originals = new Map<string, string>();
    for (const file of parseUnifiedDiff(combined).files) {
      originals.set(file.path, (await deps.fs.read(join(input.baseDir, file.path))) ?? '');
    }
    const validation = validatePatch(
      combined,
      { ...input.policy, regressionPath },
      originals,
    );
    shared.validation = {
      errors: validation.errors,
      files: validation.files,
      changedLines: validation.changedLines,
    };
    if (validation.errors.length > 0) {
      reject(`the patch was rejected: ${validation.errors.join('; ')}`);
      continue;
    }
    const applyError = await deps.git.check(input.baseDir, combined);
    if (applyError) {
      reject(`the patch does not apply to the repository: ${applyError}`);
      continue;
    }
    shared.patch = combined;
    shared.rationale = draft.output.rationale;

    // 3. Patched run on a copy of the repository with the dependencies already installed.
    const patchedDir = join(input.workRoot, `patched-${iteration}`);
    await deps.fs.copy(input.baseDir, patchedDir);
    try {
      await deps.git.apply(patchedDir, combined);
    } catch {
      reject('the patch does not apply to the repository');
      continue;
    }
    await input.onStatus('TESTING', iteration);
    const patched = await execTests(patchedDir, input.plan.testArgv);
    shared.patched = patched.record;
    if (patched.timedOut) return failed('the patched test run timed out');
    if (!patched.parsed.reportedTests) {
      reject('the patched test run reported no test results', 'TESTS_FAILED');
      continue;
    }
    const added = newFailures(base.parsed, patched.parsed);
    if (added.names.length > 0 || added.unnamedCount > 0) {
      const names = added.names.length > 0 ? added.names.join(', ') : `${added.unnamedCount} unnamed`;
      reject(`the patch adds failing tests: ${names}`, 'TESTS_FAILED');
      continue;
    }

    // 4. Regression test: must fail on the unpatched code and pass on the patched code.
    let regression: FixRegressionRecord = { status: 'NOT_REQUIRED', path: null, before: null, after: null };
    if (regressionPath) {
      regression = await checkRegression(regressionPath, regressionContent, iteration, patchedDir);
      shared.regression = regression;
      if (regression.status !== 'PASSED') {
        reject(`the regression test ${regression.status === 'NOT_FAILING_BEFORE' ? 'passes on the unpatched code' : regression.status === 'NOT_PASSING_AFTER' ? 'fails after the patch' : 'could not be run'}`, 'TESTS_FAILED');
        continue;
      }
    }
    shared.regression = regression;

    // 5. Ready. Collect the final content of every changed file.
    const files: PipelineFileChange[] = [];
    for (const file of validation.files) {
      const after = await deps.fs.read(join(patchedDir, file.path));
      if (after === null) return failed(`the patched copy has no ${file.path}`);
      files.push({
        path: file.path,
        before: file.isNew ? null : await deps.fs.read(join(input.baseDir, file.path)),
        after,
      });
    }
    return { ...shared, status: 'PR_READY', files };
  }

  // Ran out of drafts. Report the last reason.
  if (await input.shouldStop()) return abandoned();
  return last ?? failed('no draft was produced');

  async function checkRegression(
    path: string,
    content: string,
    iteration: number,
    patchedDir: string,
  ): Promise<FixRegressionRecord> {
    const regDir = join(input.workRoot, `regression-${iteration}`);
    await deps.fs.copy(input.baseDir, regDir);
    await deps.fs.write(join(regDir, path), content);
    const before = await execTests(regDir, input.plan.singleFileArgv(path));
    if (before.timedOut) return { status: 'NOT_RUN', path, before: before.record, after: null };
    if (!before.parsed.reportedTests || before.parsed.failed === 0) {
      return { status: 'NOT_FAILING_BEFORE', path, before: before.record, after: null };
    }
    const after = await execTests(patchedDir, input.plan.singleFileArgv(path));
    if (after.timedOut) return { status: 'NOT_RUN', path, before: before.record, after: after.record };
    if (!after.parsed.reportedTests || after.parsed.failed > 0 || after.exitCode !== 0) {
      return { status: 'NOT_PASSING_AFTER', path, before: before.record, after: after.record };
    }
    return { status: 'PASSED', path, before: before.record, after: after.record };
  }
}
