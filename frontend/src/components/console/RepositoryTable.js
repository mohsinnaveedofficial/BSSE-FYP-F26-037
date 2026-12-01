"use client";

import { useState } from "react";
import Link from "next/link";

export const initialRepositories = [
  { name: "checkout-api", status: "ready", desc: "Authorisation, capture and refund flows for the storefront checkout.", stack: ["Go", "PostgreSQL"], more: "+2", meta: "4 svc · go 1.22 · distroless", steps: [true, true, true], done: "4/5", coverage: "84%", health: 91, healthColor: "#0f5f4f", last: "12 minutes ago" },
  { name: "storefront-web", status: "ready", desc: "Customer-facing catalogue, cart and account surfaces.", stack: ["TypeScript", "Next.js"], more: "+2", meta: "2 svc · node 20 · standalone", steps: [true, true, true], done: "5/5", coverage: "76%", health: 97, healthColor: "#0f5f4f", last: "2 hours ago" },
  { name: "payments-worker", status: "attention", attention: true, desc: "Asynchronous settlement, reconciliation and webhook fan-out.", stack: ["Python", "Celery"], more: "+2", meta: "3 svc · python 3.12 · slim", steps: [true, true, true], done: "3/5", coverage: "68%", health: 64, healthColor: "#c1441d", last: "38 minutes ago" },
  { name: "search-indexer", status: "ready", desc: "Catalogue projection into the search cluster.", stack: ["Rust", "OpenSearch"], more: "+1", meta: "1 svc · rust 1.79 · scratch", steps: [true, true, true], done: "5/5", coverage: "72%", health: 88, healthColor: "#96680f", last: "6 hours ago" },
  { name: "notify-gateway", status: "analysing", desc: "Transactional email, push and SMS delivery gateway.", stack: ["Go", "Temporal"], more: "+1", meta: "2 svc · go 1.22 · distroless", steps: [false, true, false], done: "1/5", coverage: "—", health: 79, healthColor: "#96680f", last: "never" },
  { name: "internal-admin", status: "ready", desc: "Support and operations console for internal staff.", stack: ["TypeScript", "Remix"], more: "+1", meta: "1 svc · node 20 · alpine", steps: [true, true, true], done: "5/5", coverage: "61%", health: 93, healthColor: "#0f5f4f", last: "2 days ago" },
];

export const availableRepositories = [
  {
    name: "warehouse-sync",
    status: "analysing",
    desc: "Warehouse inventory and catalog synchronisation jobs.",
    stack: ["Python", "Celery"],
    more: "+1",
    meta: "2 svc · python 3.12 · slim",
    steps: [false, false, false],
    done: "0/5",
    coverage: "—",
    health: 79,
    healthColor: "#96680f",
    last: "never",
  },
  {
    name: "fraud-rules",
    status: "analysing",
    desc: "Risk scoring and transaction decision rules.",
    stack: ["Go"],
    more: "+1",
    meta: "1 svc · go 1.22 · distroless",
    steps: [false, false, false],
    done: "0/5",
    coverage: "—",
    health: 79,
    healthColor: "#96680f",
    last: "never",
  },
  {
    name: "docs-site",
    status: "analysing",
    desc: "Product documentation and developer guides.",
    stack: ["TypeScript"],
    more: "+1",
    meta: "1 svc · node 20 · standalone",
    steps: [false, false, false],
    done: "0/5",
    coverage: "—",
    health: 79,
    healthColor: "#96680f",
    last: "never",
  },
];

const tabs = [
  ["All", "all"],
  ["Ready", "ready"],
  ["Needs attention", "attention"],
  ["Analysing", "analysing"],
];

const stepMeta = [
  ["D", "Dockerfile generated"],
  ["C", "Pipeline configured"],
  ["T", "Telemetry wired"],
];

const onStyle = { borderColor: "rgba(15, 95, 79, 0.35)", backgroundColor: "#dfeae4", color: "#0f5f4f" };
const offStyle = { borderColor: "#e2ded4", backgroundColor: "transparent", color: "#b3b8b2" };

export default function RepositoryTable({ repositories = initialRepositories }) {
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");

  const needle = q.trim().toLowerCase();
  const rows = repositories.filter(
    (r) =>
      (tab === "all" || r.status === tab) &&
      (!needle || r.name.includes(needle) || r.stack.some((s) => s.toLowerCase().includes(needle)) || r.meta.toLowerCase().includes(needle))
  );

  return (
    <div className="px-4 py-5 lg:px-8 lg:py-6">
      <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="tb-seg w-fit" role="tablist" aria-label="Filter repositories">
          {tabs.map(([label, key]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              data-on={tab === key}
              onClick={() => setTab(key)}
              className="cursor-pointer whitespace-nowrap"
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-[264px]">
          <i className="ri-search-line pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[#a0a6a0]" />
          <input
            placeholder="Filter by name or stack"
            aria-label="Filter repositories"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="field-input h-8 w-full rounded-[4px] pl-8 pr-2.5 text-[12px]"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="data-table min-w-[860px]">
          <thead>
            <tr>
              <th>Repository</th>
              <th>Detected stack</th>
              <th>Onboarding</th>
              <th className="text-right">Coverage</th>
              <th>Health</th>
              <th className="text-right">Last deploy</th>
              <th aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>
                  <Link href={`/repositories/${r.name}`} className="block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-[#0f5f4f]">
                    <span className="flex items-center gap-2">
                      <i className="ri-git-repository-line text-[13px] text-[#a0a6a0]" />
                      <span className="mono text-[12.5px] text-[#0c1210] hover:underline">{r.name}</span>
                      {r.attention && (
                        <span className="mono rounded-[2px] bg-[#f6e3da] px-1 py-px text-[8.5px] uppercase tracking-[0.1em] text-[#b23d19]">attention</span>
                      )}
                      {r.status === "analysing" && (
                        <span className="mono rounded-[2px] bg-[#f5eedb] px-1 py-px text-[8.5px] uppercase tracking-[0.1em] text-[#96680f]">analysing</span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate pl-[21px] text-[11px] text-[#8a918b]">{r.desc}</span>
                  </Link>
                </td>
                <td>
                  <div className="flex flex-wrap items-center gap-1">
                    {r.stack.map((s) => (
                      <span key={s} className="mono rounded-[2px] border border-[var(--line)] px-1 py-px text-[9.5px] text-[#5d6660]">{s}</span>
                    ))}
                    <span className="mono text-[9.5px] text-[#a8ada7]">{r.more}</span>
                  </div>
                  <p className="mono mt-1 text-[9px] uppercase tracking-[0.08em] text-[#b3b8b2]">{r.meta}</p>
                </td>
                <td>
                  <div className="flex items-center gap-1.5">
                    {stepMeta.map(([letter, title], i) => (
                      <span
                        key={letter}
                        title={title}
                        className="mono flex h-[18px] w-[18px] items-center justify-center rounded-[3px] border text-[9px]"
                        style={r.steps[i] ? onStyle : offStyle}
                      >
                        {letter}
                      </span>
                    ))}
                    <span className="mono ml-1 text-[9.5px] text-[#8a918b]">{r.done}</span>
                  </div>
                </td>
                <td className="mono text-right text-[11.5px] text-[#5d6660]">{r.coverage}</td>
                <td>
                  <span className="inline-flex items-center gap-2">
                    <span className="bar-track" style={{ width: 44 }}>
                      <span className="bar-fill" style={{ width: `${r.health}%`, backgroundColor: r.healthColor }} />
                    </span>
                    <span className="mono text-[11px] text-[#5d6660]">{r.health}</span>
                  </span>
                </td>
                <td className="mono text-right text-[11px] text-[#8a918b]">{r.last}</td>
                <td className="text-right">
                  <Link href={`/repositories/${r.name}`} aria-label={`Open ${r.name}`} className="inline-flex rounded-sm p-1 text-[#c4c8c2] hover:text-[#0f5f4f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0f5f4f]">
                    <i className="ri-arrow-right-up-line text-[12px]" />
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="mono py-8 text-center text-[11px] text-[#8a918b]">No repositories match this filter.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-6 flex flex-col gap-3 border-t border-[var(--line)] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#a8ada7]">onboarding · D dockerfile · C pipeline · T telemetry</p>
        <Link href="/integrations" className="mono cursor-pointer text-[10px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">
          manage github scopes →
        </Link>
      </div>
    </div>
  );
}