import { RemediationStatus, RemediationType } from '../../remediations/enums/remediation.enums';
import { buildApprovalNeededMessage, buildRemediationResultMessage, RemediationMessageSource } from './remediation-formatter';

function source(overrides: Partial<RemediationMessageSource> = {}): RemediationMessageSource {
  return {
    id: 'rem-1',
    type: RemediationType.PROPOSE_PR,
    status: RemediationStatus.SUCCEEDED,
    decidedBy: 'admin-1',
    failureReason: null,
    safetyBlocks: [],
    confidence: null,
    incident: { id: 'inc-1', title: 'Errors after release abc1234' },
    project: { name: 'shop', githubRepoFullName: 'acme/shop' },
    targetRelease: null,
    rollbackToRelease: null,
    verification: { prUrl: 'https://github.com/acme/shop/pull/7', prNumber: 7 },
    ...overrides,
  };
}

describe('remediation messages for fix PRs', () => {
  it('names the action as a fix pull request in the approval request', () => {
    const message = buildApprovalNeededMessage(source({ status: RemediationStatus.PENDING }), 'https://app.example');
    expect(message.subject).toContain('Open a fix pull request');
    expect(message.text).toContain('never merged automatically');
  });

  it('shows the pull request link when the fix PR is opened, and does not claim production was untouched', () => {
    const message = buildRemediationResultMessage(source(), 'https://app.example');
    expect(message.text).toContain('Fix pull request opened: https://github.com/acme/shop/pull/7');
    expect(message.text).toContain('OpsIntel never merges');
    expect(message.text).not.toContain('Production was not changed');
  });

  it('says the link is unavailable rather than inventing one', () => {
    const message = buildRemediationResultMessage(source({ verification: null }), 'https://app.example');
    expect(message.text).toContain('link unavailable');
  });

  it('gives the failure reason when the fix attempt fails', () => {
    const message = buildRemediationResultMessage(
      source({ status: RemediationStatus.FAILED, failureReason: 'the patch adds failing tests: X' }),
      'https://app.example',
    );
    expect(message.text).toContain('the patch adds failing tests: X');
  });

  it('keeps the existing wording for a notify-only remediation', () => {
    const message = buildRemediationResultMessage(
      source({ type: RemediationType.NOTIFY_ONLY, verification: null }),
      'https://app.example',
    );
    expect(message.text).toContain('Production was not changed');
  });
});
