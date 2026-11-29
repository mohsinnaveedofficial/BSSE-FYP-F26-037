"use client";

import { useState } from "react";
import Link from "next/link";
import { repoTabs } from "./repoDetailData";
import { CHARTS, RANGE_X_TICKS } from "./monitoringData";
import { MetricChart } from "./MonitoringView";

const STEP_ICON = {
  done: { icon: "ri-check-line", spin: "", color: "text-[#0f5f4f]", text: "rgb(15, 95, 79)" },
  running: { icon: "ri-loader-3-line", spin: "animate-spin", color: "text-[#96680f]", text: "rgb(150, 104, 15)" },
};

export default function RepositoryDetailView({ repo }) {
  const [tab, setTab] = useState("Overview");
  const [notice, setNotice] = useState(null);
  const [copiedProposal, setCopiedProposal] = useState("");

  const rerun = () => {
    setNotice({
      type: "success",
      message: "Analysis queued. Generated manifests are proposals until you approve them.",
    });
  };

  const copyProposal = async (proposal) => {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      setCopiedProposal("");
      setNotice({
        type: "error",
        message: "Clipboard access is unavailable. Select and copy the proposal manually.",
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(proposal.content);
      setCopiedProposal(proposal.id);
      setNotice({
        type: "success",
        message: `${proposal.path} copied. The proposal has not been committed.`,
      });
    } catch (error) {
      setCopiedProposal("");
      const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
      setNotice({
        type: "error",
        message: `Could not copy ${proposal.path}.${detail}`,
      });
    }
  };

  const done = repo.checklist.filter((c) => c.state === "done").length;
  const telemetryCharts = [
    {
      ...CHARTS[0],
      title: "request latency p95",
      xTicks: RANGE_X_TICKS["24h"],
    },
    {
      id: "error-rate",
      title: "error rate",
      unit: "%",
      color: "#c1441d",
      domain: [0, 40],
      yTicks: [0, 10, 20, 30, 40],
      gridAt: [0, 20, 40],
      data: repo.telemetryErrorRate,
      xTicks: RANGE_X_TICKS["24h"],
    },
  ];

  return (
    <>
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
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-default disabled:opacity-70 disabled:hover:bg-[#0c1210]"
            >
              <i className="ri-refresh-line text-[13px]" />
              Re-run analysis
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {notice && (
          <div
            role={notice.type === "error" ? "alert" : "status"}
            aria-live="polite"
            className={`mb-4 flex items-start justify-between gap-3 rounded-[4px] border px-3 py-2 text-[12px] ${
              notice.type === "error"
                ? "border-[#e4b5a5] bg-[#f7e7e1] text-[#8e371d]"
                : "border-[#b8d5c9] bg-[#e6f0eb] text-[#285c4c]"
            }`}
          >
            <p>{notice.message}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notification"
              className="cursor-pointer"
            >
              <i className="ri-close-line text-[14px]" />
            </button>
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-3">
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
                    aria-controls="repository-tab-panel"
                    id={`repository-tab-${t.toLowerCase()}`}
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

            <div
              key={tab}
              id="repository-tab-panel"
              role="tabpanel"
              aria-labelledby={`repository-tab-${tab.toLowerCase()}`}
              className="console-in pt-5"
            >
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
              ) : tab === "Automation" && repo.automation ? (
                <div className="space-y-5">
                  {repo.automation.proposals.map((proposal) => (
                    <section key={proposal.id} className="console-panel overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                        <div>
                          <p className="mono text-[11px] text-[#0c1210]">{proposal.path}</p>
                          <p className="mono mt-0.5 text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">
                            proposal · not committed
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#0f5f4f]">
                            validated
                          </span>
                          <button
                            type="button"
                            onClick={() => copyProposal(proposal)}
                            aria-label={`Copy ${proposal.path} to clipboard`}
                            className="mono inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9px] uppercase tracking-[0.08em] text-[#4c544f] transition-colors hover:bg-white"
                          >
                            <i className="ri-file-copy-line text-[11px]" />
                            {copiedProposal === proposal.id ? "copied" : "copy"}
                          </button>
                        </div>
                      </div>
                      <pre className="code-pane">
                        <code>
                          {proposal.content.split("\n").map((line, index) => (
                            <span key={index} className="block px-3 py-[1px]">
                              <span className="mr-3 inline-block w-5 select-none text-right text-[#7d8a84]">
                                {index + 1}
                              </span>
                              {line || " "}
                            </span>
                          ))}
                        </code>
                      </pre>
                    </section>
                  ))}

                  <section className="console-panel overflow-hidden">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                      <span className="mono-label text-[#8a918b]">validation results</span>
                      <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
                        sandbox
                      </span>
                    </div>
                    <ul className="px-4 py-2">
                      {repo.automation.validation.map((result) => (
                        <li
                          key={result.label}
                          className="flex items-center gap-2 border-b border-[var(--line)] py-2 last:border-0"
                        >
                          <i
                            className={`${
                              result.status === "pass"
                                ? "ri-check-line text-[#0f5f4f]"
                                : "ri-time-line text-[#96680f]"
                            } text-[12px]`}
                          />
                          <span className="flex-1 text-[11px] text-[#4c544f]">{result.label}</span>
                          <span
                            className={`mono text-[8.5px] uppercase tracking-[0.08em] ${
                              result.status === "pass" ? "text-[#0f5f4f]" : "text-[#96680f]"
                            }`}
                          >
                            {result.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              ) : tab === "Deployments" && repo.deployments ? (
                <section className="console-panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="data-table min-w-[610px]">
                      <thead>
                        <tr>
                          <th>Version</th>
                          <th>Env</th>
                          <th>Status</th>
                          <th>Duration</th>
                          <th>Started</th>
                        </tr>
                      </thead>
                      <tbody>
                        {repo.deployments.map((deployment) => (
                          <tr key={`${deployment.version}-${deployment.environment}`}>
                            <td>
                              <span className="mono text-[11px] text-[#0c1210]">{deployment.version}</span>
                              <span className="mono ml-2 text-[9px] text-[#8a918b]">{deployment.commit}</span>
                            </td>
                            <td className="mono text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">
                              {deployment.environment}
                            </td>
                            <td>
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[#4c544f]">
                                <span
                                  className={`dotm ${
                                    deployment.status === "in progress" ? "pulse-dot" : ""
                                  }`}
                                  style={{
                                    backgroundColor:
                                      deployment.status === "succeeded" ? "#0f5f4f" : "#96680f",
                                  }}
                                />
                                {deployment.status}
                              </span>
                            </td>
                            <td className="mono text-[10px] text-[#5d6660]">{deployment.duration}</td>
                            <td className="mono text-[10px] text-[#8a918b]">{deployment.started}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : tab === "Telemetry" && repo.telemetryErrorRate ? (
                <div className="space-y-5">
                  {telemetryCharts.map((chart) => (
                    <section key={chart.id} className="console-panel">
                      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                        <span className="mono-label text-[#8a918b]">{chart.title}</span>
                        <span className="mono text-[9.5px] text-[#8a918b]">
                          {chart.unit} · 24h
                        </span>
                      </div>
                      <div className="px-2 py-2">
                        <MetricChart chart={chart} />
                      </div>
                    </section>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[#fbf9f4] px-4 py-3">
                    <span className="mono-label text-[#8a918b]">exports · prometheus + loki</span>
                    <Link
                      href="/monitoring"
                      className="mono inline-flex cursor-pointer items-center gap-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#0f5f4f] hover:underline"
                    >
                      open monitoring →
                    </Link>
                  </div>
                </div>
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