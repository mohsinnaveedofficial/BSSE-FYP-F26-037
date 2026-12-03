import { IncidentSeverity } from '../enums/incident-severity.enum';
import { DetectorConfig } from './detector-config';
import { ImpactMetrics, SeverityAssessment } from './detection.types';

/**
 * Severity from user impact, not from statistical strength. The inputs are
 * the excess over the baseline, so a service that always returns 3% 5xx does
 * not become MEDIUM after an unrelated deploy.
 *
 *   affectedShare     post 5xx share minus baseline 5xx share
 *   errorsPerRequest  post error logs per request minus the baseline's
 *   latencyRatio      rate of requests slower than the selected histogram
 *                     boundary, post / baseline
 *   crashCount        crashes and restarts in the post window
 *   durationMinutes   length of the post window the evidence covers
 *
 * Rules are evaluated from CRITICAL down; the first match wins. "Sustained"
 * rules use a lower share but apply only after `sustainedMinutes`.
 */
export function assessSeverity(
  impact: ImpactMetrics,
  cfg: DetectorConfig,
): SeverityAssessment {
  const s = cfg.severity;
  const share = impact.affectedShare ?? 0;
  const sustained = impact.durationMinutes >= s.sustainedMinutes;
  const latency = impact.latencyRatio ?? 0;
  const perRequest = impact.errorsPerRequest ?? 0;

  const result = (
    severity: IncidentSeverity,
    rule: string,
    sustainedBump = false,
  ): SeverityAssessment => ({ severity, impact, rule, sustainedBump });

  if (impact.crashCount >= s.critical.crashes) {
    return result(
      IncidentSeverity.CRITICAL,
      `CRITICAL: crashCount ${impact.crashCount} >= ${s.critical.crashes}`,
    );
  }
  if (share >= s.critical.affectedShare) {
    return result(
      IncidentSeverity.CRITICAL,
      `CRITICAL: affectedShare ${fmt(share)} >= ${s.critical.affectedShare}`,
    );
  }
  if (sustained && share >= s.critical.sustainedShare) {
    return result(
      IncidentSeverity.CRITICAL,
      `CRITICAL: affectedShare ${fmt(share)} >= ${s.critical.sustainedShare} for ${impact.durationMinutes.toFixed(0)} min`,
      true,
    );
  }
  if (impact.crashCount >= s.high.crashes) {
    return result(
      IncidentSeverity.HIGH,
      `HIGH: crashCount ${impact.crashCount} >= ${s.high.crashes}`,
    );
  }
  if (share >= s.high.affectedShare) {
    return result(
      IncidentSeverity.HIGH,
      `HIGH: affectedShare ${fmt(share)} >= ${s.high.affectedShare}`,
    );
  }
  if (sustained && share >= s.high.sustainedShare) {
    return result(
      IncidentSeverity.HIGH,
      `HIGH: affectedShare ${fmt(share)} >= ${s.high.sustainedShare} for ${impact.durationMinutes.toFixed(0)} min`,
      true,
    );
  }
  if (latency >= s.high.latencyRatio) {
    return result(
      IncidentSeverity.HIGH,
      `HIGH: latencyRatio ${latency.toFixed(1)} >= ${s.high.latencyRatio}`,
    );
  }
  if (impact.crashCount >= s.medium.crashes) {
    return result(
      IncidentSeverity.MEDIUM,
      `MEDIUM: crashCount ${impact.crashCount} >= ${s.medium.crashes}`,
    );
  }
  if (share >= s.medium.affectedShare) {
    return result(
      IncidentSeverity.MEDIUM,
      `MEDIUM: affectedShare ${fmt(share)} >= ${s.medium.affectedShare}`,
    );
  }
  if (latency >= s.medium.latencyRatio) {
    return result(
      IncidentSeverity.MEDIUM,
      `MEDIUM: latencyRatio ${latency.toFixed(1)} >= ${s.medium.latencyRatio}`,
    );
  }
  if (perRequest >= s.medium.errorsPerRequest) {
    return result(
      IncidentSeverity.MEDIUM,
      `MEDIUM: errorsPerRequest ${fmt(perRequest)} >= ${s.medium.errorsPerRequest}`,
    );
  }
  return result(IncidentSeverity.LOW, 'LOW: below every MEDIUM threshold');
}

function fmt(v: number): string {
  return v.toFixed(4);
}
