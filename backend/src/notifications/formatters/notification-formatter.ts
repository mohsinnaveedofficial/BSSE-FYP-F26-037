import { Incident } from '../../incidents/entities/incident.entity';
import { NotificationChannelType } from '../enums/notification.enums';
import { MAX_STACK_TRACE_LENGTH } from '../notifications.constants';

export interface FormattedNotificationMessages {
  subject: string;
  text: string;
  html: string;
  telegramHtml: string;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function truncateStackTrace(
  stackTrace: string | undefined | null,
  maxLength = MAX_STACK_TRACE_LENGTH,
): string | null {
  if (!stackTrace) {
    return null;
  }
  const trimmed = stackTrace.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength).trimEnd()}\n... (truncated)`;
}

export function maskRecipient(
  channel: NotificationChannelType,
  recipient: string,
): string {
  const value = recipient.trim();
  if (channel === NotificationChannelType.EMAIL) {
    const atIdx = value.indexOf('@');
    if (atIdx <= 0) {
      return '***';
    }
    const local = value.slice(0, atIdx);
    const domain = value.slice(atIdx + 1);
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}***@${domain}`;
  }

  // Telegram chat ID or other identifier
  if (value.length <= 4) {
    return `tg:***${value}`;
  }
  return `tg:***${value.slice(-4)}`;
}

export function buildIncidentUrl(frontendUrl: string, incidentId: string): string {
  const base = (frontendUrl || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/incidents/${incidentId}`;
}

export function buildIncidentDetectedMessage(
  incident: Incident,
  frontendUrl: string,
): FormattedNotificationMessages {
  const projectName = incident.project?.name ?? 'Unknown Project';
  const shortSha = incident.release?.sha
    ? incident.release.sha.slice(0, 7)
    : 'unknown';
  const environment = incident.release?.environment ?? 'unknown';
  const incidentUrl = buildIncidentUrl(frontendUrl, incident.id);
  const startedAt =
    incident.detectedAt instanceof Date
      ? incident.detectedAt.toISOString()
      : String(incident.detectedAt);

  const topGroup = incident.errorGroups?.[0];
  const topErrorMessage = topGroup?.message ?? incident.title;
  const fingerprint =
    topGroup?.fingerprint ?? incident.fingerprints?.[0] ?? 'unknown';
  const topFrame = topGroup?.topFrame;
  const frameLocation = topFrame
    ? `${topFrame.file}${topFrame.line !== undefined ? `:${topFrame.line}` : ''}`
    : null;
  const truncatedTrace = truncateStackTrace(topGroup?.sampleStackTrace);

  const errorLogs = incident.evidence?.signals?.errorLogs;
  const metrics5xx = incident.evidence?.signals?.metrics5xx;
  const errorRateSummary = errorLogs
    ? `Errors: ${errorLogs.postDeployCount} vs ${errorLogs.baselineCount} baseline (${errorLogs.ratio.toFixed(2)}x)`
    : 'Errors: N/A';
  const metricsSummary = metrics5xx
    ? `5xx rate: ${(metrics5xx.postDeployRate * 100).toFixed(2)}% vs ${(metrics5xx.baselineRate * 100).toFixed(2)}% baseline`
    : null;
  const rateLine = metricsSummary
    ? `${errorRateSummary} | ${metricsSummary}`
    : errorRateSummary;

  const topSuspect = incident.suspects?.[0];
  const suspectCommitMsg = topSuspect
    ? topSuspect.message.split('\n')[0]
    : 'None identified';
  const suspectSha = topSuspect ? topSuspect.sha.slice(0, 7) : null;
  const suspectAuthor = topSuspect?.author ?? 'Unknown';
  const suspectLocation =
    frameLocation ?? topSuspect?.matchedFiles?.[0] ?? 'N/A';

  const subject = `[${incident.severity}] Incident in ${projectName} (${shortSha} · ${environment})`;

  const textLines = [
    `INCIDENT DETECTED (${incident.severity})`,
    `Project: ${projectName}`,
    `Release: ${shortSha} (${environment})`,
    `Started: ${startedAt}`,
    `Top Error: ${topErrorMessage}`,
    `Fingerprint: ${fingerprint}`,
    `Rate vs Baseline: ${rateLine}`,
    `Top Suspect Commit: ${suspectSha ? `${suspectSha} - ` : ''}${suspectCommitMsg}`,
    `Suspect Author: ${suspectAuthor}`,
    `Location: ${suspectLocation}`,
  ];
  if (truncatedTrace) {
    textLines.push('', 'Stack Trace:', truncatedTrace);
  }
  textLines.push('', `View Incident: ${incidentUrl}`);
  const text = textLines.join('\n');

  const telegramLines = [
    `🚨 <b>INCIDENT DETECTED</b> [${escapeHtml(incident.severity)}]`,
    `<b>Project:</b> ${escapeHtml(projectName)}`,
    `<b>Release:</b> <code>${escapeHtml(shortSha)}</code> (${escapeHtml(environment)})`,
    `<b>Started:</b> ${escapeHtml(startedAt)}`,
    `<b>Top Error:</b> ${escapeHtml(topErrorMessage)}`,
    `<b>Fingerprint:</b> <code>${escapeHtml(fingerprint)}</code>`,
    `<b>Rate vs Baseline:</b> ${escapeHtml(rateLine)}`,
    `<b>Top Suspect:</b> ${suspectSha ? `<code>${escapeHtml(suspectSha)}</code> ` : ''}${escapeHtml(suspectCommitMsg)}`,
    `<b>Author:</b> ${escapeHtml(suspectAuthor)}`,
    `<b>Location:</b> <code>${escapeHtml(suspectLocation)}</code>`,
  ];
  if (truncatedTrace) {
    telegramLines.push(`<pre>${escapeHtml(truncatedTrace)}</pre>`);
  }
  telegramLines.push(
    `<a href="${escapeHtml(incidentUrl)}">View Incident</a>`,
  );
  const telegramHtml = telegramLines.join('\n');

  const html = `
<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827; line-height: 1.5; max-width: 640px; margin: 0 auto; padding: 20px;">
  <div style="border-left: 4px solid #dc2626; padding-left: 16px; margin-bottom: 16px;">
    <h2 style="margin: 0 0 4px 0; color: #dc2626;">Incident Detected (${escapeHtml(incident.severity)})</h2>
    <p style="margin: 0; color: #4b5563;"><strong>${escapeHtml(projectName)}</strong> &middot; Release <code>${escapeHtml(shortSha)}</code> (${escapeHtml(environment)})</p>
  </div>
  <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
    <tr><td style="padding: 6px 0; color: #6b7280; width: 140px;">Started</td><td style="padding: 6px 0;">${escapeHtml(startedAt)}</td></tr>
    <tr><td style="padding: 6px 0; color: #6b7280;">Top Error</td><td style="padding: 6px 0;"><strong>${escapeHtml(topErrorMessage)}</strong></td></tr>
    <tr><td style="padding: 6px 0; color: #6b7280;">Fingerprint</td><td style="padding: 6px 0;"><code>${escapeHtml(fingerprint)}</code></td></tr>
    <tr><td style="padding: 6px 0; color: #6b7280;">Rate vs Baseline</td><td style="padding: 6px 0;">${escapeHtml(rateLine)}</td></tr>
    <tr><td style="padding: 6px 0; color: #6b7280;">Top Suspect</td><td style="padding: 6px 0;">${suspectSha ? `<code>${escapeHtml(suspectSha)}</code> ` : ''}${escapeHtml(suspectCommitMsg)}</td></tr>
    <tr><td style="padding: 6px 0; color: #6b7280;">Author</td><td style="padding: 6px 0;">${escapeHtml(suspectAuthor)}</td></tr>
    <tr><td style="padding: 6px 0; color: #6b7280;">Location</td><td style="padding: 6px 0;"><code>${escapeHtml(suspectLocation)}</code></td></tr>
  </table>
  ${
    truncatedTrace
      ? `<div style="margin-bottom: 16px;"><div style="color: #6b7280; font-size: 12px; margin-bottom: 4px;">Stack Trace</div><pre style="background: #f3f4f6; padding: 12px; border-radius: 6px; overflow-x: auto; font-size: 12px;">${escapeHtml(truncatedTrace)}</pre></div>`
      : ''
  }
  <p><a href="${escapeHtml(incidentUrl)}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 10px 16px; border-radius: 6px;">View Incident</a></p>
</body>
</html>`.trim();

  return { subject, text, html, telegramHtml };
}

export function buildIncidentResolvedMessage(
  incident: Incident,
  frontendUrl: string,
): FormattedNotificationMessages {
  const projectName = incident.project?.name ?? 'Unknown Project';
  const shortSha = incident.release?.sha
    ? incident.release.sha.slice(0, 7)
    : 'unknown';
  const environment = incident.release?.environment ?? 'unknown';
  const incidentUrl = buildIncidentUrl(frontendUrl, incident.id);
  const resolvedAt =
    incident.resolvedAt instanceof Date
      ? incident.resolvedAt.toISOString()
      : new Date().toISOString();

  const subject = `[RESOLVED] Incident in ${projectName} (${shortSha} · ${environment})`;

  const text = [
    `INCIDENT RESOLVED`,
    `Project: ${projectName}`,
    `Release: ${shortSha} (${environment})`,
    `Incident: ${incident.title}`,
    `Resolved: ${resolvedAt}`,
    `View Incident: ${incidentUrl}`,
  ].join('\n');

  const telegramHtml = [
    `✅ <b>INCIDENT RESOLVED</b>`,
    `<b>Project:</b> ${escapeHtml(projectName)} (${escapeHtml(shortSha)} · ${escapeHtml(environment)})`,
    `<b>Title:</b> ${escapeHtml(incident.title)}`,
    `<b>Resolved:</b> ${escapeHtml(resolvedAt)}`,
    `<a href="${escapeHtml(incidentUrl)}">View Incident</a>`,
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827; line-height: 1.5; max-width: 640px; margin: 0 auto; padding: 20px;">
  <div style="border-left: 4px solid #16a34a; padding-left: 16px; margin-bottom: 16px;">
    <h2 style="margin: 0 0 4px 0; color: #16a34a;">Incident Resolved</h2>
    <p style="margin: 0; color: #4b5563;"><strong>${escapeHtml(projectName)}</strong> &middot; Release <code>${escapeHtml(shortSha)}</code> (${escapeHtml(environment)})</p>
  </div>
  <p><strong>${escapeHtml(incident.title)}</strong> was resolved at ${escapeHtml(resolvedAt)}.</p>
  <p><a href="${escapeHtml(incidentUrl)}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 10px 16px; border-radius: 6px;">View Incident</a></p>
</body>
</html>`.trim();

  return { subject, text, html, telegramHtml };
}

export function buildTestNotificationMessage(
  projectName: string,
  channel: NotificationChannelType,
): FormattedNotificationMessages {
  const now = new Date().toISOString();
  const subject = `[OpsIntel] Test Notification for ${projectName}`;
  const text = `This is a test ${channel} notification for project "${projectName}" sent at ${now}.`;
  const telegramHtml = [
    `🔔 <b>OpsIntel Test Notification</b>`,
    `<b>Project:</b> ${escapeHtml(projectName)}`,
    `<b>Channel:</b> ${escapeHtml(channel)}`,
    `<b>Sent at:</b> ${escapeHtml(now)}`,
  ].join('\n');
  const html = `
<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827; line-height: 1.5; max-width: 640px; margin: 0 auto; padding: 20px;">
  <h2 style="margin: 0 0 8px 0;">OpsIntel Test Notification</h2>
  <p>This is a test <strong>${escapeHtml(channel)}</strong> notification for project <strong>${escapeHtml(projectName)}</strong>.</p>
  <p style="color: #6b7280; font-size: 12px;">Sent at ${escapeHtml(now)}</p>
</body>
</html>`.trim();

  return { subject, text, html, telegramHtml };
}
