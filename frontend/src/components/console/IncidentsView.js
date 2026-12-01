"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  INCIDENTS,
  TABS,
  STATUS_COLOR,
  MEDIAN_ACK,
  MEDIAN_RESTORE,
  WINDOW_LABEL,
} from "./incidentsData";

export default function IncidentsView() {
  const [tab, setTab] = useState("All");
  const [query, setQuery] = useState("");

  const openCount = INCIDENTS.filter((i) => i.status === "investigating").length;
  const awaitingCount = INCIDENTS.filter((i) => i.status === "awaiting approval").length;

  const rows = useMemo(() => {
    const status = TABS.find((t) => t.label === tab)?.status ?? null;
    const q = query.trim().toLowerCase();
    return INCIDENTS.filter((i) => {
      if (status && i.status !== status) return false;
      if (q && !`${i.id} ${i.title} ${i.service}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tab, query]);

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">incidents</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">{WINDOW_LABEL}</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Every alert has a paper trail.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              An incident holds its telemetry, the commits that could explain it, and the remediation it produced. Nothing is executed on your behalf.
            </p>
          </div>

          <div className="flex flex-none flex-wrap items-center gap-2">
            <Link
              href="/monitoring"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-pulse-line text-[13px]" />
              Open monitoring
            </Link>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="mb-5 flex flex-col gap-3 border-b border-[var(--line)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">open</span>
              <span className="mono text-[13px]" style={{ color: "#c1441d" }}>{openCount}</span>
            </span>
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">awaiting approval</span>
              <span className="mono text-[13px]" style={{ color: "#96680f" }}>{awaitingCount}</span>
            </span>
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">median acknowledge</span>
              <span className="mono text-[13px]" style={{ color: "#0c1210" }}>{MEDIAN_ACK}</span>
            </span>
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">median restore</span>
              <span className="mono text-[13px]" style={{ color: "#0c1210" }}>{MEDIAN_RESTORE}</span>
            </span>
          </div>

          <div className="relative w-full sm:w-[248px]">
            <i className="ri-search-line pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[#a0a6a0]" />
            <input
              placeholder="Search id, title or service"
              aria-label="Search incidents"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="field-input h-8 w-full rounded-[4px] pl-8 pr-2.5 text-[12px]"
            />
          </div>
        </div>

        <div className="no-scrollbar -mt-1 mb-1 flex gap-4 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Filter incidents by status">
          {TABS.map((t) => (
            <button
              key={t.label}
              role="tab"
              aria-selected={tab === t.label}
              type="button"
              onClick={() => setTab(t.label)}
              className={`mono cursor-pointer whitespace-nowrap pb-2 text-[9.5px] uppercase tracking-[0.13em] transition-colors border-b-2 ${
                tab === t.label
                  ? "border-[#0f5f4f] text-[#0c1210]"
                  : "border-transparent text-[#8a918b] hover:text-[#0c1210]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <ul aria-live="polite">
          {rows.map((i) => (
            <li key={i.id} className="border-b border-[var(--line)]">
              <Link
                href={`/incidents/${i.id}`}
                className="group grid cursor-pointer grid-cols-1 gap-2 py-3.5 transition-colors hover:bg-white sm:grid-cols-[80px_minmax(0,1fr)_150px_130px_92px] sm:items-center sm:gap-4 sm:px-2"
              >
                <div className="flex items-center gap-2 sm:block">
                  <span className={`sev sev--${i.sev}`}>SEV-{i.sev}</span>
                  <span className="mono ml-2 text-[10px] text-[#a8ada7] sm:ml-0 sm:mt-1 sm:block">{i.id}</span>
                </div>

                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium tracking-[-0.005em] text-[#0c1210] transition-colors group-hover:text-[#0f5f4f]">
                    {i.title}
                  </p>
                  <p className="mono mt-1 truncate text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                    {i.service} · {i.detail}
                  </p>
                </div>

                <div className="sm:text-right">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
                    <span className="dotm" style={{ backgroundColor: STATUS_COLOR[i.status] }} />
                    {i.status}
                  </span>
                </div>

                <div className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#a8ada7] sm:text-right">
                  {i.commits} candidate commit{i.commits === 1 ? "" : "s"}
                </div>

                <div className="flex items-center justify-between sm:justify-end sm:gap-2">
                  <span className="mono text-[10px] text-[#5d6660]">{i.age}</span>
                  <i className="ri-arrow-right-up-line text-[13px] text-[#c4c8c2] transition-colors group-hover:text-[#0f5f4f]" />
                </div>
              </Link>
            </li>
          ))}
          {rows.length === 0 && (
            <li className="flex flex-col items-center gap-2 border-b border-[var(--line)] py-10 text-center">
              <p className="text-[13px] text-[#5d6660]">No incidents match these filters.</p>
              <button
                type="button"
                onClick={() => {
                  setTab("All");
                  setQuery("");
                }}
                className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline"
              >
                Reset filters
              </button>
            </li>
          )}
        </ul>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
            three candidate commits maximum are shown per incident
          </p>
          <Link
            href="/remediation"
            className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline"
          >
            review proposed fixes →
          </Link>
        </div>
      </div>
    </>
  );
}