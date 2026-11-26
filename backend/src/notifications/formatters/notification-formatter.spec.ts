import { Incident } from '../../incidents/entities/incident.entity';
import { IncidentSeverity } from '../../incidents/enums/incident-severity.enum';
import { IncidentState } from '../../incidents/enums/incident-state.enum';
import { NotificationChannelType } from '../enums/notification.enums';
import {
  buildIncidentDetectedMessage,
  buildIncidentResolvedMessage,
  buildTestNotificationMessage,
  escapeHtml,
  maskRecipient,
  truncateStackTrace,
} from './notification-formatter';

describe('notification-formatter', () => {
  const baseIncident: Incident = {
    id: 'inc-123',
    projectId: 'proj-1',
    project: {
      id: 'proj-1',
      name: 'Ops <Demo> & Co',
      ownerId: 'user-1',
    } as any,
    releaseId: 'rel-1',
    release: {
      id: 'rel-1',
      sha: 'abcdef1234567890',
      environment: 'production',
    } as any,
    title: 'Spike in 500 errors',
    state: IncidentState.SUSPECT_FOUND,
    severity: IncidentSeverity.HIGH,
    fingerprints: ['fp-auth-500'],
    errorGroups: [
      {
        fingerprint: 'fp-auth-500',
        count: 42,
        message: 'TypeError: Cannot read <token> of undefined & null',
        topFrame: {
          file: 'src/auth/auth.service.ts',
          function: 'login',
          line: 88,
        },
        sampleStackTrace: 'Error: boom\n' + 'at fn (file.ts:1:1)\n'.repeat(60),
        isNew: true,
      },
    ],
    suspects: [
      {
        sha: '9988776655443322',
        message: 'fix: parse <script>alert(1)</script> header\n\nDetailed body',
        author: 'Alice <alice@example.com>',
        score: 0.95,
        reason: 'Touched auth.service.ts',
        matchedFiles: ['src/auth/auth.service.ts'],
      },
    ],
    evidence: {
      signals: {
        errorLogs: {
          baselineCount: 2,
          postDeployCount: 42,
          ratio: 21,
        },
        metrics5xx: {
          baselineRate: 0.005,
          postDeployRate: 0.125,
          totalTraffic: 1000,
        },
      },
      windows: {
        baseline: { start: '2026-01-01T11:45:00Z', end: '2026-01-01T12:00:00Z' },
        postDeploy: { start: '2026-01-01T12:00:00Z', end: '2026-01-01T12:03:00Z' },
      },
      queries: {},
      reason: 'Error rate spiked',
    },
    detectedAt: new Date('2026-01-01T12:03:00.000Z'),
    resolvedAt: new Date('2026-01-01T12:15:00.000Z'),
    timeline: [],
    createdAt: new Date('2026-01-01T12:03:00.000Z'),
    updatedAt: new Date('2026-01-01T12:03:00.000Z'),
  };

  it('escapes HTML special characters safely', () => {
    expect(escapeHtml('<script>alert("xss") & more</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;) &amp; more&lt;/script&gt;',
    );
  });

  it('truncates long stack traces', () => {
    const longTrace = 'a'.repeat(700);
    const truncated = truncateStackTrace(longTrace, 100);
    expect(truncated).not.toBeNull();
    expect(truncated!.length).toBeLessThan(130);
    expect(truncated).toContain('... (truncated)');
  });

  it('masks email and Telegram recipients', () => {
    expect(maskRecipient(NotificationChannelType.EMAIL, 'alice@example.com')).toBe(
      'al***@example.com',
    );
    expect(maskRecipient(NotificationChannelType.TELEGRAM, '123456789')).toBe(
      'tg:***6789',
    );
  });

  it('builds incident detected message with all fields, escaped markup, and truncated stack trace', () => {
    const msg = buildIncidentDetectedMessage(
      baseIncident,
      'https://app.opsintel.io/',
    );

    expect(msg.subject).toContain('[HIGH]');
    expect(msg.subject).toContain('abcdef1');
    expect(msg.subject).toContain('production');

    // Telegram HTML must escape user/log content
    expect(msg.telegramHtml).toContain('Ops &lt;Demo&gt; &amp; Co');
    expect(msg.telegramHtml).toContain('<code>abcdef1</code> (production)');
    expect(msg.telegramHtml).toContain(
      'TypeError: Cannot read &lt;token&gt; of undefined &amp; null',
    );
    expect(msg.telegramHtml).toContain('<code>fp-auth-500</code>');
    expect(msg.telegramHtml).toContain('42 vs 2 baseline (21.00x)');
    expect(msg.telegramHtml).toContain('12.50% vs 0.50% baseline');
    expect(msg.telegramHtml).toContain('2026-01-01T12:03:00.000Z');
    expect(msg.telegramHtml).toContain(
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    );
    expect(msg.telegramHtml).not.toContain('<script>');
    expect(msg.telegramHtml).toContain('Alice &lt;alice@example.com&gt;');
    expect(msg.telegramHtml).toContain('src/auth/auth.service.ts:88');
    expect(msg.telegramHtml).toContain('... (truncated)');
    expect(msg.telegramHtml).toContain(
      '<a href="https://app.opsintel.io/incidents/inc-123">View Incident</a>',
    );

    // Email HTML also escapes markup and includes plain-text version
    expect(msg.html).not.toContain('<script>');
    expect(msg.html).toContain('https://app.opsintel.io/incidents/inc-123');
    expect(msg.text).toContain('View Incident: https://app.opsintel.io/incidents/inc-123');
    expect(msg.text).toContain('... (truncated)');
  });

  it('builds short resolved message', () => {
    const msg = buildIncidentResolvedMessage(
      baseIncident,
      'https://app.opsintel.io',
    );

    expect(msg.subject).toContain('[RESOLVED]');
    expect(msg.telegramHtml).toContain('INCIDENT RESOLVED');
    expect(msg.telegramHtml).toContain('abcdef1');
    expect(msg.telegramHtml).toContain('https://app.opsintel.io/incidents/inc-123');
    expect(msg.text).toContain('INCIDENT RESOLVED');
  });

  it('builds test notification message', () => {
    const msg = buildTestNotificationMessage(
      'MyApp',
      NotificationChannelType.TELEGRAM,
    );
    expect(msg.subject).toContain('Test Notification');
    expect(msg.telegramHtml).toContain('MyApp');
    expect(msg.telegramHtml).toContain('TELEGRAM');
  });
});
