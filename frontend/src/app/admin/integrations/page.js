"use client";

import { useMemo, useState } from "react";

const initialConnectors = [
  {
    id: "github",
    name: "GitHub App",
    category: "Source Control",
    icon: "ri-github-fill",
    description: "Repository discovery, generated workflows and pull requests.",
    scope: "READ + PULL_REQUEST",
    enabled: true,
  },
  {
    id: "okta",
    name: "Okta SAML",
    category: "Identity",
    icon: "ri-shield-keyhole-line",
    description: "Single sign-on for every workspace, enforced platform-wide.",
    scope: "SAML · SCIM",
    enabled: true,
  },
  {
    id: "slack",
    name: "Slack",
    category: "Notifications",
    icon: "ri-slack-fill",
    description:
      "Approval threads and incident channels shared by all workspaces.",
    scope: "CHAT:WRITE",
    enabled: true,
  },
  {
    id: "pagerduty",
    name: "PagerDuty",
    category: "On-Call",
    icon: "ri-alarm-warning-line",
    description: "SEV-1 escalation and rotation sync for platform incidents.",
    scope: "EVENTS:WRITE",
    enabled: true,
  },
  {
    id: "datadog",
    name: "Datadog",
    category: "Observability",
    icon: "ri-pulse-line",
    description: "Optional APM trace import for workspaces that ask for it.",
    scope: "METRICS:READ",
    enabled: false,
  },
  {
    id: "prometheus",
    name: "Prometheus",
    category: "Observability",
    icon: "ri-dashboard-3-line",
    description: "Federated query layer used by workspace monitoring.",
    scope: "QUERY ONLY",
    enabled: true,
  },
  {
    id: "loki",
    name: "Loki",
    category: "Logs",
    icon: "ri-file-list-3-line",
    description: "Retention tier mismatched in us-west-2, awaiting review.",
    scope: "READ",
    enabled: true,
    attention: true,
  },
  {
    id: "email",
    name: "Email relay",
    category: "Notifications",
    icon: "ri-mail-send-line",
    description: "Invitations, digests and approval notices.",
    scope: "SEND",
    enabled: true,
  },
];

const categories = [
  "All",
  "Source Control",
  "Identity",
  "Notifications",
  "Observability",
  "Logs",
  "On-Call",
];
const workspaces = [
  ["Northwind Labs", "Inherits all"],
  ["Atlas Commerce", "Inherits all"],
  ["Helio Systems", "Inherits all"],
  ["Meridian Retail", "Inherits all"],
  ["Kestrel Health", "Suspended"],
];

function Mono({ children, className = "" }) {
  return (
    <span
      className={`font-mono text-[9px] uppercase tracking-[.14em] ${className}`}
    >
      {children}
    </span>
  );
}

function Panel({ title, trailing, className = "", children }) {
  return (
    <section
      className={`overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6] ${className}`}
    >
      <div className="flex h-[38px] items-center justify-between gap-3 border-b border-[#e3dfd5] px-4">
        <Mono className="text-[#858d86]">{title}</Mono>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function ConnectorSwitch({ connector, onToggle }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={connector.enabled}
      aria-label={`${connector.name} platform-wide`}
      onClick={onToggle}
      className={`relative flex h-[18px] w-[32px] flex-none cursor-pointer items-center rounded-full border px-0.5 transition-colors duration-200 ${connector.enabled ? "justify-end border-[#176b59] bg-[#176b59]" : "justify-start border-[#d8d8d0] bg-[#e1e2dc]"}`}
    >
      <span className="h-[12px] w-[12px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.18)] transition-transform duration-200" />
    </button>
  );
}

export default function IntegrationsPage() {
  const [connectors, setConnectors] = useState(initialConnectors);
  const [category, setCategory] = useState("All");
  const [notice, setNotice] = useState("");
  const visible = useMemo(
    () =>
      category === "All"
        ? connectors
        : connectors.filter((item) => item.category === category),
    [category, connectors],
  );
  const enabledCount = connectors.filter(
    (item) => item.enabled && !item.attention,
  ).length;

  function toggleConnector(id) {
    const target = connectors.find((item) => item.id === id);
    const enabled = !target.enabled;
    setConnectors((current) =>
      current.map((item) => (item.id === id ? { ...item, enabled } : item)),
    );
    setNotice(
      `${target.name} ${enabled ? "enabled" : "disabled"} platform-wide.`,
    );
    window.setTimeout(() => setNotice(""), 3000);
  }

  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration · Integrations
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                {enabledCount} of 8 enabled
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              Connectors the whole platform shares.
            </h1>
            <p className="mt-2 max-w-[74ch] text-[13px] leading-[1.65] text-[#5d6660]">
              These credentials live in backend secrets and serve every
              workspace. Workspace admins can narrow scope, never widen it.
            </p>
          </div>
          <div className="flex flex-none items-start lg:pt-1">
            <span className="inline-flex h-[27px] items-center gap-1.5 rounded-[3px] border border-[#dcd9d1] bg-[#f7f5ef] px-2.5 font-mono text-[8px] uppercase tracking-[.1em] text-[#747b73]">
              <i className="ri-key-2-line text-[11px]" />
              Secrets never reach the browser
            </span>
          </div>
        </div>
      </section>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <nav
          aria-label="Integration category"
          className="flex flex-wrap items-center gap-1 border-b border-[#dedbd3] pb-3"
        >
          <div
            role="group"
            aria-label="Filter integrations"
            className="flex flex-wrap items-center gap-1 rounded-[5px] border border-[#e2dfd7] bg-[#f7f5ef] p-[3px]"
          >
            {categories.map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => setCategory(item)}
                aria-pressed={category === item}
                className={`h-[25px] rounded-[3px] px-2.5 font-mono text-[8px] capitalize tracking-[.08em] transition-colors duration-150 ${category === item ? "bg-[#111713] text-[#f8f7f2] shadow-sm" : "text-[#858c84] hover:bg-white hover:text-[#343d36]"}`}
              >
                {item}
              </button>
            ))}
          </div>
        </nav>

        <div className="mt-3 grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Panel
            title="Global connectors"
            trailing={
              <Mono className="text-[8px] text-[#a1a59e]">
                {visible.length} shown
              </Mono>
            }
          >
            <ul aria-live="polite" className="divide-y divide-[#e7e4dc]">
              {visible.map((connector) => (
                <li
                  key={connector.id}
                  className="flex min-h-[78px] items-center justify-between gap-4 px-4 py-3 transition-colors duration-150 hover:bg-white/60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-[32px] w-[32px] flex-none items-center justify-center rounded-[5px] border ${connector.enabled ? "border-[#e2e7df] bg-[#f3f6f0] text-[#176454]" : "border-[#e6e3dc] bg-[#f6f4ef] text-[#9da29b]"}`}
                    >
                      <i className={`${connector.icon} text-[16px]`} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[11px] font-medium text-[#28312a]">
                          {connector.name}
                        </span>
                        <Mono className="text-[7px] tracking-[.11em] text-[#9ba199]">
                          {connector.category}
                        </Mono>
                        {connector.attention && (
                          <Mono className="text-[7px] tracking-[.09em] text-[#9a7432]">
                            Needs review
                          </Mono>
                        )}
                      </div>
                      <p className="mt-1 text-[9px] leading-[1.45] text-[#778078]">
                        {connector.description}
                      </p>
                      <Mono className="mt-1 block text-[7px] tracking-[.1em] text-[#a1a69e]">
                        Scope · {connector.scope}
                      </Mono>
                    </div>
                  </div>
                  <div className="flex flex-none items-center gap-2.5">
                    <Mono
                      className={`hidden text-[7px] tracking-[.1em] sm:inline-flex sm:items-center sm:gap-1.5 ${connector.attention ? "text-[#9a7432]" : connector.enabled ? "text-[#176454]" : "text-[#a0a49c]"}`}
                    >
                      <i
                        className={`h-1.5 w-1.5 rounded-full ${connector.attention ? "bg-[#b28b37]" : connector.enabled ? "bg-[#43836e]" : "bg-[#c5c7c0]"}`}
                      />
                      {connector.attention
                        ? "Attention"
                        : connector.enabled
                          ? "Enabled"
                          : "Disabled"}
                    </Mono>
                    <ConnectorSwitch
                      connector={connector}
                      onToggle={() => toggleConnector(connector.id)}
                    />
                  </div>
                </li>
              ))}
              {visible.length === 0 && (
                <li className="px-4 py-10 text-center text-[10px] text-[#8d948c]">
                  No connectors in this category.
                </li>
              )}
            </ul>
            <div className="flex min-h-[35px] items-center justify-between border-t border-[#e7e4dc] px-4">
              <Mono className="text-[7px] tracking-[.09em] text-[#a1a69e]">
                Enabling affects
              </Mono>
              <Mono className="text-[7px] tracking-[.09em] text-[#798179]">
                5 workspaces audited
              </Mono>
            </div>
          </Panel>

          <aside className="flex min-w-0 flex-col gap-5">
            <Panel title="Scope policy">
              <ul className="px-4 py-2">
                {[
                  "Global connectors are read-only unless a workspace explicitly grants write scope.",
                  "Disabling a connector stops ingestion within 60 seconds for every workspace.",
                  "Workspace admins see global connectors as inherited and cannot revoke them.",
                ].map((item) => (
                  <li
                    key={item}
                    className="flex min-h-[55px] items-start gap-2.5 border-b border-[#e9e6df] py-3 last:border-0"
                  >
                    <i className="ri-shield-check-line mt-0.5 flex-none text-[11px] text-[#79a18f]" />
                    <p className="text-[9px] leading-[1.55] text-[#687169]">
                      {item}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>

            <Panel title="Workspace overrides">
              <ul className="px-4 py-1">
                {workspaces.map(([name, status]) => (
                  <li
                    key={name}
                    className="flex min-h-[30px] items-center justify-between gap-2 border-b border-[#ebe8e1] last:border-0"
                  >
                    <span className="truncate text-[9px] text-[#606960]">
                      {name}
                    </span>
                    <Mono
                      className={`shrink-0 text-[7px] tracking-[.08em] ${status === "Suspended" ? "text-[#9d9580]" : "text-[#a0a59e]"}`}
                    >
                      {status}
                    </Mono>
                  </li>
                ))}
              </ul>
            </Panel>
          </aside>
        </div>
      </div>
      {notice && (
        <div
          role="status"
          className="panel-in fixed bottom-5 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-[5px] border border-[#d8d6cd] bg-[#fbfaf6] px-4 py-3 font-mono text-[9px] text-[#4d5a51] shadow-xl"
        >
          <i className="ri-checkbox-circle-line text-[#176454]" />
          {notice}
        </div>
      )}
    </main>
  );
}
