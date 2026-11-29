// Demo data for the Rollbacks page.

export const rollbackTargets = [
  {
    id: "checkout-api",
    service: "checkout-api",
    env: "production",
    tag: "verified safe",
    from: "v2.14.3",
    to: "v2.13.9",
    digest: "1d90be7",
    note: "Previous version held SLO for 11 days. No migration in v2.14.x.",
    reason: "INC-2481 · capture latency regression",
  },
  {
    id: "payments-worker",
    service: "payments-worker",
    env: "production",
    tag: "requires drain",
    from: "v1.8.7",
    to: "v1.8.6",
    digest: "a11c903",
    note: "Rollback leaves two consumers on the old binding; requires queue drain first.",
    reason: "INC-2477 · routing key collision",
  },
  {
    id: "storefront-web",
    service: "storefront-web",
    env: "production",
    tag: "verified safe",
    from: "v5.2.1",
    to: "v5.2.0",
    digest: "90c1f4d",
    note: "Blue/green target still warm for 20 minutes.",
    reason: "Manual — no active incident",
  },
];

export const safetyGates = [
  "Target image resolved and digest-checked before start.",
  "Migration compatibility inspected; destructive migrations block the run.",
  "Two-person approval applies when enabled in settings.",
  "Rollback history is written to the audit log either way.",
];

export const lastExecution = {
  title: "payments-worker · v1.8.7 → v1.8.6",
  meta: "54s · completed · two-person approved",
  note: "Queue drained to zero before the switch; no failed settlements recorded.",
};

// result: "completed" | "aborted"
export const rollbackHistory = [
  { service: "payments-worker", path: "v1.8.7 → v1.8.6", env: "production", by: "d.osei", when: "yesterday 11:04", duration: "54s", result: "completed" },
  { service: "checkout-api", path: "v2.13.9 → v2.13.8", env: "production", by: "r.okafor", when: "2026-11-14 08:31", duration: "41s", result: "completed" },
  { service: "storefront-web", path: "v5.2.1-rc2 → v5.2.0", env: "staging", by: "j.moreau", when: "2026-11-11 16:12", duration: "1m 12s", result: "completed" },
  { service: "search-indexer", path: "v0.8.3 → v0.8.2", env: "production", by: "t.nakamura", when: "2026-11-03 21:48", duration: "—", result: "aborted" },
];

export const RESULT_COLOR = {
  completed: "rgb(15, 95, 79)",
  aborted: "rgb(150, 104, 15)",
};