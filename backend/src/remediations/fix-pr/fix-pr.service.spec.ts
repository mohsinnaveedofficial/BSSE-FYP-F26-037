import { ConflictException, NotFoundException } from '@nestjs/common';
import { loadFixPrConfig } from '../remediation-config';
import { Redactor } from '../../llm/redaction/redactor';
import { FixAttemptStatus } from '../enums/fix-attempt.enums';
import { FixPrService } from './fix-pr.service';
import type { PipelineOutcome } from './fix-pipeline';

const ORIGIN = 'export function findOne(id: string) {\n  return store.get(id);\n}\n';
const FIXED = ORIGIN.replace('return store.get(id);', 'return store.get(id) ?? null;');
const INCIDENT_ID = '11111111-2222-4333-8444-555555555555';

const enabledConfig = loadFixPrConfig((key) =>
  ({ FIXPR_ENABLED: 'true', FIXPR_DAILY_LIMIT_PER_PROJECT: '3' } as Record<string, string>)[key],
);

function project(overrides: Record<string, unknown> = {}) {
  return {
    id: 'proj-1',
    name: 'shop',
    githubRepoFullName: 'acme/shop',
    fixPrEnabled: true,
    stackDetection: {
      stack: 'NESTJS',
      settings: {
        framework: 'nestjs',
        packageManager: 'npm',
        lockfile: 'package-lock.json',
        installCommand: 'npm ci',
        testCommand: 'npm test',
        buildCommand: 'npm run build',
        startCommand: null,
      },
    },
    ...overrides,
  };
}

function incident(overrides: Record<string, unknown> = {}) {
  return {
    id: INCIDENT_ID,
    projectId: 'proj-1',
    title: 'Degradation detected after release abc1234',
    state: 'SUSPECT_FOUND',
    explanation: null,
    release: { id: 'rel-2', sha: 'a'.repeat(40), statusOccurredAt: new Date('2026-01-02T00:00:00Z') },
    suspects: [{ sha: 'b'.repeat(40), matchedFiles: ['src/orders.controller.ts'], score: 90, message: 'feat', author: null, reason: '' }],
    errorGroups: [],
    ...overrides,
  };
}

describe('FixPrService', () => {
  let service: FixPrService;
  let attempts: Record<string, jest.Mock>;
  let usage: { query: jest.Mock };
  let remediations: { update: jest.Mock };
  let releases: { count: jest.Mock };
  let projects: { findOne: jest.Mock };
  let github: Record<string, jest.Mock>;
  let audit: { record: jest.Mock };
  let notifier: { result: jest.Mock };
  let queue: { add: jest.Mock };

  beforeEach(() => {
    attempts = {
      save: jest.fn(async (row: object) => ({ id: 'att-1', ...row })),
      create: jest.fn((row: object) => row),
      count: jest.fn().mockResolvedValue(0),
      delete: jest.fn().mockResolvedValue({}),
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue({ id: 'att-1', status: FixAttemptStatus.TESTS_PASSED }),
      findOneOrFail: jest.fn().mockResolvedValue({ id: 'att-1', status: FixAttemptStatus.PR_OPENED }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    usage = { query: jest.fn().mockResolvedValue([{ attempts: 1 }]) };
    remediations = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
    releases = { count: jest.fn().mockResolvedValue(0) };
    projects = { findOne: jest.fn().mockResolvedValue({ id: 'proj-1' }) };
    github = {
      getInstallationToken: jest.fn().mockResolvedValue('token'),
      fetchRepo: jest.fn().mockResolvedValue({ fullName: 'acme/shop', defaultBranch: 'main' }),
      fetchRepoFile: jest.fn().mockResolvedValue(ORIGIN),
      openPullRequest: jest.fn().mockResolvedValue({ number: 7, htmlUrl: 'https://github.com/acme/shop/pull/7' }),
    };
    audit = { record: jest.fn().mockResolvedValue({}) };
    notifier = { result: jest.fn().mockResolvedValue(undefined) };
    queue = { add: jest.fn().mockResolvedValue({}) };
    const gateway = { createRedactor: () => new Redactor() };
    service = new FixPrService(
      attempts as never,
      usage as never,
      remediations as never,
      { findOne: jest.fn() } as never,
      releases as never,
      { findOne: jest.fn().mockResolvedValue(null) } as never,
      { findOne: jest.fn().mockResolvedValue({ installationId: '900' }) } as never,
      queue as never,
      projects as never,
      github as never,
      gateway as never,
      audit as never,
      notifier as never,
      { get: jest.fn((key: string) => (key === 'FRONTEND_URL' ? 'https://app.example' : undefined)) } as never,
      { fixPr: enabledConfig } as never,
      { run: jest.fn() } as never,
      { fetchAt: jest.fn() } as never,
    );
  });

  describe('availability', () => {
    it('says why when the deployment switch is off', () => {
      const off = new FixPrService(
        attempts as never, usage as never, remediations as never, {} as never, releases as never, {} as never, {} as never,
        queue as never, projects as never, github as never, { createRedactor: () => new Redactor() } as never, audit as never,
        notifier as never, { get: jest.fn() } as never, { fixPr: loadFixPrConfig(() => undefined) } as never, {} as never, {} as never,
      );
      expect(off.availabilityReason(incident() as never, project() as never)).toMatch(/FIXPR_ENABLED/);
    });

    it('says why when the project has not opted in', () => {
      expect(service.availabilityReason(incident() as never, project({ fixPrEnabled: false }) as never)).toMatch(/turned off for this project/);
    });

    it('says why when there is no suspect commit', () => {
      expect(service.availabilityReason(incident({ suspects: [] }) as never, project() as never)).toMatch(/no suspect commit/);
    });

    it('refuses a stack it cannot test, with the supported list', () => {
      const go = project({ stackDetection: { settings: { framework: 'go', packageManager: 'go', lockfile: null, installCommand: 'go mod download', testCommand: 'go test ./...' } } });
      expect(service.availabilityReason(incident() as never, go as never)).toMatch(/Fix PRs support NestJS and Node.js/);
    });

    it('allows a NestJS project that has everything it needs', () => {
      expect(service.availabilityReason(incident() as never, project() as never)).toBeNull();
    });
  });

  describe('approval', () => {
    it('creates a QUEUED attempt, moves the remediation, audits it and queues the job', async () => {
      const moveToApproved = jest.fn().mockResolvedValue(true);
      const attempt = await service.startForApproval({
        remediation: { id: 'rem-1' } as never,
        incident: incident() as never,
        project: project() as never,
        moveToApproved,
        actor: { type: 'user', id: 'admin-1' } as never,
        now: new Date('2026-01-03T10:00:00Z'),
      });
      expect(attempt).toMatchObject({ id: 'att-1', status: FixAttemptStatus.QUEUED, attemptNumber: 1, remediationId: 'rem-1' });
      expect(moveToApproved).toHaveBeenCalledTimes(1);
      expect(queue.add).toHaveBeenCalledWith(
        'fix-pr',
        { fixAttemptId: 'att-1' },
        expect.objectContaining({ jobId: 'fix-pr:att-1', attempts: 1 }),
      );
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'fix_attempt.queued', entityType: 'fix_attempt', entityId: 'att-1' }));
    });

    it('numbers a second attempt on the same incident', async () => {
      attempts.count.mockResolvedValue(1);
      const attempt = await service.startForApproval({
        remediation: { id: 'rem-2' } as never,
        incident: incident() as never,
        project: project() as never,
        moveToApproved: async () => true,
        actor: { type: 'user', id: 'admin-1' } as never,
        now: new Date(),
      });
      expect(attempt.attemptNumber).toBe(2);
    });

    it('refuses when the project has used its daily budget, and creates nothing', async () => {
      usage.query.mockResolvedValue([]);
      await expect(
        service.startForApproval({
          remediation: { id: 'rem-1' } as never,
          incident: incident() as never,
          project: project() as never,
          moveToApproved: async () => true,
          actor: { type: 'user', id: 'admin-1' } as never,
          now: new Date(),
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(attempts.save).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('refuses when an attempt is already open for the incident', async () => {
      const { QueryFailedError } = jest.requireActual<typeof import('typeorm')>('typeorm');
      attempts.save.mockRejectedValue(
        new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate key'), { code: '23505' })),
      );
      await expect(
        service.startForApproval({
          remediation: { id: 'rem-1' } as never,
          incident: incident() as never,
          project: project() as never,
          moveToApproved: async () => true,
          actor: { type: 'user', id: 'admin-1' } as never,
          now: new Date(),
        }),
      ).rejects.toThrow(/already open for this incident/);
    });

    it('removes the new attempt when the remediation changed state under it', async () => {
      await expect(
        service.startForApproval({
          remediation: { id: 'rem-1' } as never,
          incident: incident() as never,
          project: project() as never,
          moveToApproved: async () => false,
          actor: { type: 'user', id: 'admin-1' } as never,
          now: new Date(),
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(attempts.delete).toHaveBeenCalledWith({ id: 'att-1' });
      expect(queue.add).not.toHaveBeenCalled();
    });
  });

  describe('abandon', () => {
    it('answers 404 to another team and changes nothing', async () => {
      attempts.findOne.mockResolvedValue({ id: 'att-1', projectId: 'proj-1', status: FixAttemptStatus.QUEUED, remediationId: 'rem-1' });
      projects.findOne.mockRejectedValue(new NotFoundException('Project not found'));
      await expect(service.abandonByUser('att-1', { id: 'intruder' }, null)).rejects.toBeInstanceOf(NotFoundException);
      expect(attempts.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown attempt', async () => {
      attempts.findOne.mockResolvedValue(null);
      await expect(service.getForUser('missing', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses to abandon an attempt that has already opened its pull request', async () => {
      attempts.findOne.mockResolvedValue({ id: 'att-1', projectId: 'proj-1', status: FixAttemptStatus.PR_OPENED, remediationId: 'rem-1' });
      await expect(service.abandonByUser('att-1', { id: 'owner' }, null)).rejects.toThrow(/only open attempts can be abandoned/);
      expect(attempts.update).not.toHaveBeenCalled();
    });

    it('abandons an open attempt, fails its remediation, and audits the user', async () => {
      attempts.findOne.mockResolvedValue({ id: 'att-1', projectId: 'proj-1', status: FixAttemptStatus.DRAFTING, remediationId: 'rem-1' });
      await service.abandonByUser('att-1', { id: 'owner' }, '10.0.0.1');
      expect(attempts.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'att-1' }),
        expect.objectContaining({ status: FixAttemptStatus.ABANDONED, failureReason: 'Abandoned by a user.' }),
      );
      expect(remediations.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'rem-1' }), expect.objectContaining({ status: 'FAILED' }));
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'fix_attempt.abandoned', actor: { type: 'user', id: 'owner', ip: '10.0.0.1' } }),
      );
      expect(notifier.result).toHaveBeenCalledWith('rem-1');
    });

    it('reports a conflict when the attempt changed state during the request', async () => {
      attempts.findOne.mockResolvedValue({ id: 'att-1', projectId: 'proj-1', status: FixAttemptStatus.QUEUED, remediationId: 'rem-1' });
      attempts.update.mockResolvedValue({ affected: 0 });
      await expect(service.abandonByUser('att-1', { id: 'owner' }, null)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('expiry', () => {
    it('expires an attempt that was queued and never started', async () => {
      attempts.find.mockResolvedValue([{ id: 'att-old', projectId: 'proj-1', remediationId: 'rem-1', status: FixAttemptStatus.QUEUED }]);
      attempts.findOne.mockResolvedValue({ id: 'att-old', status: FixAttemptStatus.QUEUED });
      expect(await service.expireStale(new Date('2026-01-03T12:00:00Z'))).toBe(1);
      expect(attempts.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: FixAttemptStatus.EXPIRED }));
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'fix_attempt.expired' }));
    });
  });

  describe('the pull request', () => {
    const passed = {
      iterations: 1,
      model: 'test-model',
      provider: 'test-provider',
      promptVersion: 'fix-pr-draft.v1',
      patch: 'diff',
      rationale: 'The lookup returns undefined for a missing id.',
      validation: null,
      baseline: { framework: 'jest', command: 'npm test', exitCode: 1, timedOut: false, reportedTests: true, total: 3, passed: 2, failed: 1, failingTests: ['Orders x'], durationMs: 1, output: '', outputTruncated: false },
      patched: { framework: 'jest', command: 'npm test', exitCode: 0, timedOut: false, reportedTests: true, total: 3, passed: 3, failed: 0, failingTests: [], durationMs: 1, output: '', outputTruncated: false },
      regression: { status: 'NOT_REQUIRED', path: null, before: null, after: null },
      files: [{ path: 'src/orders.controller.ts', before: ORIGIN, after: FIXED }],
    };
    const ready = { ...passed, status: 'PR_READY' } as unknown as PipelineOutcome;
    const attempt = { id: 'att-1', projectId: 'proj-1', remediationId: 'rem-1', attemptNumber: 1, status: FixAttemptStatus.PREPARING };

    /** Reaches the private finish step directly, to test the PR call in isolation from the pipeline. */
    const finish = (outcome: PipelineOutcome) =>
      (service as unknown as { finish: (...a: unknown[]) => Promise<void> }).finish(
        attempt,
        project(),
        incident(),
        outcome,
        '900',
        (text: string) => text,
      );

    it('opens the PR from a new opsintel/fix branch onto the default branch, never onto it', async () => {
      await finish(ready);
      const input = github.openPullRequest.mock.calls[0][2];
      expect(input.baseBranch).toBe('main');
      expect(input.headBranch).toBe('opsintel/fix-11111111');
      expect(input.headBranch).not.toBe(input.baseBranch);
      expect(input.files).toEqual([{ path: 'src/orders.controller.ts', content: FIXED }]);
    });

    it('writes the incident link, the labelled probable cause and the test results into the description', async () => {
      await finish(ready);
      const input = github.openPullRequest.mock.calls[0][2];
      expect(input.body).toContain(`https://app.example/incidents/${INCIDENT_ID}`);
      expect(input.body).toContain('Generated by OpsIntel. Review before merging');
      expect(input.body).toContain('Before the change (baseline): 2 passed, 1 failed (3 total). Failing: Orders x');
      expect(input.body).toContain('After the change: 3 passed, 0 failed (3 total).');
    });

    it('records the PR, moves the remediation to SUCCEEDED with its link, and notifies', async () => {
      await finish(ready);
      expect(attempts.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: FixAttemptStatus.TESTS_PASSED }),
        expect.objectContaining({ status: FixAttemptStatus.PR_OPENED, prNumber: 7, prUrl: 'https://github.com/acme/shop/pull/7' }),
      );
      expect(remediations.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'rem-1' }),
        expect.objectContaining({ status: 'SUCCEEDED', verification: { prUrl: 'https://github.com/acme/shop/pull/7', prNumber: 7 } }),
      );
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'fix_attempt.pr_opened' }));
      expect(notifier.result).toHaveBeenCalledWith('rem-1');
    });

    it('opens no PR when the tests failed', async () => {
      await finish({ ...ready, status: 'TESTS_FAILED', reason: 'the patch adds failing tests: X' } as unknown as PipelineOutcome);
      expect(github.openPullRequest).not.toHaveBeenCalled();
      expect(attempts.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: FixAttemptStatus.TESTS_FAILED }));
      expect(remediations.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'FAILED' }));
    });

    it('opens no PR when the model was unavailable', async () => {
      await finish({ ...ready, status: 'FAILED', reason: 'the model did not return a usable draft (timeout)' } as unknown as PipelineOutcome);
      expect(github.openPullRequest).not.toHaveBeenCalled();
    });

    it('refuses when the default branch has changed the same file since the release', async () => {
      github.fetchRepoFile.mockResolvedValue('someone else changed this file');
      await finish(ready);
      expect(github.openPullRequest).not.toHaveBeenCalled();
      expect(attempts.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: FixAttemptStatus.FAILED }));
    });

    it('fails with a generic reason when GitHub rejects the PR, without its error text', async () => {
      github.openPullRequest.mockRejectedValue(new Error('GitHub request failed: token ghs_secret_value_123 rejected'));
      await finish(ready);
      const failure = attempts.update.mock.calls.find((c) => c[1].status === FixAttemptStatus.FAILED)?.[1];
      expect(failure?.failureReason).toBe('Opening the pull request on GitHub failed. Try again later.');
      expect(JSON.stringify(attempts.update.mock.calls)).not.toContain('ghs_secret_value_123');
    });
  });

  describe('listing', () => {
    it('lists an incident\u2019s attempts only for a team that can see the project', async () => {
      const incidents = { findOne: jest.fn().mockResolvedValue({ id: INCIDENT_ID, projectId: 'proj-1' }) };
      const svc = new FixPrService(
        attempts as never, usage as never, remediations as never, incidents as never, releases as never,
        { findOne: jest.fn() } as never, { findOne: jest.fn() } as never, queue as never, projects as never,
        github as never, { createRedactor: () => new Redactor() } as never, audit as never, notifier as never,
        { get: jest.fn() } as never, { fixPr: enabledConfig } as never, {} as never, {} as never,
      );
      projects.findOne.mockRejectedValueOnce(new NotFoundException('Project not found'));
      await expect(svc.listForIncident(INCIDENT_ID, 'intruder')).rejects.toBeInstanceOf(NotFoundException);
      projects.findOne.mockResolvedValueOnce({ id: 'proj-1' });
      await svc.listForIncident(INCIDENT_ID, 'owner');
      expect(attempts.find).toHaveBeenCalledWith({ where: { incidentId: INCIDENT_ID }, order: { createdAt: 'DESC' } });
    });
  });
});
