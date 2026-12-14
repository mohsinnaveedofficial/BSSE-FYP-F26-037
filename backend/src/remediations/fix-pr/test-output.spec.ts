import { newFailures, parseTestOutput } from './test-output';

describe('parseTestOutput (Jest)', () => {
  it('reads the summary, the failing test names, and ignores console blocks', () => {
    const text = [
      'PASS src/a.spec.ts',
      'FAIL src/orders.spec.ts',
      '  ● Console',
      '    log output',
      '  ● Orders › returns null for a missing order',
      '  ● Orders › rejects a bad id',
      'Tests:       2 failed, 5 passed, 7 total',
    ].join('\n');
    expect(parseTestOutput(text)).toEqual({
      framework: 'jest',
      reportedTests: true,
      total: 7,
      passed: 5,
      failed: 2,
      failingTests: ['Orders › returns null for a missing order', 'Orders › rejects a bad id'],
    });
  });

  it('reads a passing run', () => {
    expect(parseTestOutput('Tests:       3 passed, 3 total\n')).toMatchObject({ reportedTests: true, passed: 3, failed: 0, total: 3 });
  });

  it('reports no tests when Jest found none', () => {
    expect(parseTestOutput('No tests found, exiting with code 1\n')).toMatchObject({ framework: 'unknown', reportedTests: false, total: 0 });
  });
});

describe('parseTestOutput (pytest)', () => {
  it('reads the summary line and the FAILED names', () => {
    const text = [
      '...F.',
      'FAILED tests/test_orders.py::test_missing - assert None is not None',
      '=========== 1 failed, 4 passed in 0.42s ===========',
    ].join('\n');
    expect(parseTestOutput(text)).toEqual({
      framework: 'pytest',
      reportedTests: true,
      total: 5,
      passed: 4,
      failed: 1,
      failingTests: ['tests/test_orders.py::test_missing'],
    });
  });

  it('reads an all-passing run', () => {
    expect(parseTestOutput('=== 5 passed in 0.10s ===\n')).toMatchObject({ reportedTests: true, passed: 5, failed: 0 });
  });

  it('treats collection errors as failures', () => {
    expect(parseTestOutput('=== 2 errors in 0.20s ===\n')).toMatchObject({ failed: 2, reportedTests: true });
  });
});

describe('newFailures', () => {
  it('returns only the names that were not failing in the baseline', () => {
    const result = newFailures(
      { failed: 1, failingTests: ['A'] },
      { failed: 2, failingTests: ['A', 'B'] },
    );
    expect(result).toEqual({ names: ['B'], unnamedCount: 0 });
  });

  it('reports a count when the failures are more numerous but unnamed', () => {
    expect(newFailures({ failed: 0, failingTests: [] }, { failed: 2, failingTests: [] })).toEqual({ names: [], unnamedCount: 2 });
  });

  it('reports nothing when the patched run fails no more than the baseline', () => {
    expect(newFailures({ failed: 2, failingTests: ['A', 'B'] }, { failed: 1, failingTests: ['A'] })).toEqual({ names: [], unnamedCount: 0 });
  });
});
