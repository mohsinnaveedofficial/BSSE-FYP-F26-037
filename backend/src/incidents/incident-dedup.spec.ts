import { firingSignalNames, planIncidentAction, IncidentRef } from './incident-dedup';

const NOW = new Date('2026-12-08T12:00:00Z');
const MIN = 60_000;
const COOLDOWN = 30 * MIN;

const resolved = (minutesAgo: number, firingSignals: string[]): IncidentRef => ({
  id: 'old',
  firingSignals,
  resolvedAt: new Date(NOW.getTime() - minutesAgo * MIN),
});
const open = (firingSignals: string[]): IncidentRef => ({ id: 'open', firingSignals, resolvedAt: null });

describe('planIncidentAction', () => {
  it('creates an incident when nothing is open or recently resolved', () => {
    expect(
      planIncidentAction({ open: null, lastResolved: null, firingSignals: ['errorLogs'], now: NOW, cooldownMs: COOLDOWN }),
    ).toEqual({ kind: 'CREATE' });
  });

  it('updates the open incident for the same problem instead of creating one', () => {
    expect(
      planIncidentAction({ open: open(['errorLogs']), lastResolved: null, firingSignals: ['errorLogs'], now: NOW, cooldownMs: COOLDOWN }),
    ).toEqual({ kind: 'UPDATE', incidentId: 'open' });
  });

  it('reopens a recently resolved incident when the same signal fires again', () => {
    expect(
      planIncidentAction({ open: null, lastResolved: resolved(2, ['errorLogs']), firingSignals: ['errorLogs'], now: NOW, cooldownMs: COOLDOWN }),
    ).toEqual({ kind: 'REOPEN', incidentId: 'old' });
  });

  it('target-down case: a scrape outage that fires the crash rule again after an auto-resolve reopens, not a new incident', () => {
    // The soak's outage fired "crashes" (target down). A clean redeploy resolved the
    // incident a minute later; the next check still sees the same outage.
    const plan = planIncidentAction({
      open: null,
      lastResolved: resolved(1, firingSignalNames([{ signal: 'crashes', status: 'FIRING' }, { signal: 'errorLogs', status: 'OK' }])),
      firingSignals: firingSignalNames([{ signal: 'crashes', status: 'FIRING' }]),
      now: NOW,
      cooldownMs: COOLDOWN,
    });
    expect(plan).toEqual({ kind: 'REOPEN', incidentId: 'old' });
  });

  it('target-down case while an incident is open: the crash rule updates that incident, not a second one', () => {
    // The target stops answering while an error-rate incident is still open.
    const plan = planIncidentAction({
      open: open(['errorLogs']),
      lastResolved: null,
      firingSignals: firingSignalNames([{ signal: 'crashes', status: 'FIRING' }]),
      now: NOW,
      cooldownMs: COOLDOWN,
    });
    expect(plan).toEqual({ kind: 'UPDATE', incidentId: 'open' });
  });

  it('creates a new incident when the resolved one was outside the cooldown', () => {
    expect(
      planIncidentAction({ open: null, lastResolved: resolved(45, ['crashes']), firingSignals: ['crashes'], now: NOW, cooldownMs: COOLDOWN }),
    ).toEqual({ kind: 'CREATE' });
  });

  it('creates a new incident for a different problem even within the cooldown', () => {
    expect(
      planIncidentAction({ open: null, lastResolved: resolved(2, ['crashes']), firingSignals: ['http5xx'], now: NOW, cooldownMs: COOLDOWN }),
    ).toEqual({ kind: 'CREATE' });
  });
});

describe('firingSignalNames', () => {
  it('keeps only firing signals, unique and sorted', () => {
    expect(
      firingSignalNames([
        { signal: 'http5xx', status: 'FIRING' },
        { signal: 'errorLogs', status: 'OK' },
        { signal: 'crashes', status: 'FIRING' },
        { signal: 'http5xx', status: 'FIRING' },
      ]),
    ).toEqual(['crashes', 'http5xx']);
  });
});
