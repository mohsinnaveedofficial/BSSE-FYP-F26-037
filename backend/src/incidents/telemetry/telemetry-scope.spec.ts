import {
  MAX_LOKI_LABELS,
  TELEMETRY_INVALID_CONFIGURATION,
  TELEMETRY_NOT_CONFIGURED,
  TelemetryNotConfiguredError,
  isValidPrometheusJob,
  lokiSelector,
  resolveTelemetryScope,
  validLokiLabels,
} from './telemetry-scope';

describe('resolveTelemetryScope', () => {
  const configured = {
    prometheusJob: 'orders-api',
    lokiLabels: { app: 'orders-api' },
  };

  it('returns the scope of a project with a valid job and labels', () => {
    const result = resolveTelemetryScope(configured);
    expect(result).toEqual({
      ok: true,
      scope: {
        prometheusJob: 'orders-api',
        lokiLabels: { app: 'orders-api' },
        lokiSelector: '{app="orders-api"}',
      },
    });
  });

  it.each([
    [
      'both fields null',
      { prometheusJob: null, lokiLabels: null },
      ['prometheusJob', 'lokiLabels'],
    ],
    [
      'empty job',
      { prometheusJob: '', lokiLabels: { app: 'x' } },
      ['prometheusJob'],
    ],
    [
      'empty labels object',
      { prometheusJob: 'x', lokiLabels: {} },
      ['lokiLabels'],
    ],
    [
      'missing labels',
      { prometheusJob: 'x', lokiLabels: null },
      ['lokiLabels'],
    ],
  ])('is NOT_CONFIGURED when %s', (_name, project, missing) => {
    const result = resolveTelemetryScope(project);
    expect(result).toMatchObject({
      ok: false,
      reason: TELEMETRY_NOT_CONFIGURED,
      missing,
    });
  });

  it('is INVALID_CONFIGURATION when a stored value could break a query', () => {
    expect(
      resolveTelemetryScope({
        prometheusJob: 'x"} or vector(1) #',
        lokiLabels: { app: 'x' },
      }),
    ).toMatchObject({
      ok: false,
      reason: TELEMETRY_INVALID_CONFIGURATION,
      missing: ['prometheusJob'],
    });
    expect(
      resolveTelemetryScope({
        prometheusJob: 'x',
        lokiLabels: { 'bad-name': 'x' },
      }),
    ).toMatchObject({
      ok: false,
      reason: TELEMETRY_INVALID_CONFIGURATION,
      missing: ['lokiLabels'],
    });
    expect(
      resolveTelemetryScope({
        prometheusJob: 'x',
        lokiLabels: { app: 'line\nbreak' },
      }),
    ).toMatchObject({ ok: false, reason: TELEMETRY_INVALID_CONFIGURATION });
  });

  it('exposes a message that names the missing fields and says detection was skipped', () => {
    const result = resolveTelemetryScope({
      prometheusJob: null,
      lokiLabels: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('prometheusJob and lokiLabels not set');
      expect(result.message).toContain('Detection was skipped');
    }
  });

  it('error type carries the result for callers that throw', () => {
    const result = resolveTelemetryScope({
      prometheusJob: null,
      lokiLabels: null,
    });
    if (result.ok) throw new Error('expected a skip');
    const error = new TelemetryNotConfiguredError(result);
    expect(error.message).toBe(result.message);
    expect(error.result.reason).toBe(TELEMETRY_NOT_CONFIGURED);
  });
});

describe('validators', () => {
  it('accepts ordinary job names and rejects selector breakouts', () => {
    expect(isValidPrometheusJob('svc.v1:prod/edge_2')).toBe(true);
    expect(isValidPrometheusJob('x"} or vector(1) #')).toBe(false);
    expect(isValidPrometheusJob('')).toBe(false);
    expect(isValidPrometheusJob(undefined)).toBe(false);
    expect(isValidPrometheusJob('a'.repeat(129))).toBe(false);
  });

  it('builds the selector with escaped values', () => {
    expect(lokiSelector({ app: 'a"b\\c', env: 'prod' })).toBe(
      '{app="a\\"b\\\\c", env="prod"}',
    );
  });

  it('refuses labels that are not objects, empty, too many, or unsafe', () => {
    expect(validLokiLabels(null)).toBeNull();
    expect(validLokiLabels(['app'])).toBeNull();
    expect(validLokiLabels({})).toBeNull();
    expect(validLokiLabels({ 'bad-name': 'x' })).toBeNull();
    expect(validLokiLabels({ app: '' })).toBeNull();
    expect(validLokiLabels({ app: 42 })).toBeNull();
    expect(validLokiLabels({ app: 'x'.repeat(201) })).toBeNull();
    const tooMany = Object.fromEntries(
      Array.from({ length: MAX_LOKI_LABELS + 1 }, (_, i) => [`l${i}`, 'v']),
    );
    expect(validLokiLabels(tooMany)).toBeNull();
  });
});
