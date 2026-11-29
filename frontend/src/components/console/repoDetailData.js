// Demo data for /repositories/[slug]. Add a new entry here to add a repository page.
// step state: "done" | "running"

const OWNER = "northwind-labs";

export const repoDetails = {
  "checkout-api": {
    slug: "checkout-api",
    owner: OWNER,
    branch: "main",
    description: "Authorisation, capture and refund flows for the storefront checkout.",
    finding:
      "4 deployable services detected from the module graph. Runtime go 1.22 · distroless. OpsIntel proposes a multi-stage build, a vet → test → build → publish pipeline, and OTLP telemetry wiring. Nothing has been written to the repository.",
    analysis: [
      { label: "Entrypoints", value: "HTTP + gRPC + worker" },
      { label: "Package manager", value: "go modules" },
      { label: "Base image", value: "distroless/static" },
      { label: "Telemetry", value: "OTLP exporter present" },
    ],
    checklist: [
      { title: "Repository analysed", note: "4 services · gRPC + HTTP entrypoints", state: "done" },
      { title: "Dockerfile generated", note: "multi-stage, non-root, pinned base", state: "done" },
      { title: "Pipeline configured", note: "vet → test → build → publish", state: "done" },
      { title: "Telemetry wired", note: "OTLP to collector · 14 metrics", state: "done" },
      { title: "Deployment policy", note: "awaiting staging soak window", state: "running" },
    ],
    facts: [
      { label: "Owner", value: OWNER },
      { label: "Default branch", value: "main" },
      { label: "Runtime", value: "go 1.22 · distroless" },
      { label: "Services", value: "4" },
      { label: "Build time", value: "3m 12s" },
      { label: "Commits (7d)", value: "23" },
    ],
    health: 91,
    languages: [
      { name: "Go", pct: 71 },
      { name: "SQL", pct: 14 },
      { name: "HCL", pct: 9 },
      { name: "Shell", pct: 6 },
    ],
    commits: [
      { sha: "8f31c2a", when: "41m", msg: "perf: batch idempotency lookups in capture path", author: "r.okafor" },
      { sha: "1d90be7", when: "3h", msg: "feat: retry policy for acquirer timeouts", author: "m.lindqvist" },
      { sha: "c4a77f0", when: "yesterday", msg: "chore: bump pgx to v5.6.2", author: "s.venkat" },
    ],
  },

  // Placeholder demo data (no HTML was provided for this repo) — replace with real values.
  "opsintel-api": {
    slug: "opsintel-api",
    owner: OWNER,
    branch: "main",
    description: "Core API behind the OpsIntel console: workspaces, incidents, approvals and audit.",
    finding:
      "3 deployable services detected from the workspace graph. Runtime node 20 · distroless. OpsIntel proposes a multi-stage build, a lint → test → build → publish pipeline, and OTLP telemetry wiring. Nothing has been written to the repository.",
    analysis: [
      { label: "Entrypoints", value: "HTTP + worker" },
      { label: "Package manager", value: "pnpm" },
      { label: "Base image", value: "distroless/nodejs20" },
      { label: "Telemetry", value: "OTLP exporter present" },
    ],
    checklist: [
      { title: "Repository analysed", note: "3 services · HTTP entrypoints", state: "done" },
      { title: "Dockerfile generated", note: "multi-stage, non-root, pinned base", state: "done" },
      { title: "Pipeline configured", note: "lint → test → build → publish", state: "done" },
      { title: "Telemetry wired", note: "OTLP to collector · 11 metrics", state: "done" },
      { title: "Deployment policy", note: "awaiting staging soak window", state: "running" },
    ],
    facts: [
      { label: "Owner", value: OWNER },
      { label: "Default branch", value: "main" },
      { label: "Runtime", value: "node 20 · distroless" },
      { label: "Services", value: "3" },
      { label: "Build time", value: "2m 41s" },
      { label: "Commits (7d)", value: "31" },
    ],
    health: 88,
    languages: [
      { name: "TypeScript", pct: 78 },
      { name: "SQL", pct: 11 },
      { name: "HCL", pct: 7 },
      { name: "Shell", pct: 4 },
    ],
    commits: [
      { sha: "b72e90d", when: "22m", msg: "feat: audit trail for approval decisions", author: "d.osei" },
      { sha: "5ac13f8", when: "5h", msg: "fix: paginate incident timeline queries", author: "j.moreau" },
      { sha: "e08d4b1", when: "yesterday", msg: "chore: bump fastify to 4.28.1", author: "t.nakamura" },
    ],
  },
};

export const repoTabs = ["Overview", "Automation", "Deployments", "Telemetry"];

const otherDemoRepositories = {
  "storefront-web": {
    description: "Customer-facing catalogue, cart and account surfaces.",
    runtime: "node 20 · standalone",
    language: "TypeScript",
    health: 97,
  },
  "payments-worker": {
    description: "Asynchronous settlement, reconciliation and webhook fan-out.",
    runtime: "python 3.12 · slim",
    language: "Python",
    health: 64,
  },
  "search-indexer": {
    description: "Catalogue projection into the search cluster.",
    runtime: "rust 1.79 · scratch",
    language: "Rust",
    health: 88,
  },
  "notify-gateway": {
    description: "Transactional email, push and SMS delivery gateway.",
    runtime: "go 1.22 · distroless",
    language: "Go",
    health: 79,
  },
  "internal-admin": {
    description: "Support and operations console for internal staff.",
    runtime: "node 20 · alpine",
    language: "TypeScript",
    health: 93,
  },
  "warehouse-sync": {
    description: "Warehouse inventory and catalog synchronisation jobs.",
    runtime: "python 3.12 · slim",
    language: "Python",
    health: 79,
  },
  "fraud-rules": {
    description: "Risk scoring and transaction decision rules.",
    runtime: "go 1.22 · distroless",
    language: "Go",
    health: 79,
  },
  "docs-site": {
    description: "Product documentation and developer guides.",
    runtime: "node 20 · standalone",
    language: "TypeScript",
    health: 79,
  },
};

export const repositorySlugs = [
  ...Object.keys(repoDetails),
  ...Object.keys(otherDemoRepositories),
];

export function getRepositoryDetail(slug) {
  if (repoDetails[slug]) return repoDetails[slug];
  const demo = otherDemoRepositories[slug];
  if (!demo) return null;

  return {
    slug,
    owner: OWNER,
    branch: "main",
    description: demo.description,
    finding: `The repository is connected as demo data. Detected runtime: ${demo.runtime}. Analysis proposals remain review-only; no repository files have been changed.`,
    analysis: [
      { label: "Primary language", value: demo.language },
      { label: "Default branch", value: "main" },
      { label: "Runtime", value: demo.runtime },
      { label: "Connection mode", value: "Read-only demo" },
    ],
    checklist: [
      { title: "Repository connected", note: "Read-only demo connection", state: "done" },
      { title: "Repository analysed", note: "Analysis details are not available in demo data", state: "running" },
      { title: "Dockerfile generated", note: "Proposal not available", state: "running" },
      { title: "Pipeline configured", note: "Proposal not available", state: "running" },
      { title: "Telemetry wired", note: "Proposal not available", state: "running" },
    ],
    facts: [
      { label: "Owner", value: OWNER },
      { label: "Default branch", value: "main" },
      { label: "Runtime", value: demo.runtime },
      { label: "Connection", value: "Read-only demo" },
    ],
    health: demo.health,
    languages: [{ name: demo.language, pct: 100 }],
    commits: [],
  };
}