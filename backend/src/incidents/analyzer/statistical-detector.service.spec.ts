import { ConfigService } from '@nestjs/config';
import { StatisticalDetectorService } from './statistical-detector.service';
import { IncidentSeverity } from '../enums/incident-severity.enum';

describe('StatisticalDetectorService', () => {
  let detector: StatisticalDetectorService;
  let configService: ConfigService;

  beforeEach(() => {
    configService = new ConfigService();
    detector = new StatisticalDetectorService(configService);
  });

  it('reports no incident when error rate is flat', () => {
    const result = detector.evaluate({
      baselineErrorLogs: 5,
      postDeployErrorLogs: 5,
      baseline5xxRate: 0.01,
      postDeploy5xxRate: 0.01,
      postDeployTraffic: 100,
      hasNewFingerprint: false,
    });

    expect(result.isIncident).toBe(false);
    expect(result.rateRatio).toBe(1.0);
  });

  it('detects incident when error rate spikes significantly', () => {
    const result = detector.evaluate({
      baselineErrorLogs: 1,
      postDeployErrorLogs: 20,
      baseline5xxRate: 0.0,
      postDeploy5xxRate: 0.35,
      postDeployTraffic: 100,
      hasNewFingerprint: true,
    });

    expect(result.isIncident).toBe(true);
    expect(result.severity).toBe(IncidentSeverity.CRITICAL);
    expect(result.rateRatio).toBeGreaterThan(5);
    expect(result.pValue).toBeLessThan(0.01);
  });

  it('blocks incident detection under low traffic (guard check)', () => {
    const result = detector.evaluate({
      baselineErrorLogs: 0,
      postDeployErrorLogs: 5,
      baseline5xxRate: 0.0,
      postDeploy5xxRate: 0.5,
      postDeployTraffic: 2, // Less than minTraffic (5)
      hasNewFingerprint: true,
    });

    expect(result.isIncident).toBe(false);
    expect(result.guardBlocked).toBe('LOW_TRAFFIC');
    expect(result.reason).toContain('Traffic too low');
  });

  it('blocks incident detection when absolute increase is trivial', () => {
    const result = detector.evaluate({
      baselineErrorLogs: 0,
      postDeployErrorLogs: 1, // Increase of 1, below minAbsoluteIncrease (3)
      baseline5xxRate: 0.0,
      postDeploy5xxRate: 0.0,
      postDeployTraffic: 50,
      hasNewFingerprint: false,
    });

    expect(result.isIncident).toBe(false);
    expect(result.guardBlocked).toBe('MIN_INCREASE');
  });
});
