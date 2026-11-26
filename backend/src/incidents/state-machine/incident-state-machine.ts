import { BadRequestException } from '@nestjs/common';
import { IncidentState } from '../enums/incident-state.enum';

export const VALID_INCIDENT_TRANSITIONS: Record<IncidentState, IncidentState[]> = {
  [IncidentState.DETECTED]: [
    IncidentState.ANALYZING,
    IncidentState.DISMISSED,
    IncidentState.RESOLVED,
  ],
  [IncidentState.ANALYZING]: [
    IncidentState.SUSPECT_FOUND,
    IncidentState.DISMISSED,
    IncidentState.RESOLVED,
  ],
  [IncidentState.SUSPECT_FOUND]: [
    IncidentState.NOTIFIED,
    IncidentState.RESOLVED,
    IncidentState.DISMISSED,
  ],
  [IncidentState.NOTIFIED]: [
    IncidentState.RESOLVED,
    IncidentState.DISMISSED,
  ],
  [IncidentState.RESOLVED]: [
    IncidentState.DETECTED,
  ],
  [IncidentState.DISMISSED]: [
    IncidentState.DETECTED,
  ],
};

export function canTransition(from: IncidentState, to: IncidentState): boolean {
  if (from === to) {
    return true;
  }
  return VALID_INCIDENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidTransition(
  from: IncidentState,
  to: IncidentState,
): void {
  if (!canTransition(from, to)) {
    throw new BadRequestException(
      `Invalid incident state transition from ${from} to ${to}`,
    );
  }
}
