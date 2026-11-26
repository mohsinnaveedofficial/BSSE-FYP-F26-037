import { BadRequestException } from '@nestjs/common';
import { IncidentState } from '../enums/incident-state.enum';
import {
  assertValidTransition,
  canTransition,
} from './incident-state-machine';

describe('Incident State Machine', () => {
  describe('canTransition', () => {
    it('allows same-state transitions (no-op)', () => {
      expect(canTransition(IncidentState.DETECTED, IncidentState.DETECTED)).toBe(
        true,
      );
      expect(canTransition(IncidentState.RESOLVED, IncidentState.RESOLVED)).toBe(
        true,
      );
    });

    it('allows valid progressive transitions', () => {
      expect(
        canTransition(IncidentState.DETECTED, IncidentState.ANALYZING),
      ).toBe(true);
      expect(
        canTransition(IncidentState.ANALYZING, IncidentState.SUSPECT_FOUND),
      ).toBe(true);
      expect(
        canTransition(IncidentState.SUSPECT_FOUND, IncidentState.NOTIFIED),
      ).toBe(true);
      expect(
        canTransition(IncidentState.NOTIFIED, IncidentState.RESOLVED),
      ).toBe(true);
    });

    it('allows dismissal or resolution from any active state', () => {
      expect(
        canTransition(IncidentState.DETECTED, IncidentState.DISMISSED),
      ).toBe(true);
      expect(
        canTransition(IncidentState.ANALYZING, IncidentState.DISMISSED),
      ).toBe(true);
      expect(
        canTransition(IncidentState.SUSPECT_FOUND, IncidentState.RESOLVED),
      ).toBe(true);
      expect(
        canTransition(IncidentState.NOTIFIED, IncidentState.DISMISSED),
      ).toBe(true);
    });

    it('allows reopening from RESOLVED or DISMISSED back to DETECTED', () => {
      expect(
        canTransition(IncidentState.RESOLVED, IncidentState.DETECTED),
      ).toBe(true);
      expect(
        canTransition(IncidentState.DISMISSED, IncidentState.DETECTED),
      ).toBe(true);
    });

    it('rejects invalid backward or skipped transitions', () => {
      // Cannot skip directly from DETECTED to NOTIFIED
      expect(
        canTransition(IncidentState.DETECTED, IncidentState.NOTIFIED),
      ).toBe(false);
      // Cannot go backwards from ANALYZING to DETECTED
      expect(
        canTransition(IncidentState.ANALYZING, IncidentState.DETECTED),
      ).toBe(false);
      // Cannot go from RESOLVED directly to ANALYZING
      expect(
        canTransition(IncidentState.RESOLVED, IncidentState.ANALYZING),
      ).toBe(false);
    });
  });

  describe('assertValidTransition', () => {
    it('does not throw for valid transition', () => {
      expect(() =>
        assertValidTransition(IncidentState.DETECTED, IncidentState.ANALYZING),
      ).not.toThrow();
    });

    it('throws BadRequestException for invalid transition', () => {
      expect(() =>
        assertValidTransition(IncidentState.DETECTED, IncidentState.NOTIFIED),
      ).toThrow(BadRequestException);
    });
  });
});
