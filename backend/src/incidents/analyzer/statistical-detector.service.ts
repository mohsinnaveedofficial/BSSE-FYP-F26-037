import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IncidentSeverity } from '../enums/incident-severity.enum';
import {
  DEFAULT_COOLDOWN_MINUTES,
  DEFAULT_MIN_ABSOLUTE_INCREASE,
  DEFAULT_MIN_EVENTS,
  DEFAULT_MIN_TRAFFIC,
  DEFAULT_RATE_RATIO_THRESHOLD,
} from '../incidents.constants';

export interface DetectionInput {
  baselineErrorLogs: number;
  postDeployErrorLogs: number;
  baseline5xxRate: number;
  postDeploy5xxRate: number;
  postDeployTraffic: number;
  hasNewFingerprint: boolean;
}

export interface DetectionResult {
  isIncident: boolean;
  severity: IncidentSeverity;
  rateRatio: number;
  pValue: number;
  confidence: number;
  reason: string;
  guardBlocked?: string;
}

@Injectable()
export class StatisticalDetectorService {
  private readonly rateRatioThreshold: number;
  private readonly minTraffic: number;
  private readonly minAbsoluteIncrease: number;
  private readonly minEvents: number;

  constructor(private readonly configService: ConfigService) {
    this.rateRatioThreshold =
      this.configService.get<number>('DETECTOR_RATE_RATIO_THRESHOLD') ??
      DEFAULT_RATE_RATIO_THRESHOLD;
    this.minTraffic =
      this.configService.get<number>('DETECTOR_MIN_TRAFFIC') ??
      DEFAULT_MIN_TRAFFIC;
    this.minAbsoluteIncrease =
      this.configService.get<number>('DETECTOR_MIN_ABSOLUTE_INCREASE') ??
      DEFAULT_MIN_ABSOLUTE_INCREASE;
    this.minEvents =
      this.configService.get<number>('DETECTOR_MIN_EVENTS') ??
      DEFAULT_MIN_EVENTS;
  }

  evaluate(input: DetectionInput): DetectionResult {
    // ── Guard 1: Minimum traffic check ──────────────────────────────────────
    if (input.postDeployTraffic < this.minTraffic) {
      return {
        isIncident: false,
        severity: IncidentSeverity.LOW,
        rateRatio: 1.0,
        pValue: 1.0,
        confidence: 0,
        reason: `Traffic too low (${input.postDeployTraffic} < min ${this.minTraffic}) to conclude degradation`,
        guardBlocked: 'LOW_TRAFFIC',
      };
    }

    // Determine event counts for both signals
    const baselineEvents = input.baselineErrorLogs;
    const postEvents = input.postDeployErrorLogs;
    const absoluteIncrease = postEvents - baselineEvents;

    // Rate ratio calculation with Laplace smoothing to avoid division by zero
    const rateRatio = (postEvents + 1) / (baselineEvents + 1);

    // Poisson 2-sample test p-value:
    // Under H0: lambda_baseline = lambda_post, P(PostEvents >= k | N = k1 + k2)
    // using Binomial(N, 0.5)
    const pValue = this.poissonTwoSamplePValue(baselineEvents, postEvents);
    const confidence = Math.max(0, Math.min(1, 1 - pValue));

    // Also check 5xx rate signal from Prometheus
    const has5xxSpike =
      input.postDeploy5xxRate > 0.05 &&
      (input.baseline5xxRate === 0 ||
        input.postDeploy5xxRate / Math.max(0.001, input.baseline5xxRate) >=
          this.rateRatioThreshold);

    // ── Guard 2: Minimum absolute increase and event count ──────────────────
    if (
      !has5xxSpike &&
      (postEvents < this.minEvents || absoluteIncrease < this.minAbsoluteIncrease)
    ) {
      return {
        isIncident: false,
        severity: IncidentSeverity.LOW,
        rateRatio,
        pValue,
        confidence,
        reason: `Error count change (+${absoluteIncrease}, total ${postEvents}) below threshold (+${this.minAbsoluteIncrease})`,
        guardBlocked: 'MIN_INCREASE',
      };
    }

    // ── Test condition ──────────────────────────────────────────────────────
    // An incident is detected if:
    // (a) rate ratio >= threshold AND pValue < 0.05 OR
    // (b) a distinct new fingerprint appeared with substantial errors OR
    // (c) 5xx error rate has a distinct spike
    const isDegraded =
      (rateRatio >= this.rateRatioThreshold && pValue < 0.1) ||
      (input.hasNewFingerprint && postEvents >= this.minEvents) ||
      has5xxSpike;

    if (!isDegraded) {
      return {
        isIncident: false,
        severity: IncidentSeverity.LOW,
        rateRatio,
        pValue,
        confidence,
        reason: `Error rate is within normal baseline limits (ratio ${rateRatio.toFixed(2)}, p-value ${pValue.toFixed(4)})`,
      };
    }

    // Determine severity
    let severity = IncidentSeverity.MEDIUM;
    if (rateRatio >= 10.0 || input.postDeploy5xxRate >= 0.25) {
      severity = IncidentSeverity.CRITICAL;
    } else if (rateRatio >= 4.0 || input.postDeploy5xxRate >= 0.1) {
      severity = IncidentSeverity.HIGH;
    }

    const reasons: string[] = [];
    if (rateRatio >= this.rateRatioThreshold) {
      reasons.push(
        `Error log count increased by ${rateRatio.toFixed(1)}x (${baselineEvents} -> ${postEvents})`,
      );
    }
    if (has5xxSpike) {
      reasons.push(
        `5xx rate increased to ${input.postDeploy5xxRate.toFixed(2)} req/s`,
      );
    }
    if (input.hasNewFingerprint) {
      reasons.push('New error fingerprint not present in baseline detected');
    }

    return {
      isIncident: true,
      severity,
      rateRatio,
      pValue,
      confidence,
      reason: reasons.join('; '),
    };
  }

  /**
   * One-tailed exact binomial test for Poisson rate comparison:
   * Probability of observing >= k2 successes out of (k1 + k2) trials with p = 0.5.
   */
  private poissonTwoSamplePValue(k1: number, k2: number): number {
    const n = k1 + k2;
    if (n === 0) {
      return 1.0;
    }
    if (k2 <= k1) {
      return 0.5;
    }

    // For large N, use normal approximation with continuity correction
    if (n > 50) {
      const mu = n * 0.5;
      const sigma = Math.sqrt(n * 0.25);
      const z = (k2 - 0.5 - mu) / sigma;
      return this.standardNormalCdf(-z);
    }

    // Exact binomial sum: sum_{i=k2}^n C(n, i) * (0.5)^n
    let sumProb = 0;
    for (let i = k2; i <= n; i++) {
      sumProb += this.binomialCoeff(n, i) * Math.pow(0.5, n);
    }
    return Math.min(1.0, Math.max(0.0, sumProb));
  }

  private binomialCoeff(n: number, k: number): number {
    if (k < 0 || k > n) return 0;
    if (k === 0 || k === n) return 1;
    const c = Math.min(k, n - k);
    let res = 1;
    for (let i = 1; i <= c; i++) {
      res = (res * (n - c + i)) / i;
    }
    return res;
  }

  private standardNormalCdf(z: number): number {
    // Error function approximation
    const t = 1.0 / (1.0 + 0.2316419 * Math.abs(z));
    const d = 0.3989423 * Math.exp((-z * z) / 2);
    const prob =
      d *
      t *
      (0.3193815 +
        t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? 1.0 - prob : prob;
  }
}
