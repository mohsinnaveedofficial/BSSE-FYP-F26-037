/** Reads a test runner's console output. Supports Jest and pytest, the two frameworks fix PRs run. */

export type TestFramework = 'jest' | 'pytest' | 'unknown';

export interface ParsedTestOutput {
  framework: TestFramework;
  /** True when the output contains a summary with at least one test. */
  reportedTests: boolean;
  total: number;
  passed: number;
  failed: number;
  failingTests: string[];
}

const MAX_NAMES = 50;

function countOf(text: string, label: string): number {
  const match = new RegExp(`(\\d+) ${label}`).exec(text);
  return match ? Number(match[1]) : 0;
}

function unique(names: string[]): string[] {
  return [...new Set(names.map((n) => n.trim()).filter((n) => n !== ''))].slice(0, MAX_NAMES);
}

export function parseTestOutput(text: string): ParsedTestOutput {
  const empty: ParsedTestOutput = {
    framework: 'unknown',
    reportedTests: false,
    total: 0,
    passed: 0,
    failed: 0,
    failingTests: [],
  };

  const jestSummary = [...text.matchAll(/^Tests:\s+(.+)$/gm)].pop()?.[1];
  if (jestSummary !== undefined) {
    const failed = countOf(jestSummary, 'failed');
    const passed = countOf(jestSummary, 'passed');
    const total = countOf(jestSummary, 'total') || failed + passed;
    const names = [...text.matchAll(/^\s*●\s+(.+)$/gm)]
      .map((m) => m[1])
      .filter((name) => !/^Console$/.test(name.trim()));
    return {
      framework: 'jest',
      reportedTests: total > 0,
      total,
      passed,
      failed,
      failingTests: unique(names),
    };
  }

  const pytestSummary = [...text.matchAll(/^=*\s*(.*\b(?:passed|failed|error|errors)\b.*?\bin [\d.]+s\b.*?)\s*=*$/gm)]
    .pop()?.[1];
  if (pytestSummary !== undefined) {
    const failed = countOf(pytestSummary, 'failed') + countOf(pytestSummary, 'errors?');
    const passed = countOf(pytestSummary, 'passed');
    const names = [...text.matchAll(/^(?:FAILED|ERROR)\s+(\S+)/gm)].map((m) => m[1]);
    return {
      framework: 'pytest',
      reportedTests: passed + failed > 0,
      total: passed + failed,
      passed,
      failed,
      failingTests: unique(names),
    };
  }

  return empty;
}

/**
 * The failing tests in `patched` that did not fail in `baseline`. When the
 * patched run has more failures but no names to compare, the count is reported
 * instead, so an unnamed regression is never treated as no regression.
 */
export function newFailures(
  baseline: { failed: number; failingTests: string[] },
  patched: { failed: number; failingTests: string[] },
): { names: string[]; unnamedCount: number } {
  const before = new Set(baseline.failingTests);
  const names = patched.failingTests.filter((name) => !before.has(name));
  const unnamedCount = patched.failed > baseline.failed && patched.failingTests.length === 0
    ? patched.failed - baseline.failed
    : 0;
  return { names, unnamedCount };
}
