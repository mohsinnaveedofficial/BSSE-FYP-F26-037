"use client";

import { useState } from "react";
import Link from "next/link";

const stats = [
  { label: "deploy success", color: "#0f5f4f" },
  { label: "change failure", color: "#c1441d" },
  { label: "open incidents", color: "#96680f" },
  { label: "median restore", color: "#4c544f", noteColor: "#0f5f4f" },
];

const rangeStats = {
  "24h": [
    { value: "96.4%", note: "+0.6 pts", cy: 15.84, points: "0.0,15.3 3.8,18.2 7.5,18.5 11.3,16.5 15.1,13.6 18.8,11.5 22.6,10.7 26.4,10.4 30.1,9.4 33.9,7.1 37.6,4.0 41.4,1.6 45.2,1.5 48.9,4.1 52.7,8.6 56.5,12.9 60.2,15.4 64.0,15.8" },
    { value: "4.1%", note: "above 3% target", cy: 12.88, points: "0.0,6.4 3.8,10.7 7.5,15.3 11.3,18.2 15.1,18.5 18.8,16.5 22.6,13.6 26.4,11.5 30.1,10.7 33.9,10.4 37.6,9.4 41.4,7.1 45.2,4.0 48.9,1.6 52.7,1.5 56.5,4.2 60.2,8.6 64.0,12.9" },
    { value: "2", note: "1 awaiting approval", cy: 15.9, points: "0.0,18.5 3.8,15.3 7.5,12.9 11.3,11.9 15.1,11.5 18.8,10.4 22.6,7.8 26.4,4.3 30.1,1.6 33.9,1.5 37.6,4.5 41.4,9.5 45.2,14.4 48.9,17.3 52.7,17.7 56.5,16.7 60.2,15.8 64.0,15.9" },
    { value: "18m", note: "−4m vs prior", cy: 15.46, points: "0.0,10.7 3.8,15.3 7.5,18.2 11.3,18.5 15.1,16.5 18.8,13.6 22.6,11.5 26.4,10.6 30.1,10.4 33.9,9.4 37.6,7.1 41.4,4.0 45.2,1.6 48.9,1.5 52.7,4.1 56.5,8.6 60.2,12.9 64.0,15.5" },
  ],
  "7d": [
    { value: "96.2%", note: "+0.6 pts", cy: 15.84310761789601, points: "0.0,16.3 2.2,12.2 4.4,8.4 6.6,6.3 8.8,6.0 11.0,6.3 13.2,6.2 15.4,5.1 17.7,3.9 19.9,4.0 22.1,6.4 24.3,10.7 26.5,15.3 28.7,18.2 30.9,18.5 33.1,16.5 35.3,13.6 37.5,11.5 39.7,10.7 41.9,10.4 44.1,9.4 46.3,7.1 48.6,4.0 50.8,1.6 53.0,1.5 55.2,4.1 57.4,8.6 59.6,12.9 61.8,15.4 64.0,15.8" },
    { value: "3.6%", note: "above 3% target", cy: 12.526842948717949, points: "0.0,18.5 2.2,18.5 4.4,15.9 6.6,11.8 8.8,8.1 11.0,6.1 13.2,5.8 15.4,6.2 17.7,6.0 19.9,5.0 22.1,3.8 24.3,3.9 26.5,6.3 28.7,10.4 30.9,14.8 33.1,17.7 35.3,18.0 37.5,16.0 39.7,13.3 41.9,11.2 44.1,10.4 46.3,10.1 48.6,9.2 50.8,6.9 53.0,3.9 55.2,1.6 57.4,1.5 59.6,4.1 61.8,8.4 64.0,12.5" },
    { value: "4", note: "1 awaiting approval", cy: 14.202247191011235, points: "0.0,6.3 2.2,5.9 4.4,6.3 6.6,6.1 8.8,5.1 11.0,3.9 13.2,4.0 15.4,6.4 17.7,10.7 19.9,15.3 22.1,18.2 24.3,18.5 26.5,16.5 28.7,13.6 30.9,11.5 33.1,10.7 35.3,10.3 37.5,9.4 39.7,7.1 41.9,4.0 44.1,1.6 46.3,1.5 48.6,4.1 50.8,8.6 53.0,12.9 55.2,15.4 57.4,15.8 59.6,14.9 61.8,14.1 64.0,14.2" },
    { value: "22m", note: "−4m vs prior", cy: 15.012267343485618, points: "0.0,18.5 2.2,15.9 4.4,11.8 6.6,8.1 8.8,6.1 11.0,5.8 13.2,6.2 15.4,6.0 17.7,5.0 19.9,3.8 22.1,3.9 24.3,6.2 26.5,10.4 28.7,14.8 30.9,17.7 33.1,18.0 35.3,16.0 37.5,13.3 39.7,11.2 41.9,10.4 44.1,10.1 46.3,9.2 48.6,6.9 50.8,3.9 53.0,1.6 55.2,1.5 57.4,4.1 59.6,8.3 61.8,12.5 64.0,15.0" },
  ],
  "30d": [
    { value: "97.1%", note: "+0.6 pts", cy: 15.391670326452932, points: "0.0,4.2 1.6,6.2 3.3,7.3 4.9,7.5 6.6,7.8 8.2,9.3 9.8,12.3 11.5,15.9 13.1,18.5 14.8,18.5 16.4,15.9 18.1,11.8 19.7,8.1 21.3,6.1 23.0,5.8 24.6,6.2 26.3,6.0 27.9,5.0 29.5,3.8 31.2,3.9 32.8,6.3 34.5,10.4 36.1,14.8 37.7,17.7 39.4,18.0 41.0,16.0 42.7,13.3 44.3,11.2 45.9,10.4 47.6,10.1 49.2,9.2 50.9,6.9 52.5,3.9 54.2,1.6 55.8,1.5 57.4,4.1 59.1,8.4 60.7,12.5 62.4,15.0 64.0,15.4" },
    { value: "3.2%", note: "above 3% target", cy: 12.526842948717949, points: "0.0,2.8 1.6,2.6 3.3,4.2 4.9,6.2 6.6,7.3 8.2,7.5 9.8,7.8 11.5,9.3 13.1,12.3 14.8,15.9 16.4,18.5 18.1,18.5 19.7,15.9 21.3,11.8 23.0,8.1 24.6,6.1 26.3,5.8 27.9,6.2 29.5,6.0 31.2,5.0 32.8,3.8 34.5,3.9 36.1,6.3 37.7,10.4 39.4,14.8 41.0,17.7 42.7,18.0 44.3,16.0 45.9,13.3 47.6,11.2 49.2,10.4 50.9,10.1 52.5,9.2 54.2,6.9 55.8,3.9 57.4,1.6 59.1,1.5 60.7,4.1 62.4,8.4 64.0,12.5" },
    { value: "11", note: "1 awaiting approval", cy: 13.78804347826087, points: "0.0,7.5 1.6,7.8 3.3,9.3 4.9,12.3 6.6,15.9 8.2,18.5 9.8,18.5 11.5,15.9 13.1,11.8 14.8,8.1 16.4,6.1 18.1,5.8 19.7,6.2 21.3,6.0 23.0,5.0 24.6,3.8 26.3,3.9 27.9,6.3 29.5,10.4 31.2,14.9 32.8,17.7 34.5,17.9 36.1,16.0 37.7,13.2 39.4,11.2 41.0,10.4 42.7,10.0 44.3,9.1 45.9,6.9 47.6,3.9 49.2,1.6 50.9,1.5 52.5,4.0 54.2,8.3 55.8,12.5 57.4,15.0 59.1,15.4 60.7,14.5 62.4,13.7 64.0,13.8" },
    { value: "19m", note: "−4m vs prior", cy: 15.012267343485618, points: "0.0,2.6 1.6,4.2 3.3,6.2 4.9,7.3 6.6,7.5 8.2,7.8 9.8,9.3 11.5,12.3 13.1,15.9 14.8,18.5 16.4,18.5 18.1,15.9 19.7,11.8 21.3,8.1 23.0,6.1 24.6,5.8 26.3,6.2 27.9,6.0 29.5,5.0 31.2,3.8 32.8,3.9 34.5,6.2 36.1,10.4 37.7,14.8 39.4,17.7 41.0,18.0 42.7,16.0 44.3,13.3 45.9,11.2 47.6,10.4 49.2,10.1 50.9,9.2 52.5,6.9 54.2,3.9 55.8,1.6 57.4,1.5 59.1,4.1 60.7,8.3 62.4,12.5 64.0,15.0" },
  ],
};

const metrics = [
  ["capture p95", "2.41s", "+608%", "#e08a6c"],
  ["error rate", "0.02%", "flat", "#9aa49e"],
  ["db seq scans", "1,284/min", "+2,140%", "#e08a6c"],
];

const liveLog = [
  ["09:42", "#c1441d", "SLO burn alert", " — capture p95 above 2s for 5 consecutive minutes"],
  ["09:44", "#63b39c", "Investigation opened", " — OpsIntel assembled trace, log and deploy context"],
  ["09:51", "#63b39c", "Attribution narrowed", " — commit 8f31c2a ranked first with 82% confidence"],
];

const reviews = [
  { href: "/remediation", icon: "ri-git-pull-request-line", tone: "bg-[#dfeae4] text-[#0f5f4f]", title: "#418 checkout-api", meta: "INC-2481 · awaiting review" },
  { href: "/remediation", icon: "ri-git-pull-request-line", tone: "bg-[#dfeae4] text-[#0f5f4f]", title: "#416 payments-worker", meta: "INC-2477 · changes requested" },
  { href: "/incidents/INC-2477", icon: "ri-alert-line", tone: "bg-[#f6e3da] text-[#c1441d]", title: "INC-2477 still open", meta: "payments-worker · 3h 18m" },
];

const health = [
  ["checkout-api", "burn 4.1×", 91, "#c1441d", "#0f5f4f"],
  ["storefront-web", "burn 0.2×", 99, "#0f5f4f", "#0f5f4f"],
  ["payments-worker", "burn 2.8×", 72, "#c1441d", "#c1441d"],
  ["search-indexer", "burn 0.4×", 96, "#0f5f4f", "#0f5f4f"],
  ["notify-gateway", "burn 0.1×", 98, "#0f5f4f", "#0f5f4f"],
];

const deploys = [
  ["checkout-api", "dpl-8841", "v2.14.3", "production", "in progress", true, "—", "12 min ago"],
  ["payments-worker", "dpl-8839", "v1.9.0", "production", "succeeded", false, "4m 12s", "38 min ago"],
  ["storefront-web", "dpl-8836", "v5.2.1", "production", "succeeded", false, "2m 41s", "2 hours ago"],
  ["checkout-api", "dpl-8833", "v2.14.3-rc1", "staging", "succeeded", false, "3m 08s", "3 hours ago"],
  ["search-indexer", "dpl-8829", "v0.8.4", "production", "succeeded", false, "6m 20s", "6 hours ago"],
];

const activity = [
  ["10:17", "#0f5f4f", "PR #418 opened for INC-2481", "opsintel"],
  ["10:04", "#0f5f4f", "Sandbox validation completed · 312 tests", "opsintel"],
  ["09:51", "#0f5f4f", "Commit 8f31c2a ranked first (82%)", "opsintel"],
  ["09:44", "#c4bfb2", "Investigation opened by r.okafor", "r.okafor"],
  ["09:42", "#c1441d", "SLO burn alert fired", "prometheus"],
  ["09:40", "#c4bfb2", "dpl-8841 started canary at 25%", "github"],
];

const quick = [
  ["/inbox", "ri-inbox-line", "My approvals"],
  ["/repositories", "ri-git-repository-line", "Repositories"],
  ["/incidents", "ri-alert-line", "Incidents"],
];

const quickCls =
  "mono inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9px] uppercase tracking-[0.08em] text-[#4c544f] transition-colors hover:border-[#0c1210] hover:text-[#0c1210]";

function PanelHead({ label, right }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
      <span className="mono-label text-[#8a918b]">{label}</span>
      {right}
    </div>
  );
}

export default function DashboardView() {
  const [timeRange, setTimeRange] = useState("24h");
  const selectedStats = rangeStats[timeRange];

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">workspace overview</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">as of 10:20 utc</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Operations, in one frame.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Delivery, telemetry and open investigations for northwind-labs. You can read every record and evidence set; approvals stay with admins.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <div className="tb-seg" role="group" aria-label="Time range">
              {Object.keys(rangeStats).map((range) => (
                <button
                  key={range}
                  type="button"
                  aria-pressed={timeRange === range}
                  data-on={timeRange === range}
                  onClick={() => setTimeRange(range)}
                  className="cursor-pointer"
                >
                  {range}
                </button>
              ))}
            </div>
            <Link
              href="/repositories"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-git-repository-line text-[13px]" />
              Connect repository
            </Link>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <section
          className="flex flex-wrap items-start gap-x-4 gap-y-3 border-b border-[var(--line)] pb-3"
          style={{ borderLeft: "2px solid #8a918b", paddingLeft: 12 }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.14em] text-[#8a918b]">Member · northwind-labs</span>
              <span className="mono rounded-[2px] border border-[var(--line-strong)] px-1 text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">
                read and investigate
              </span>
            </div>
            <p className="mt-1.5 max-w-[86ch] text-[12px] leading-[1.65] text-[#3c443f]">
              <span className="font-medium text-[#0c1210]">You are a member of this workspace.</span> You can read projects, deployments, logs, metrics and full AI investigations. Approvals, rollbacks, member changes and settings stay with admins — you can request their review instead.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {quick.map(([href, icon, label]) => (
              <Link key={label} href={href} className={quickCls}>
                <i className={`${icon} text-[11px]`} />
                {label}
              </Link>
            ))}
          </div>
        </section>

        <div className="stat-strip grid-cols-2 lg:grid-cols-4">
          {stats.map((s, index) => {
            const current = selectedStats[index];
            return (
              <div key={s.label} className="stat-cell">
                <p className="mono text-[9px] uppercase tracking-[0.15em] text-[#8a918b]">{s.label}</p>
                <div className="mt-1.5 flex items-end justify-between gap-2">
                  <span className="text-[21px] font-medium leading-none tracking-[-0.02em] text-[#0c1210]">{current.value}</span>
                  <span className="hidden sm:block">
                    <svg width="64" height="20" viewBox="0 0 64 20" aria-hidden="true" className="overflow-visible">
                      <polyline points={current.points} fill="none" stroke={s.color} strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" opacity="0.85" />
                      <circle cx="64" cy={current.cy} r="1.8" fill={s.color} />
                    </svg>
                  </span>
                </div>
                <p className="mono mt-2 text-[9.5px] tracking-[0.03em]" style={{ color: s.noteColor || s.color }}>{current.note}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <section className="console-panel--ink relative overflow-hidden">
              <div className="ink-grid grid-drift absolute inset-0 opacity-40" aria-hidden="true" />
              <div className="relative p-4 lg:p-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="mono flex items-center gap-2 text-[9.5px] uppercase tracking-[0.16em] text-[#8fc9b6]">
                    <span className="dotm bg-[#63b39c] pulse-dot" />
                    live incident
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="mono rounded-[3px] border border-[#c1441d]/45 bg-[#c1441d]/12 px-1.5 py-[2px] text-[9.5px] tracking-[0.08em] text-[#e08a6c]">SEV-2</span>
                    <span className="mono text-[9.5px] text-[#7d8a84]">48m</span>
                  </span>
                </div>

                <Link href="/incidents/INC-2481" className="group mt-3 block cursor-pointer">
                  <h3 className="text-[16.5px] font-medium leading-snug tracking-[-0.01em] text-[#f4f2ec] transition-colors group-hover:text-white">
                    Checkout capture latency above SLO after idempotency change
                  </h3>
                  <p className="mono mt-1.5 text-[10px] uppercase tracking-[0.1em] text-[#7d8a84]">INC-2481 · checkout-api · production</p>
                </Link>

                <div className="mt-4 grid grid-cols-3 divide-x divide-[#243029] border-y border-[#243029]">
                  {metrics.map(([label, value, delta, color]) => (
                    <div key={label} className="px-3 py-2.5 first:pl-0">
                      <p className="mono text-[8.5px] uppercase tracking-[0.14em] text-[#66736d]">{label}</p>
                      <p className="mono mt-1 text-[14px] text-[#e7e5dd]">{value}</p>
                      <p className="mono mt-0.5 text-[9px] tracking-[0.04em]" style={{ color }}>{delta}</p>
                    </div>
                  ))}
                </div>

                <ul className="mt-3.5 space-y-2">
                  {liveLog.map(([time, dot, strong, rest]) => (
                    <li key={time} className="flex gap-3">
                      <span className="mono w-[38px] flex-none pt-[2px] text-[9.5px] text-[#66736d]">{time}</span>
                      <span className="relative flex-none pt-[5px]">
                        <span className="block h-[5px] w-[5px] rounded-full" style={{ backgroundColor: dot }} />
                      </span>
                      <span className="min-w-0 text-[11.5px] leading-[1.5] text-[#a8b3ad]">
                        <span className="text-[#e7e5dd]">{strong}</span>
                        <span className="text-[#66736d]">{rest}</span>
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link href="/incidents/INC-2481" className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#f4f2ec] px-3 py-1.5 text-[12px] font-medium text-[#0c1210] transition-colors hover:bg-white">
                    Open investigation<i className="ri-arrow-right-line text-[12px]" />
                  </Link>
                  <Link href="/remediation" className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#33423c] px-3 py-1.5 text-[12px] text-[#c3cec8] transition-colors hover:border-[#4a5b53] hover:text-[#f4f2ec]">
                    Review PR #418
                  </Link>
                  <span className="mono ml-auto hidden text-[9px] uppercase tracking-[0.12em] text-[#58645e] sm:block">no action taken</span>
                </div>
              </div>
            </section>
          </div>

          <div className="flex flex-col gap-5">
            <section className="console-panel">
              <PanelHead label="open reviews" right={<span className="mono text-[10px] text-[#c1441d]">awaiting an admin</span>} />
              <div>
                {reviews.map((r) => (
                  <Link key={r.title} href={r.href} className="group flex cursor-pointer items-start gap-2.5 border-b border-[var(--line)] px-4 py-2.5 transition-colors last:border-0 hover:bg-white">
                    <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-[3px] ${r.tone}`}>
                      <i className={`${r.icon} text-[11px]`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-[#0c1210]">{r.title}</span>
                      <span className="mono mt-0.5 block truncate text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">{r.meta}</span>
                    </span>
                    <i className="ri-arrow-right-up-line mt-1 text-[12px] text-[#b3b8b2] transition-colors group-hover:text-[#0c1210]" />
                  </Link>
                ))}
              </div>
            </section>

            <section className="console-panel">
              <PanelHead
                label="service health"
                right={<Link href="/monitoring" className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">monitor</Link>}
              />
              <ul>
                {health.map(([name, burn, pct, dot, bar]) => (
                  <li key={name} className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-2 last:border-0">
                    <span className="dotm" style={{ backgroundColor: dot }} />
                    <span className="mono min-w-0 flex-1 truncate text-[11.5px] text-[#0c1210]">{name}</span>
                    <span className="mono text-[9.5px] text-[#8a918b]">{burn}</span>
                    <span className="inline-flex items-center gap-2">
                      <span className="bar-track" style={{ width: 40 }}>
                        <span className="bar-fill" style={{ width: `${pct}%`, backgroundColor: bar }} />
                      </span>
                      <span className="mono text-[11px] text-[#5d6660]">{pct}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          <section className="console-panel overflow-hidden lg:col-span-2">
            <PanelHead
              label="delivery stream"
              right={<Link href="/deployments" className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">all deployments</Link>}
            />
            <div className="overflow-x-auto">
              <table className="data-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Version</th>
                    <th>Env</th>
                    <th>Status</th>
                    <th className="text-right">Duration</th>
                    <th className="text-right">Started</th>
                  </tr>
                </thead>
                <tbody>
                  {deploys.map(([svc, id, ver, env, status, live, dur, started]) => (
                    <tr key={id}>
                      <td>
                        <Link
                          href="/deployments"
                          aria-label={`Open ${svc} deployment ${id}`}
                          className="inline-flex cursor-pointer items-center gap-2 hover:underline"
                        >
                          <span className="mono text-[12px] text-[#0c1210]">{svc}</span>
                          <span className="mono text-[9.5px] text-[#a8ada7]">{id}</span>
                        </Link>
                      </td>
                      <td className="mono text-[11.5px] text-[#5d6660]">{ver}</td>
                      <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#8a918b]">{env}</td>
                      <td>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
                          <span className={`dotm ${live ? "pulse-dot" : ""}`} style={{ backgroundColor: "#0f5f4f" }} />
                          {status}
                        </span>
                      </td>
                      <td className="mono text-right text-[11.5px] text-[#5d6660]">{dur}</td>
                      <td className="mono text-right text-[11px] text-[#8a918b]">{started}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="console-panel">
            <PanelHead label="investigation activity" right={<span className="mono text-[9.5px] text-[#a8ada7]">live</span>} />
            <ul className="px-4 py-3.5">
              {activity.map(([time, dot, text, src]) => (
                <li key={time + text} className="flex gap-3 pb-3 last:pb-0">
                  <span className="mono w-[32px] flex-none pt-[3px] text-[9.5px] text-[#a8ada7]">{time}</span>
                  <span className="relative mt-[6px] flex-none">
                    <span className="block h-[5px] w-[5px] rounded-full" style={{ backgroundColor: dot }} />
                    <span className="absolute left-[2px] top-[7px] h-[calc(100%+6px)] w-px bg-[var(--line)] last:hidden" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 text-[11.5px] leading-[1.55] text-[#4c544f]">
                    {text}
                    <span className="mono ml-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#a8ada7]">{src}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}