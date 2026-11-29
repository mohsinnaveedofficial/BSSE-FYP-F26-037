// Notification feed taken from the reference Notifications page.

export const TYPE_STYLE = {
  Approvals: { icon: "ri-checkbox-circle-line", color: "150, 104, 15" },
  Incidents: { icon: "ri-alert-line", color: "193, 68, 29" },
  Releases: { icon: "ri-rocket-2-line", color: "15, 95, 79" },
  System: { icon: "ri-information-line", color: "109, 117, 111" },
};

export const TYPE_FILTERS = ["All types", "Incidents", "Approvals", "Releases", "System"];

export const GROUPS = ["Today", "Yesterday", "Earlier this week"];

export const NOTIFICATIONS = [
  // ───────── Today
  {
    id: "n1", group: "Today", type: "Approvals", unread: true, href: "/remediation",
    title: "Fix PR #418 is waiting for your decision",
    body: "Sandbox validation passed · 312 tests · checkout-api",
    scope: "checkout-api", meta: "INC-2481 · SEV-2", time: "12m ago",
  },
  {
    id: "n2", group: "Today", type: "Incidents", unread: true, href: "/incidents/INC-2481",
    title: "Capture latency crossed the SLO burn threshold",
    body: "p95 2.41s for 5 minutes after dpl-8841 reached 25% canary",
    scope: "checkout-api", meta: "investigating", time: "26m ago",
  },
  {
    id: "n3", group: "Today", type: "Releases", unread: true, href: "/deployments",
    title: "dpl-8841 is holding at 25% canary",
    body: "checkout-api v2.14.3 · automatically paused after detection",
    scope: "checkout-api", meta: "in progress", time: "28m ago",
  },
  {
    id: "n4", group: "Today", type: "Incidents", unread: false, href: "/incidents/INC-2477",
    title: "Settlement backlog still open in payments-worker",
    body: "Queue depth 6,204 · settlement lag 42 minutes",
    scope: "payments-worker", meta: "investigating", time: "1h ago",
  },
  {
    id: "n5", group: "Today", type: "Releases", unread: false, href: "/deployments",
    title: "Release v1.9.0 completed",
    body: "payments-worker · 4m 12s · rolling · no migration",
    scope: "payments-worker", meta: "succeeded", time: "38m ago",
  },
  {
    id: "n6", group: "Today", type: "System", unread: true, href: "/integrations",
    title: "GitHub connection needs attention",
    body: "Token for prod-us-1 expires in 4 days. Reconnect to keep deploys running.",
    scope: "workspace", meta: "integration", time: "2h ago",
  },
  {
    id: "n7", group: "Today", type: "System", unread: false, href: "/webhooks",
    title: "Webhook delivery failed and will be retried",
    body: "incident.detected → hooks.northwind.dev · attempt 2 of 5",
    scope: "checkout-api", meta: "delivery", time: "3h ago",
  },
  // ───────── Yesterday
  {
    id: "n8", group: "Yesterday", type: "Incidents", unread: false, href: "/incidents",
    title: "INC-2470 was mitigated",
    body: "search-indexer consumer lag returned to zero after restart",
    scope: "search-indexer", meta: "mitigated", time: "yesterday 18:56",
  },
  {
    id: "n9", group: "Yesterday", type: "Approvals", unread: false, href: "/rollbacks",
    title: "Rollback request rb-309 was blocked",
    body: "payments-worker release contains a database migration",
    scope: "payments-worker", meta: "blocked", time: "yesterday 16:22",
  },
  {
    id: "n10", group: "Yesterday", type: "System", unread: false, href: "/deployments",
    title: "Weekly delivery digest is ready",
    body: "42 deploys · 96.2% success · 3 incidents · 1 rollback",
    scope: "workspace", meta: "digest", time: "yesterday 09:00",
  },
  // ───────── Earlier this week
  {
    id: "n11", group: "Earlier this week", type: "Releases", unread: false, href: "/deployments",
    title: "Preview build failed for pull request #412",
    body: "storefront-web · image budget guard rejected a 1.34MB bundle",
    scope: "storefront-web", meta: "failed", time: "2 days ago",
  },
  {
    id: "n12", group: "Earlier this week", type: "Approvals", unread: false, href: "/remediation",
    title: "Changes requested on PR #416",
    body: "Routing key split needs a queue drain before rollout",
    scope: "payments-worker", meta: "changes requested", time: "2 days ago",
  },
  {
    id: "n13", group: "Earlier this week", type: "Incidents", unread: false, href: "/incidents",
    title: "A new error group appeared in storefront-web",
    body: "TypeError: Cannot read properties of undefined (reading 'variantId')",
    scope: "storefront-web", meta: "notified", time: "3 days ago",
  },
  {
    id: "n14", group: "Earlier this week", type: "System", unread: false, href: "/repositories",
    title: "OpsIntel generated pipeline files for notify-gateway",
    body: "Dockerfile, workflow and monitoring config are ready to review",
    scope: "notify-gateway", meta: "setup", time: "3 days ago",
  },
];

export const STORAGE_KEY = "opsintel.notifications.unread";