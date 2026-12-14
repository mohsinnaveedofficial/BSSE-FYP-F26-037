import { resolveTelemetryScope } from '../../incidents/telemetry/telemetry-scope';
import {
  applyOnboardingTelemetry,
  onboardingTelemetryScope,
} from './telemetry-scope';

describe('onboardingTelemetryScope', () => {
  it('uses the sanitized project name as the app identity, job and label', () => {
    expect(onboardingTelemetryScope('Orders API!')).toEqual({
      prometheusJob: 'orders-api',
      lokiLabels: { app: 'orders-api' },
    });
  });

  it('produces a scope the detector accepts (no fallback needed)', () => {
    const scope = onboardingTelemetryScope('Ledger Service');
    expect(
      resolveTelemetryScope({
        prometheusJob: scope.prometheusJob,
        lokiLabels: scope.lokiLabels,
      }).ok,
    ).toBe(true);
  });

  it('falls back to "app" for a name with no usable characters', () => {
    expect(onboardingTelemetryScope('!!!')).toEqual({
      prometheusJob: 'app',
      lokiLabels: { app: 'app' },
    });
  });
});

describe('applyOnboardingTelemetry', () => {
  it('fills an unset project and reports the change', () => {
    const project = {
      name: 'Orders API',
      prometheusJob: null,
      lokiLabels: null,
    };
    expect(applyOnboardingTelemetry(project)).toBe(true);
    expect(project).toEqual({
      name: 'Orders API',
      prometheusJob: 'orders-api',
      lokiLabels: { app: 'orders-api' },
    });
  });

  it('treats an empty labels object as unset', () => {
    const project = { name: 'orders', prometheusJob: 'orders', lokiLabels: {} };
    expect(applyOnboardingTelemetry(project)).toBe(true);
    expect(project.lokiLabels).toEqual({ app: 'orders' });
    expect(project.prometheusJob).toBe('orders');
  });

  it('keeps values an admin already set and reports no change', () => {
    const project = {
      name: 'Orders API',
      prometheusJob: 'orders-prod',
      lokiLabels: { app: 'orders', env: 'prod' },
    };
    expect(applyOnboardingTelemetry(project)).toBe(false);
    expect(project).toEqual({
      name: 'Orders API',
      prometheusJob: 'orders-prod',
      lokiLabels: { app: 'orders', env: 'prod' },
    });
  });

  it('is idempotent: a second call at VALIDATED changes nothing', () => {
    const project = { name: 'orders', prometheusJob: null, lokiLabels: null };
    applyOnboardingTelemetry(project);
    expect(applyOnboardingTelemetry(project)).toBe(false);
  });
});
