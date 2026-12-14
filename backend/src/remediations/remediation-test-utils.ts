import { Release } from '../github/entities/release.entity';
import { ReleaseKind } from '../github/enums/release-kind.enum';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { Project } from '../projects/entities/project.entity';
import { DeployTargetType } from '../projects/enums/deploy-target-type.enum';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { ProjectStack } from '../projects/enums/project-stack.enum';
import { Remediation } from './entities/remediation.entity';
import { RemediationStatus, RemediationType } from './enums/remediation.enums';
import type { RemediationConfig } from './remediation-config';

/** Unit-test helper: a jest mock for each method a repository exposes here. */
export function mockRepo(): Record<string, jest.Mock> {
  return {
    findOne: jest.fn(),
    find: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn((value: object) => ({ ...value })),
    save: jest.fn(async (value: object) => ({ id: 'saved-id', ...value })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    query: jest.fn().mockResolvedValue([]),
    createQueryBuilder: jest.fn(),
  };
}

export const NOW = new Date('2026-03-01T12:00:00Z');

export function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    name: 'checkout-api',
    githubRepoId: '100',
    githubRepoFullName: 'acme/checkout-api',
    defaultBranch: 'main',
    isPrivate: false,
    stack: ProjectStack.NESTJS,
    stackDetection: null,
    onboardingState: OnboardingState.NOT_STARTED,
    onboardingBranch: null,
    onboardingPrNumber: null,
    onboardingPrUrl: null,
    onboardingStartedAt: null,
    onboardingFailureReason: null,
    lokiLabels: { app: 'checkout-api' },
    prometheusJob: 'checkout-api',
    deployTargetType: DeployTargetType.GITHUB_WORKFLOW,
    rollbackWorkflowFile: 'rollback.yml',
    healthUrl: 'https://checkout.example.test/health',
    ownerId: 'user-admin',
    owner: null as never,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeRelease(overrides: Partial<Release> = {}): Release {
  return {
    id: 'rel-bad',
    projectId: 'proj-1',
    project: null as never,
    githubDeploymentId: '500',
    githubStatusId: null,
    environment: 'production',
    sha: 'badsha1234567',
    ref: 'main',
    status: 'success',
    statusOccurredAt: new Date('2026-03-01T11:00:00Z'),
    previousReleaseId: 'rel-good',
    previousRelease: null,
    hasMigration: false,
    description: null,
    kind: ReleaseKind.DEPLOY,
    remediationId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: 'inc-1',
    projectId: 'proj-1',
    project: null as never,
    releaseId: 'rel-bad',
    release: null as never,
    title: 'Degradation detected after release badsha1',
    state: IncidentState.SUSPECT_FOUND,
    severity: 'HIGH' as Incident['severity'],
    fingerprints: [],
    errorGroups: [],
    suspects: [{ sha: 'badsha1234567', message: 'change', author: 'dev', score: 60, reason: 'path', matchedFiles: [] }],
    evidence: {
      signals: {
        errorLogs: { baselineCount: 2, postDeployCount: 60, ratio: 30 },
        metrics5xx: { baselineRate: 0.01, postDeployRate: 0.2, totalTraffic: 500 },
      },
      windows: {
        baseline: { start: '2026-03-01T11:50:00Z', end: '2026-03-01T11:55:00Z' },
        postDeploy: { start: '2026-03-01T11:55:00Z', end: '2026-03-01T12:00:00Z' },
      },
      queries: {},
      reason: 'error logs rose after the deploy',
      causeHints: {
        verdict: 'LIKELY_CODE_CHANGE',
        codeScore: 0.6,
        features: {} as never,
        evidenceFor: [],
        evidenceAgainst: [],
      },
    },
    detectedAt: new Date('2026-03-01T11:56:00Z'),
    resolvedAt: null,
    timeline: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeRemediation(overrides: Partial<Remediation> = {}): Remediation {
  return {
    id: 'rem-1',
    incidentId: 'inc-1',
    incident: null as never,
    projectId: 'proj-1',
    project: null as never,
    type: RemediationType.ROLLBACK,
    status: RemediationStatus.PENDING,
    targetReleaseId: 'rel-bad',
    targetRelease: makeRelease(),
    rollbackToReleaseId: 'rel-good',
    rollbackToRelease: makeRelease({ id: 'rel-good', sha: 'goodsha7654321', statusOccurredAt: new Date('2026-03-01T09:00:00Z') }),
    recommendedBy: 'system',
    requestedByMember: false,
    decidedBy: null,
    decidedAt: null,
    decisionComment: null,
    confidence: 0.8,
    confidenceUncalibrated: true,
    reasons: [],
    safetyBlocks: [],
    idempotencyKey: 'key-1',
    expiresAt: new Date(NOW.getTime() + 60 * 60 * 1000),
    executionStartedAt: null,
    executionFinishedAt: null,
    failureReason: null,
    verification: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function testConfig(overrides: Partial<RemediationConfig> = {}): RemediationConfig {
  return {
    ttlMinutes: 120,
    rollbackMinSuspectScore: 40,
    rollbackMaxPerWindow: 2,
    rollbackWindowMinutes: 60,
    rollbackDeployTimeoutMinutes: 1,
    rollbackDeployPollMs: 1000,
    health: { retries: 2, retryDelayMs: 10, timeoutMs: 100 },
    recovery: { windowMinutes: 5, maxRatio: 1.5, shareSlack: 0.005, errorSlackPerMinute: 0.5 },
    lockTtlMinutes: 30,
    github: { imageInput: 'image_tag' },
    localCompose: { enabled: false, file: null, service: null, imageTagVariable: 'OPSINTEL_IMAGE_TAG' },
    ...overrides,
  };
}

/** A safety context where every rollback rule passes. */
export function safeSafetyContext(overrides: Record<string, unknown> = {}) {
  return {
    incidentOpen: true,
    causeVerdict: 'LIKELY_CODE_CHANGE' as const,
    badRelease: { id: 'rel-bad', hasMigration: false },
    rollbackTo: { id: 'rel-good' },
    newerSuccessReleaseExists: false,
    rollbackToWasRolledBackFrom: false,
    rollbackToHasOpenIncident: false,
    rollbacksInWindow: 0,
    maxRollbacksPerWindow: 2,
    secondRollbackForIncident: false,
    hasHealthUrl: true,
    hasDeployTarget: true,
    ...overrides,
  };
}
