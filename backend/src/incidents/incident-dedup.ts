/**
 * Decide what a firing check does with incidents: create a new one, update the
 * open incident for the same problem, or reopen a recently resolved one.
 *
 * One ongoing problem is one incident. While an incident of the project is open,
 * every firing check updates it. After it is resolved, a firing check that shares
 * a firing signal with it reopens it, but only within the cooldown. Anything else
 * creates a new incident.
 */
export type IncidentAction =
  | { kind: 'CREATE' }
  | { kind: 'UPDATE'; incidentId: string }
  | { kind: 'REOPEN'; incidentId: string };

export interface IncidentRef {
  id: string;
  /** Firing signal names saved when the incident was created. */
  firingSignals: string[];
  resolvedAt: Date | null;
}

export interface PlanInput {
  /** Most recent incident of the project that is not resolved or dismissed. */
  open: IncidentRef | null;
  /** Most recently resolved incident of the project. */
  lastResolved: IncidentRef | null;
  /** Signals that fire in the current check. */
  firingSignals: string[];
  now: Date;
  cooldownMs: number;
}

/** Names of the signals whose status is FIRING in a decision. */
export function firingSignalNames(
  signals: ReadonlyArray<{ signal: string; status: string }>,
): string[] {
  return [...new Set(signals.filter((s) => s.status === 'FIRING').map((s) => s.signal))].sort();
}

export function sharesSignal(a: string[], b: string[]): boolean {
  const set = new Set(a);
  return b.some((s) => set.has(s));
}

export function planIncidentAction(input: PlanInput): IncidentAction {
  if (input.open) {
    return { kind: 'UPDATE', incidentId: input.open.id };
  }
  const last = input.lastResolved;
  if (
    last &&
    last.resolvedAt &&
    input.now.getTime() - last.resolvedAt.getTime() <= input.cooldownMs &&
    sharesSignal(last.firingSignals, input.firingSignals)
  ) {
    return { kind: 'REOPEN', incidentId: last.id };
  }
  return { kind: 'CREATE' };
}
