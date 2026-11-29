
export const INBOX_FILTERS = [
  { key: "all", label: "All" },
  { key: "pr", label: "Pull requests" },
  { key: "rollback", label: "Rollbacks" },
  { key: "deployment", label: "Deployments" },
  { key: "access", label: "Access" },
];

export const TYPE_META = {
  pr: { label: "Pull request", icon: "ri-git-pull-request-line" },
  rollback: { label: "Rollback", icon: "ri-arrow-go-back-line" },
  deployment: { label: "Deployment", icon: "ri-rocket-2-line" },
  access: { label: "Access", icon: "ri-shield-user-line" },
};

export const inboxItems = [
  {
    id: "pr-418",
    type: "pr",
    age: "12m",
    title: "Pull request #418 · restore indexed idempotency lookup",
    sub: "checkout-api · INC-2481 · opsintel[bot]",
    requestedBy: "opsintel",
    facts: [
      { label: "requires", value: "Workspace admin" },
      { label: "environment", value: "production" },
      { label: "auto-merge", value: "disabled by policy" },
    ],
    evidence: [
      "Sandbox: 312 tests passed",
      "p95 capture 318ms, down from 2.41s",
      "Migration is concurrent and reversible",
    ],
    href: "/remediation",
  },
  {
    id: "rb-311",
    type: "rollback",
    age: "21m",
    title: "Rollback checkout-api from v2.14.3 to v2.13.9",
    sub: "production · INC-2481 mitigation",
    requestedBy: "r.okafor",
    facts: [
      { label: "requires", value: "Workspace admin" },
      { label: "environment", value: "production" },
      { label: "auto-merge", value: "disabled by policy" },
    ],
    evidence: [
      "Target digest verified",
      "No migration between versions",
      "SLO held for 11 days on target",
    ],
    href: "/rollbacks",
  },
  {
    id: "dpl-8841",
    type: "deployment",
    age: "26m",
    title: "Approve production promotion · checkout-api v2.14.3",
    sub: "canary at 25% · awaiting gate",
    requestedBy: "m.lindqvist",
    facts: [
      { label: "requires", value: "Workspace admin" },
      { label: "environment", value: "production" },
      { label: "auto-merge", value: "disabled by policy" },
    ],
    evidence: [
      "Staging soak completed 42m",
      "Change failure rate 3.4%",
      "Rollback target resolved",
    ],
    href: "/deployments",
  },
  {
    id: "acc-22",
    type: "access",
    age: "1h",
    title: "Access request · Omar Haddad needs member access",
    sub: "northwind-labs · invited by m.lindqvist",
    requestedBy: "m.lindqvist",
    facts: [
      { label: "requires", value: "Workspace admin" },
      { label: "environment", value: "production" },
      { label: "auto-merge", value: "disabled by policy" },
    ],
    evidence: [
      "Invite expires in 6 days",
      "No repository write scope requested",
    ],
    href: "/settings/members",
  },
  {
    id: "pr-416",
    type: "pr",
    age: "3h",
    title: "Pull request #416 · separate settlement routing keys",
    sub: "payments-worker · INC-2477",
    requestedBy: "opsintel",
    facts: [
      { label: "requires", value: "Workspace admin" },
      { label: "environment", value: "production" },
      { label: "auto-merge", value: "disabled by policy" },
    ],
    evidence: [
      "Changes requested by d.osei",
      "Binding overlap resolved in sandbox",
    ],
    href: "/remediation",
  },
];