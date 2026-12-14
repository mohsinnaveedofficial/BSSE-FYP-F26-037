import { RemediationStatus, RemediationType } from '../../remediations/enums/remediation.enums';
import type { SafetyBlock } from '../../remediations/rules/types';
import { FormattedNotificationMessages, escapeHtml } from './notification-formatter';

/** The fields of a remediation the messages use. Loaded with incident, project and releases. */
export interface RemediationMessageSource {
  id: string;
  type: RemediationType;
  status: RemediationStatus;
  decidedBy: string | null;
  failureReason: string | null;
  safetyBlocks: SafetyBlock[];
  confidence: number | null;
  incident: { id: string; title: string };
  project: { name: string | null; githubRepoFullName: string | null };
  targetRelease: { sha: string; environment: string | null } | null;
  rollbackToRelease: { sha: string } | null;
  /** Remediation.verification. For a fix PR it holds the PR link. */
  verification?: Record<string, unknown> | null;
}

const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 7) : 'unknown');

function remediationUrl(frontendUrl: string, source: RemediationMessageSource): string {
  return `${frontendUrl.replace(/\/+$/, '')}/incidents/${source.incident.id}`;
}

export function buildApprovalNeededMessage(
  source: RemediationMessageSource,
  frontendUrl: string,
): FormattedNotificationMessages {
  const project = source.project.githubRepoFullName ?? source.project.name ?? 'project';
  const action =
    source.type === RemediationType.ROLLBACK
      ? `Roll back to ${short(source.rollbackToRelease?.sha)}`
      : source.type === RemediationType.PROPOSE_PR
        ? 'Open a fix pull request (tested in a sandbox, never merged automatically)'
        : 'Acknowledge and notify the developer';
  const url = remediationUrl(frontendUrl, source);
  const subject = `[APPROVAL NEEDED] ${project}: ${action}`;
  const text = [
    'APPROVAL NEEDED',
    `Project: ${project}`,
    `Incident: ${source.incident.title}`,
    `Proposed action: ${action}`,
    `Review: ${url}`,
  ].join('\n');
  const telegramHtml = [
    '<b>APPROVAL NEEDED</b>',
    `<b>Project:</b> ${escapeHtml(project)}`,
    `<b>Incident:</b> ${escapeHtml(source.incident.title)}`,
    `<b>Proposed action:</b> ${escapeHtml(action)}`,
    `<a href="${escapeHtml(url)}">Review</a>`,
  ].join('\n');
  return { subject, text, html: `<p>${escapeHtml(text).replace(/\n/g, '<br/>')}</p>`, telegramHtml };
}

export function buildRemediationResultMessage(
  source: RemediationMessageSource,
  frontendUrl: string,
): FormattedNotificationMessages {
  const project = source.project.githubRepoFullName ?? source.project.name ?? 'project';
  const outcome =
    source.status === RemediationStatus.SUCCEEDED
      ? 'SUCCEEDED'
      : source.status === RemediationStatus.FAILED
        ? 'FAILED'
        : 'REFUSED';
  const detail =
    source.status === RemediationStatus.REFUSED
      ? source.safetyBlocks.map((b) => b.message).join(' ') || 'A safety rule applied.'
      : source.status === RemediationStatus.FAILED
        ? source.failureReason ?? 'No reason recorded.'
        : source.type === RemediationType.ROLLBACK
          ? `Rolled back to ${short(source.rollbackToRelease?.sha)}. The incident is resolved.`
          : source.type === RemediationType.PROPOSE_PR
            ? `Fix pull request opened: ${String(source.verification?.prUrl ?? 'link unavailable')}. Review it before merging. OpsIntel never merges.`
            : 'The developer was notified. Production was not changed.';
  const url = remediationUrl(frontendUrl, source);
  const subject = `[REMEDIATION ${outcome}] ${project}`;
  const text = [
    `REMEDIATION ${outcome}`,
    `Project: ${project}`,
    `Incident: ${source.incident.title}`,
    `Detail: ${detail}`,
    `View: ${url}`,
  ].join('\n');
  const telegramHtml = [
    `<b>REMEDIATION ${outcome}</b>`,
    `<b>Project:</b> ${escapeHtml(project)}`,
    `<b>Incident:</b> ${escapeHtml(source.incident.title)}`,
    `<b>Detail:</b> ${escapeHtml(detail)}`,
    `<a href="${escapeHtml(url)}">View incident</a>`,
  ].join('\n');
  return { subject, text, html: `<p>${escapeHtml(text).replace(/\n/g, '<br/>')}</p>`, telegramHtml };
}
