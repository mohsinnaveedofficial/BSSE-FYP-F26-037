// Incident rows taken from the reference Incidents page.

export const STATUS_COLOR = {
  "awaiting approval": "#96680f",
  investigating: "#c1441d",
  mitigated: "#0f5f4f",
  resolved: "#8a918b",
};

export const TABS = [
  { label: "All", status: null },
  { label: "Open", status: "investigating" },
  { label: "Awaiting approval", status: "awaiting approval" },
  { label: "Mitigated", status: "mitigated" },
  { label: "Resolved", status: "resolved" },
];

export const INCIDENTS = [
  {
    id: "INC-2481",
    sev: 2,
    title: "Checkout capture latency above SLO after idempotency change",
    service: "checkout-api",
    detail: "Latency SLO burn · p95 > 2s for 5m",
    status: "awaiting approval",
    commits: 3,
    age: "48m",
  },
  {
    id: "INC-2477",
    sev: 2,
    title: "Settlement queue backlog after consumer split",
    service: "payments-worker",
    detail: "Queue depth > 5,000 for 10m",
    status: "investigating",
    commits: 2,
    age: "3h 18m",
  },
  {
    id: "INC-2470",
    sev: 3,
    title: "Search reindex stalled on partition rebalance",
    service: "search-indexer",
    detail: "Consumer lag > 120s",
    status: "mitigated",
    commits: 1,
    age: "52m",
  },
  {
    id: "INC-2465",
    sev: 3,
    title: "Preview build failure on image budget guard",
    service: "storefront-web",
    detail: "Pipeline run failure",
    status: "resolved",
    commits: 1,
    age: "16m",
  },
];

export const MEDIAN_ACK = "2m 41s";
export const MEDIAN_RESTORE = "18m";
export const WINDOW_LABEL = "4 in 30 days";