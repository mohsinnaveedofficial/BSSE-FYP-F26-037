/**
 * Offline fix-PR evaluation. Measures how often the pipeline produces a patch
 * that passes the tests and the pass rule, on saved benchmark repositories. It
 * never opens a pull request and never writes to GitHub or the database.
 *
 * Usage (not run by the test suite):
 *   npx ts-node --transpile-only src/remediations/fix-pr/eval/fixpr-eval.ts \
 *     --case path/to/case.json --out path/to/result.json
 *
 * It needs Docker (the sandbox), and an LLM configured by the LLM_* variables.
 * The result records whether a test-passing, PR-ready patch was produced. See
 * docs/FIXPR.md for how to build a case from a benchmark scenario.
 */
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createLlmProvider } from '../../../llm/llm.module';
import { LlmGateway } from '../../../llm/llm-gateway.service';
import { loadLlmConfig } from '../../../llm/llm.config';
import { buildExplanationEvidence } from '../../../incidents/explanation/explanation-evidence';
import type { Incident } from '../../../incidents/entities/incident.entity';
import { loadFixPrConfig } from '../../remediation-config';
import { FIX_CONTEXT_PER_FILE_CHARS, FIX_CONTEXT_TEST_CHARS, FIX_DRAFT_MAX_ITERATIONS, FIX_MAX_PATCH_CHARS } from '../../remediations.constants';
import { createGitOps, realFs } from '../git-ops';
import { requestDraft } from '../fix-drafter';
import { runFixPipeline } from '../fix-pipeline';
import { DockerSandboxRunner } from '../sandbox';
import { planForStack } from '../stack-plan';
import { knownPackagesFrom } from '../patch-validator';
import { findRelatedTests, listRepoFiles, readContextFiles } from '../repo-files';
import { Redactor } from '../../../llm/redaction/redactor';
import { readFile } from 'node:fs/promises';

/** One evaluation case. Built by hand or by a script from a benchmark scenario result. */
export interface EvalCase {
  id: string;
  /** Repository saved at the suspect commit, with its dependencies not installed. Never modified. */
  repoDir: string;
  stack: 'nestjs' | 'fastapi';
  /** Incident fields the pipeline reads: title, errorGroups, suspects, evidence, and optional explanation. */
  incident: Partial<Incident> & { title: string; errorGroups: unknown[]; suspects: unknown[] };
}

export interface EvalResult {
  id: string;
  status: string;
  reason: string | null;
  /** True only when the pipeline reached PR_READY: tests passed under the pass rule. */
  prReadyPatchProduced: boolean;
  iterations: number;
  model: string | null;
  finishedAt: string;
}

function settingsFor(stack: EvalCase['stack']) {
  return stack === 'nestjs'
    ? { framework: 'nestjs', packageManager: 'npm', lockfile: 'package-lock.json', installCommand: 'npm ci', testCommand: 'npm test' }
    : { framework: 'fastapi', packageManager: 'pip', lockfile: null, installCommand: 'pip install -r requirements.txt', testCommand: 'pytest' };
}

async function runCase(evalCase: EvalCase): Promise<EvalResult> {
  const plan = planForStack(settingsFor(evalCase.stack) as never, evalCase.stack === 'nestjs');
  if ('reason' in plan) {
    return { id: evalCase.id, status: 'FAILED', reason: plan.reason, prReadyPatchProduced: false, iterations: 0, model: null, finishedAt: new Date().toISOString() };
  }
  const scratch = mkdtempSync(join(tmpdir(), 'opsintel-fixpr-eval-'));
  try {
    const baseDir = join(scratch, 'base');
    cpSync(resolve(evalCase.repoDir), baseDir, { recursive: true, filter: (src) => !src.includes(`${'/'}.git`) });

    const cfg = loadFixPrConfig(() => undefined);
    const config = loadLlmConfig((key) => process.env[key]);
    const gateway = new LlmGateway(
      config,
      createLlmProvider(config),
      () => process.env,
      // The eval has no database, so the daily budget and the audit log are not used here.
      { tryReserve: async () => true } as never,
      { record: async () => undefined } as never,
    );
    const redactor = new Redactor();
    const repoFiles = await listRepoFiles(baseDir);
    const sourcePaths = Array.from(
      new Set(
        [
          ...evalCase.incident.errorGroups.flatMap((g) => ((g as { frames?: Array<{ isApp: boolean; repoPath?: string; file: string }> }).frames ?? []).filter((f) => f.isApp).map((f) => f.repoPath ?? f.file)),
          ...((evalCase.incident.suspects[0] as { matchedFiles?: string[] })?.matchedFiles ?? []),
        ].filter((p) => repoFiles.includes(p)),
      ),
    );
    const relatedTests = findRelatedTests(repoFiles, sourcePaths);
    const pkgRaw = await readFile(join(baseDir, 'package.json'), 'utf8').catch(() => null);
    const reqRaw = await readFile(join(baseDir, 'requirements.txt'), 'utf8').catch(() => null);
    const sourceFiles = await readContextFiles(baseDir, sourcePaths, FIX_CONTEXT_PER_FILE_CHARS, cfg.contextMaxChars);
    const testFiles = await readContextFiles(baseDir, relatedTests, FIX_CONTEXT_PER_FILE_CHARS, FIX_CONTEXT_TEST_CHARS);
    const evidence = buildExplanationEvidence(evalCase.incident as Incident, null).blocks;
    const blocks = [
      ...evidence,
      ...sourceFiles.map((f, i) => ({ name: `file.${i + 1}`, content: `path: ${f.path}\n${f.content}` })),
      ...testFiles.map((f, i) => ({ name: `test.${i + 1}`, content: `path: ${f.path}\n${f.content}` })),
    ];

    const sandbox = new DockerSandboxRunner({
      dockerBin: cfg.sandbox.dockerBin,
      limits: { memory: cfg.sandbox.memory, cpus: cfg.sandbox.cpus, pidsLimit: cfg.sandbox.pidsLimit },
      maxOutputChars: cfg.outputMaxChars,
    });
    const outcome = await runFixPipeline(
      {
        baseDir,
        workRoot: scratch,
        image: plan.plan.imageKind === 'node' ? cfg.sandbox.nodeImage : cfg.sandbox.pythonImage,
        plan: plan.plan,
        installTimeoutMs: cfg.installTimeoutSeconds * 1000,
        testTimeoutMs: cfg.testTimeoutSeconds * 1000,
        maxIterations: FIX_DRAFT_MAX_ITERATIONS,
        outputMaxChars: cfg.outputMaxChars,
        policy: {
          maxFiles: cfg.maxFiles,
          maxChangedLines: cfg.maxChangedLines,
          maxPatchChars: FIX_MAX_PATCH_CHARS,
          allowedPaths: new Set([...sourcePaths, ...relatedTests]),
          knownPackages: knownPackagesFrom(pkgRaw, reqRaw),
        },
        blocks,
        maxInputChars: Math.min(cfg.contextMaxChars + 8000, 60_000),
        maxOutputTokens: 2000,
        redact: (text) => redactor.redact(text),
        shouldStop: () => false,
        onStatus: async () => undefined,
      },
      {
        sandbox,
        draft: (call) =>
          requestDraft(gateway, {
            projectId: 'eval',
            attemptId: evalCase.id,
            iteration: call.iteration,
            blocks: call.blocks,
            feedback: call.feedback,
            maxInputChars: call.maxInputChars,
            maxOutputTokens: call.maxOutputTokens,
          }),
        fs: realFs,
        git: createGitOps(scratch, (t) => redactor.redact(t)),
      },
    );
    return {
      id: evalCase.id,
      status: outcome.status,
      reason: outcome.status === 'PR_READY' ? null : outcome.reason,
      prReadyPatchProduced: outcome.status === 'PR_READY',
      iterations: outcome.iterations,
      model: outcome.model,
      finishedAt: new Date().toISOString(),
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function argValue(name: string): string {
  const i = process.argv.indexOf(name);
  if (i < 0 || !process.argv[i + 1]) {
    throw new Error(`missing ${name}`);
  }
  return process.argv[i + 1];
}

async function main(): Promise<void> {
  const evalCase = JSON.parse(readFileSync(argValue('--case'), 'utf8')) as EvalCase;
  const result = await runCase(evalCase);
  writeFileSync(argValue('--out'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  process.stdout.write(`${evalCase.id}: ${result.status}${result.prReadyPatchProduced ? ' (PR-ready)' : ''}\n`);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(`eval failed: ${error instanceof Error ? error.name : 'unknown error'}\n`);
    process.exitCode = 1;
  });
}

export { runCase };
