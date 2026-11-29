"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { repoTabs } from "./repoDetailData";

const STEP_ICON = {
  done: { icon: "ri-check-line", spin: "", color: "text-[#0f5f4f]", text: "rgb(15, 95, 79)" },
  running: { icon: "ri-loader-3-line", spin: "animate-spin", color: "text-[#96680f]", text: "rgb(150, 104, 15)" },
};

export default function RepositoryDetailView({ repo }) {
  const [tab, setTab] = useState("Overview");
  const [rerunning, setRerunning] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const rerun = () => {
    if (rerunning) return;
    setRerunning(true);
    timer.current = setTimeout(() => setRerunning(false), 2000);
  };

  const done = repo.checklist.filter((c) => c.state === "done").length;

  return (
    <>
      {/* Page header */}
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">
                {repo.owner} / {repo.slug}
              </span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">branch {repo.branch}</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              {repo.slug}
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              {repo.description}
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <Link
              href="/deployments"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-git-branch-line text-[13px]" />
              Pipeline runs
            </Link>
            <button
              type="button"
              onClick={rerun}
              disabled={rerunning}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-default disabled:opacity-70 disabled:hover:bg-[#0c1210]"
            >
              <i className={`ri-refresh-line text-[13px] ${rerunning ? "animate-spin" : ""}`} />
              {rerunning ? "Analysing…" : "Re-run analysis"}
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Main column */}
          <div className="min-w-0 lg:col-span-2">
            <div className="flex gap-5 overflow-x-auto border-b border-[var(--line)]" role="tablist">
              {repoTabs.map((t) => {
                const on = t === tab;
                return (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setTab(t)}
                    className={`mono cursor-pointer whitespace-nowrap pb-2 text-[10px] uppercase tracking-[0.13em] transition-colors border-b-2 ${
                      on
                        ? "border-[#0f5f4f] text-[#0c1210]"
                        : "border-transparent text-[#8a918b] hover:text-[#0c1210]"
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>

            <div key={tab} className="console-in pt-5">
              {tab === "Overview" ? (
                <>
                  <div className="rounded-[6px] border border-[var(--line)] bg-[#fbf9f4] p-4">
                    <p className="mono-label text-[#8a918b]">what the analysis found</p>
                    <p className="mt-2 text-[13px] leading-[1.7] text-[#4c544f]">{repo.finding}</p>
                    <dl className="mt-4 grid gap-px overflow-hidden rounded-[4px] border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2">
                      {repo.analysis.map((a) => (
                        <div key={a.label} className="bg-[#fbf9f4] px-3 py-2">
                          <dt className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">
                            {a.label}
                          </dt>
                          <dd className="mono mt-1 text-[11.5px] text-[#0c1210]">{a.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <section className="mt-5">
                    <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
                      <h2 className="mono-label text-[#8a918b]">onboarding checklist</h2>
                      <span className="mono text-[9.5px] text-[#a8ada7]">
                        {done} of {repo.checklist.length} complete
                      </span>
                    </div>
                    <ul>
                      {repo.checklist.map((c, i) => {
                        const ic = STEP_ICON[c.state];
                        return (
                          <li
                            key={c.title}
                            className="flex items-start gap-3 border-b border-[var(--line)] py-2.5 last:border-0"
                          >
                            <span className="mono w-4 flex-none pt-[2px] text-[9.5px] text-[#c4c8c2]">
                              {String(i + 1).padStart(2, "0")}
                            </span>
                            <span className="flex h-4 w-4 flex-none items-center justify-center">
                              <i className={`${ic.icon} ${ic.spin} text-[12px] ${ic.color}`} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[12.5px] text-[#0c1210]">{c.title}</span>
                              <span className="mono mt-0.5 block text-[10px] text-[#8a918b]">
                                {c.note}
                              </span>
                            </span>
                            <span
                              className="mono flex-none text-[9px] uppercase tracking-[0.1em]"
                              style={{ color: ic.text }}
                            >
                              {c.state}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </>
              ) : (
                <div className="rounded-[6px] border border-[var(--line)] bg-[#fbf9f4] p-4">
                  <p className="mono-label text-[#8a918b]">{tab.toLowerCase()}</p>
                  <p className="mt-2 text-[13px] leading-[1.7] text-[#4c544f]">
                    Nothing to show for {repo.slug} yet.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Side column */}
          <aside className="flex flex-col gap-5">
            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">repository facts</span>
              </div>
              <dl>
                {repo.facts.map((f) => (
                  <div
                    key={f.label}
                    className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2 last:border-0"
                  >
                    <dt className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#a8ada7]">
                      {f.label}
                    </dt>
                    <dd className="mono truncate text-[11px] text-[#0c1210]">{f.value}</dd>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#a8ada7]">
                    Health
                  </dt>
                  <dd>
                    <span className="inline-flex items-center gap-2">
                      <span className="bar-track" style={{ width: 52 }}>
                        <span
                          className="bar-fill"
                          style={{ width: `${repo.health}%`, backgroundColor: "#0f5f4f" }}
                        />
                      </span>
                      <span className="mono text-[11px] text-[#5d6660]">{repo.health}</span>
                    </span>
                  </dd>
                </div>
              </dl>
            </section>

            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">language mix</span>
              </div>
              <ul className="px-4 py-3">
                {repo.languages.map((l) => (
                  <li key={l.name} className="mb-2.5 last:mb-0">
                    <div className="flex items-center justify-between">
                      <span className="mono text-[10.5px] text-[#4c544f]">{l.name}</span>
                      <span className="mono text-[9.5px] text-[#a8ada7]">{l.pct}%</span>
                    </div>
                    <div className="bar-track mt-1 w-full">
                      <div
                        className="bar-fill"
                        style={{ width: `${l.pct}%`, backgroundColor: "#0f5f4f" }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">recent commits</span>
                <span className="mono text-[9.5px] text-[#a8ada7]">{repo.branch}</span>
              </div>
              <ul>
                {repo.commits.map((c) => (
                  <li
                    key={c.sha}
                    className="border-b border-[var(--line)] px-4 py-2.5 last:border-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className="mono rounded-[2px] bg-[#f4f2ec] px-1 py-px text-[9px] text-[#5d6660]">
                        {c.sha}
                      </span>
                      <span className="mono ml-auto text-[9px] text-[#a8ada7]">{c.when}</span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug text-[#0c1210]">{c.msg}</p>
                    <p className="mono mt-0.5 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
                      {c.author}
                    </p>
                  </li>
                ))}
              </ul>
            </section>

            <div className="rounded-[6px] border border-[#0f5f4f]/22 bg-[#dfeae4]/45 px-3.5 py-3">
              <p className="mono-label text-[#0f5f4f]">write policy</p>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#3c5149]">
                Pull requests only. OpsIntel never pushes to {repo.branch} and never merges its
                own changes.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}