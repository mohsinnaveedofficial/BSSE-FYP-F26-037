import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { loadFixPrConfig } from '../remediation-config';
import { Redactor } from '../../llm/redaction/redactor';
import { FixAttemptStatus } from '../enums/fix-attempt.enums';
import { FixPrService } from './fix-pr.service';

/**
 * The scratch directory holds a copy of customer code. It must be removed on
 * every exit path: success, a failure, and an unexpected error.
 */
describe('FixPrService scratch directory', () => {
  function build(fetchAt: jest.Mock) {
    const attempt = {
      id: 'att-1',
      projectId: 'proj-1',
      remediationId: 'rem-1',
      status: FixAttemptStatus.QUEUED,
      attemptNumber: 1,
      incidentId: 'inc-1',
      incident: {
        id: 'inc-1',
        projectId: 'proj-1',
        state: 'SUSPECT_FOUND',
        title: 'x',
        explanation: null,
        release: { id: 'rel-2', sha: 'a'.repeat(40), statusOccurredAt: new Date() },
        suspects: [{ sha: 'b'.repeat(40), matchedFiles: ['src/a.ts'] }],
        errorGroups: [],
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
      findOne: jest.fn().mockResolvedValue(attempt),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const remediations = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
    const github = {
      getInstallationToken: jest.fn().mockResolvedValue('token'),
      fetchRepo: jest.fn(),
    };
    const service = new FixPrService(
      attempts as never,
      {} as never,
      remediations as never,
      {} as never,
      { count: jest.fn().mockResolvedValue(0) } as never,
      {} as never,
      { findOne: jest.fn().mockResolvedValue({ installationId: '900' }) } as never,
      { add: jest.fn() } as never,
      { findOne: jest.fn().mockResolvedValue({ id: 'proj-1' }) } as never,
      github as never,
      { createRedactor: () => new Redactor() } as never,
      { record: jest.fn() } as never,
      { result: jest.fn() } as never,
      { get: jest.fn() } as never,
      { fixPr: loadFixPrConfig((key) => ({ FIXPR_ENABLED: 'true' } as Record<string, string>)[key]) } as never,
      { run: jest.fn() } as never,
      { fetchAt } as never,
    );
    return { service, attempts, remediations };
  }

  it('is removed when the repository fetch fails, and the attempt fails with a generic reason', async () => {
    let scratch: string | null = null;
    const fetchAt = jest.fn(async (input: { targetDir: string }) => {
      scratch = dirname(input.targetDir);
      expect(existsSync(scratch)).toBe(true);
      throw new Error('network unreachable');
    });
    const { service, attempts, remediations } = build(fetchAt);

    await service.run('att-1');

    expect(fetchAt).toHaveBeenCalledTimes(1);
    expect(scratch).not.toBeNull();
    expect(existsSync(scratch as unknown as string)).toBe(false);
    expect(attempts.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: FixAttemptStatus.FAILED, failureReason: 'An unexpected error stopped the fix attempt. See the server log.' }),
    );
    expect(remediations.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'FAILED' }));
  });

  it('is removed when the attempt is refused early, before any copy is made', async () => {
    const fetchAt = jest.fn();
    const { service, attempts } = build(fetchAt);
    attempts.findOne.mockResolvedValue({
      ...(await attempts.findOne()),
      incident: { ...(await attempts.findOne()).incident, state: 'RESOLVED' },
    });
    await service.run('att-1');
    expect(fetchAt).not.toHaveBeenCalled();
    expect(attempts.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: FixAttemptStatus.ABANDONED }),
    );
  });

  it('does not run an attempt that is no longer QUEUED', async () => {
    const fetchAt = jest.fn();
    const { service, attempts } = build(fetchAt);
    attempts.findOne.mockResolvedValue({ id: 'att-1', status: FixAttemptStatus.ABANDONED });
    await service.run('att-1');
    expect(fetchAt).not.toHaveBeenCalled();
    expect(attempts.update).not.toHaveBeenCalled();
  });
});
