"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";

const initialDeployments = [
  {
    id: "dpl-8841", service: "checkout-api", version: "v2.14.3", environment: "production",
    strategy: "canary 25%", status: "in progress", duration: "—", started: "12 min ago",
    author: "r.okafor", commit: "8f31c2a",
    message: "perf: batch idempotency lookups in capture path",
    checks: [
      { label: "build", state: "passed" },
      { label: "image scan", state: "passed" },
      { label: "canary analysis", state: "passed" },
      { label: "rollback target resolved", state: "passed" },
    ],
  },
  {
    id: "dpl-8839", service: "payments-worker", version: "v1.9.0", environment: "production",
    strategy: "rolling", status: "succeeded", duration: "4m 12s", started: "38 min ago",
    author: "d.osei", commit: "2a83c70", message: "fix: isolate settlement retries",
  },
  {
    id: "dpl-8836", service: "storefront-web", version: "v5.2.1", environment: "production",
    strategy: "blue/green", status: "succeeded", duration: "2m 41s", started: "2 hours ago",
    author: "j.moreau", commit: "ab9214c", message: "chore: refresh catalogue build",
  },
  {
    id: "dpl-8833", service: "checkout-api", version: "v2.14.3-rc1", environment: "staging",
    strategy: "canary 50%", status: "succeeded", duration: "3m 08s", started: "3 hours ago",
    author: "r.okafor", commit: "1d90be7", message: "feat: retry policy for acquirer timeouts",
  },
  {
    id: "dpl-8829", service: "search-indexer", version: "v0.8.4", environment: "production",
    strategy: "rolling", status: "succeeded", duration: "6m 20s", started: "6 hours ago",
    author: "t.nakamura", commit: "a0b7a41", message: "perf: reduce reindex batch size",
  },
  {
    id: "dpl-8824", service: "payments-worker", version: "v1.8.7", environment: "production",
    strategy: "rolling", status: "rolled back", duration: "2m 55s", started: "yesterday",
    author: "m.lindqvist", commit: "71cf9dd", message: "release: v1.8.7",
  },
  {
    id: "dpl-8821", service: "internal-admin", version: "v3.1.0", environment: "production",
    strategy: "manual gate", status: "succeeded", duration: "1m 44s", started: "2 days ago",
    author: "j.moreau", commit: "c934a71", message: "chore: update admin controls",
  },
  {
    id: "dpl-8818", service: "storefront-web", version: "pr-412", environment: "preview",
    strategy: "ephemeral", status: "failed", duration: "1m 06s", started: "2 days ago",
    author: "a.ibrahim", commit: "f271f5d", message: "feat: preview image budget guard",
  },
];

const initialPipelines = [
  {
    id: "run-2291", shortId: "run-2291", service: "checkout-api", branch: "main",
    environment: "production", trigger: "push · r.okafor", status: "running",
    tests: "312 / 312", duration: "2m 18s", started: "12 min ago",
    stages: [
      ["checkout", "passed", "4s"], ["restore cache", "passed", "11s"],
      ["verify", "passed", "42s"], ["test", "passed", "1m 24s"],
      ["build image", "running", "38s"], ["publish", "queued", "—"],
    ],
  },
  {
    id: "run-2290", shortId: "run-2290", service: "payments-worker", branch: "main",
    environment: "production", trigger: "push · d.osei", status: "passed",
    tests: "186 / 186", duration: "4m 51s", started: "38 min ago",
    stages: [
      ["checkout", "passed", "5s"], ["restore cache", "passed", "18s"],
      ["verify", "passed", "36s"], ["test", "passed", "2m 10s"],
      ["build image", "passed", "1m 04s"], ["publish", "passed", "38s"],
    ],
  },
  {
    id: "run-2288", shortId: "run-2288", service: "storefront-web", branch: "main",
    environment: "production", trigger: "push · j.moreau", status: "passed",
    tests: "1,204 / 1,204", duration: "2m 04s", started: "2 hours ago",
    stages: [
      ["checkout", "passed", "3s"], ["restore cache", "passed", "9s"],
      ["lint", "passed", "21s"], ["test", "passed", "54s"],
      ["build", "passed", "37s"],
    ],
  },
  {
    id: "run-2285", shortId: "run-2285", service: "payments-worker", branch: "main",
    environment: "production", trigger: "push · m.lindqvist", status: "failed",
    tests: "178 / 186", duration: "3m 39s", started: "yesterday",
    stages: [
      ["checkout", "passed", "5s"], ["restore cache", "passed", "17s"],
      ["verify", "passed", "35s"], ["test", "failed", "2m 02s"],
    ],
  },
  {
    id: "run-2282", shortId: "run-2282", service: "search-indexer", branch: "main",
    environment: "production", trigger: "tag · v0.8.4", status: "passed",
    tests: "94 / 94", duration: "6m 22s", started: "6 hours ago",
    stages: [
      ["checkout", "passed", "4s"], ["restore cache", "passed", "14s"],
      ["verify", "passed", "42s"], ["test", "passed", "2m 18s"],
      ["build image", "passed", "2m 01s"], ["publish", "passed", "1m 03s"],
    ],
  },
  {
    id: "run-2279", shortId: "run-2279", service: "notify-gateway", branch: "main",
    environment: "staging", trigger: "push · a.ibrahim", status: "queued",
    tests: "—", duration: "—", started: "4 hours ago",
    stages: [
      ["checkout", "queued", "—"], ["restore cache", "queued", "—"],
      ["verify", "queued", "—"], ["test", "queued", "—"], ["build image", "queued", "—"],
    ],
  },
];

const serviceOptions = ["checkout-api", "storefront-web", "payments-worker", "search-indexer"];
const strategies = ["canary", "rolling", "blue/green"];
const environments = ["all", "production", "staging", "preview"];
const bars = [
  [14.8, 0], [17.5, 0], [13.5, 0], [18.8, 0], [21.4, 1], [16.2, 0], [12.2, 0],
  [20.1, 0], [17.5, 0], [22.7, 1], [18.8, 0], [14.8, 0], [24, 1], [16.2, 0],
];

const statusColor = {
  "in progress": "#0f5f4f",
  running: "#0f5f4f",
  queued: "#96680f",
  "awaiting approval": "#96680f",
  succeeded: "#0f5f4f",
  passed: "#0f5f4f",
  failed: "#c1441d",
  "rolled back": "#96680f",
};

function Status({ value }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
      <span className={`dotm ${value === "running" || value === "in progress" ? "pulse-dot" : ""}`} style={{ backgroundColor: statusColor[value] || "#8a918b" }} />
      {value}
    </span>
  );
}

export default function DeploymentsView() {
  const [deployments, setDeployments] = useState(initialDeployments);
  const [pipelines, setPipelines] = useState(initialPipelines);
  const [tab, setTab] = useState("deployments");
  const [environment, setEnvironment] = useState("all");
  const [openId, setOpenId] = useState("dpl-8841");
  const [notice, setNotice] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [service, setService] = useState("checkout-api");
  const [targetEnvironment, setTargetEnvironment] = useState("staging");
  const [version, setVersion] = useState("v2.14.4-rc1");
  const [strategy, setStrategy] = useState("canary");

  useEffect(() => {
    if (!modalOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen]);

  const visibleDeployments = deployments.filter(
    (deployment) => environment === "all" || deployment.environment === environment,
  );
  const visiblePipelines = pipelines.filter(
    (pipeline) => environment === "all" || pipeline.environment === environment,
  );

  function triggerPipeline() {
    const number = 2292 + pipelines.length - initialPipelines.length;
    const run = {
      id: `run-${number}`,
      shortId: `run-${number}`,
      service: "checkout-api",
      branch: "main",
      environment: "production",
      trigger: "manual · j.moreau",
      status: "queued",
      tests: "—",
      duration: "—",
      started: "just now",
      stages: [
        ["checkout", "queued", "—"], ["restore cache", "queued", "—"],
        ["verify", "queued", "—"], ["test", "queued", "—"], ["build image", "queued", "—"],
      ],
    };
    setPipelines((current) => [run, ...current]);
    setTab("pipelines");
    setEnvironment("all");
    setOpenId(run.id);
    setNotice("Pipeline trigger queued for checkout-api on main. Runs appear here when the runner picks them up.");
  }

  function startDeployment(event) {
    event.preventDefault();
    const cleanVersion = version.trim();
    if (!cleanVersion) return;

    const number = 8842 + deployments.length - initialDeployments.length;
    const pendingApproval = targetEnvironment === "production";
    const deployment = {
      id: `dpl-${number}`,
      service,
      version: cleanVersion,
      environment: targetEnvironment,
      strategy,
      status: pendingApproval ? "awaiting approval" : "in progress",
      duration: "—",
      started: "just now",
      author: "j.moreau",
      commit: "pending",
      message: `Manual ${strategy} deployment requested`,
      checks: [
        { label: "approval", state: pendingApproval ? "queued" : "passed" },
        { label: "rollback target", state: "passed" },
      ],
    };
    setDeployments((current) => [deployment, ...current]);
    setTab("deployments");
    setEnvironment("all");
    setOpenId(deployment.id);
    setModalOpen(false);
    setNotice(
      `Deployment queued — ${service} ${cleanVersion} → ${targetEnvironment} · ${strategy}. Approval requested where required.`,
    );
  }

  function requestPromotion(deployment) {
    setNotice(`${deployment.service} ${deployment.version} promotion requested. Requires approval before production traffic moves.`);
  }

  const tabButton = (key, label, count) => (
    <button
      key={key}
      type="button"
      role="tab"
      aria-selected={tab === key}
      onClick={() => {
        setTab(key);
        setOpenId(key === "deployments" ? "dpl-8841" : "run-2291");
      }}
      className={`mono cursor-pointer whitespace-nowrap border-b-2 pb-1.5 text-[10px] uppercase tracking-[0.13em] transition-colors ${
        tab === key ? "border-[#0f5f4f] text-[#0c1210]" : "border-transparent text-[#8a918b] hover:text-[#0c1210]"
      }`}
    >
      {label}<span className="ml-1.5 text-[9px] text-[#b3b8b2]">{count}</span>
    </button>
  );

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">delivery</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">6 repositories · 4 pipelines</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              What shipped, and what it touched.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Pipeline runs and deployments in one stream, with the commit, strategy and rollback target attached to every release.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <button type="button" onClick={triggerPipeline} className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white">
              <i className="ri-play-circle-line text-[13px]" />Trigger pipeline
            </button>
            <button
              type="button"
              onClick={() => {
                setNotice("");
                setService("checkout-api");
                setTargetEnvironment("staging");
                setVersion("v2.14.4-rc1");
                setStrategy("canary");
                setModalOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
            >
              <i className="ri-rocket-2-line text-[13px]" />New deployment
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {notice && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c]">
            <i className="ri-information-line mt-0.5 text-[14px]" />
            <p className="min-w-0 flex-1">{notice}</p>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message" className="cursor-pointer text-[#52776a] hover:text-[#0c1210]">
              <i className="ri-close-line text-[15px]" />
            </button>
          </div>
        )}

        <div className="mb-5 flex flex-col gap-4 border-b border-[var(--line)] pb-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex gap-5" role="tablist" aria-label="Delivery view">
            {tabButton("deployments", "Deployments", deployments.length)}
            {tabButton("pipelines", "Pipeline runs", pipelines.length)}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="hidden items-end gap-[3px] sm:flex" aria-label="Activity over 14 days">
              {bars.map(([height, highlighted], index) => (
                <span key={index} className="w-[5px] rounded-[1px]" style={{ height, backgroundColor: highlighted ? "rgba(15, 95, 79, 0.75)" : "rgba(12, 18, 16, 0.16)" }} />
              ))}
              <span className="mono ml-2 self-end text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">14d</span>
            </div>
            <div className="tb-seg" role="group" aria-label="Filter by environment">
              {environments.map((value) => (
                <button key={value} type="button" aria-pressed={environment === value} data-on={environment === value} onClick={() => setEnvironment(value)} className="cursor-pointer whitespace-nowrap">
                  {value}
                </button>
              ))}
            </div>
          </div>
        </div>

        {tab === "deployments" ? (
          <div className="console-in overflow-x-auto">
            <table className="data-table min-w-[880px]">
              <thead>
                <tr>
                  <th className="w-6" />
                  <th>Service · version</th><th>Env</th><th>Strategy</th><th>Status</th>
                  <th className="text-right">Duration</th><th className="text-right">Started</th><th>Author</th>
                </tr>
              </thead>
              <tbody>
                {visibleDeployments.map((deployment) => {
                  const expanded = openId === deployment.id;
                  return (
                    <Fragment key={deployment.id}>
                      <tr
                        data-click="true"
                        tabIndex={0}
                        aria-expanded={expanded}
                        onClick={() => setOpenId(expanded ? null : deployment.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setOpenId(expanded ? null : deployment.id);
                          }
                        }}
                      >
                        <td className="text-center"><i className={`ri-arrow-right-s-line inline-block text-[12px] text-[#a8ada7] transition-transform ${expanded ? "rotate-90" : ""}`} /></td>
                        <td>
                          <span className="mono text-[12px] text-[#0c1210]">{deployment.service}</span>
                          <span className="mono ml-2 text-[10.5px] text-[#5d6660]">{deployment.version}</span>
                          <span className="mono ml-2 text-[9px] text-[#b3b8b2]">{deployment.id}</span>
                        </td>
                        <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#8a918b]">{deployment.environment}</td>
                        <td className="mono text-[10.5px] text-[#5d6660]">{deployment.strategy}</td>
                        <td><Status value={deployment.status} /></td>
                        <td className="mono text-right text-[11px] text-[#5d6660]">{deployment.duration}</td>
                        <td className="mono text-right text-[11px] text-[#8a918b]">{deployment.started}</td>
                        <td className="mono text-[10.5px] text-[#8a918b]">{deployment.author}</td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td />
                          <td colSpan={7} className="bg-[#f4f2ec]">
                            <div className="flex flex-col gap-4 py-2 md:flex-row md:items-center md:justify-between">
                              <div className="min-w-0">
                                <p className="mono text-[8.5px] uppercase tracking-[0.12em] text-[#8a918b]">commit · {deployment.commit}</p>
                                <p className="mt-1 text-[11.5px] text-[#4c544f]">{deployment.message}</p>
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {(deployment.checks || []).map((check) => (
                                    <span key={check.label} className="mono inline-flex items-center gap-1 rounded-[3px] border border-[var(--line)] bg-[#fbf9f4] px-1.5 py-1 text-[8.5px] text-[#5d6660]">
                                      <i className={`${check.state === "passed" ? "ri-check-line text-[#0f5f4f]" : "ri-time-line text-[#96680f]"}`} />
                                      {check.label}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div className="flex flex-none flex-wrap items-center gap-2">
                                {deployment.status === "in progress" && (
                                  <button type="button" onClick={() => requestPromotion(deployment)} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f]">
                                    Promote
                                  </button>
                                )}
                                <Link href="/rollbacks" className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">Rollback</Link>
                                <Link href="/monitoring" className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">Logs</Link>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {visibleDeployments.length === 0 && (
                  <tr><td colSpan={8} className="mono py-8 text-center text-[11px] text-[#8a918b]">No deployments in this environment.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="console-in overflow-x-auto">
            <table className="data-table min-w-[860px]">
              <thead>
                <tr>
                  <th className="w-6" />
                  <th>Run</th><th>Repository</th><th>Trigger</th><th>Status</th>
                  <th>Tests</th><th className="text-right">Duration</th><th className="text-right">Started</th>
                </tr>
              </thead>
              <tbody>
                {visiblePipelines.map((pipeline) => {
                  const expanded = openId === pipeline.id;
                  return (
                    <Fragment key={pipeline.id}>
                      <tr
                        data-click="true"
                        tabIndex={0}
                        aria-expanded={expanded}
                        onClick={() => setOpenId(expanded ? null : pipeline.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setOpenId(expanded ? null : pipeline.id);
                          }
                        }}
                      >
                        <td className="text-center"><i className={`ri-arrow-right-s-line inline-block text-[12px] text-[#a8ada7] transition-transform ${expanded ? "rotate-90" : ""}`} /></td>
                        <td className="mono text-[10.5px] text-[#0c1210]">{pipeline.shortId}</td>
                        <td className="mono text-[11px] text-[#4c544f]">{pipeline.service}<span className="ml-1.5 text-[#a8ada7]">{pipeline.branch}</span></td>
                        <td className="mono text-[10px] text-[#8a918b]">{pipeline.trigger}</td>
                        <td><Status value={pipeline.status} /></td>
                        <td className="mono text-[10.5px] text-[#5d6660]">{pipeline.tests}</td>
                        <td className="mono text-right text-[10.5px] text-[#5d6660]">{pipeline.duration}</td>
                        <td className="mono text-right text-[10.5px] text-[#8a918b]">{pipeline.started}</td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td />
                          <td colSpan={7} className="bg-[#f4f2ec]">
                            <ol className="flex min-w-max items-center gap-2 overflow-x-auto py-3">
                              {pipeline.stages.map(([label, state, time], index) => (
                                <Fragment key={label}>
                                  {index > 0 && <li aria-hidden="true"><i className="ri-arrow-right-line text-[11px] text-[#c4c8c2]" /></li>}
                                  <li className="flex items-center gap-2 rounded-[3px] border border-[var(--line)] bg-[#fbf9f4] px-2 py-1.5">
                                    <i className={`${state === "passed" ? "ri-check-line text-[#0f5f4f]" : state === "failed" ? "ri-close-line text-[#c1441d]" : state === "running" ? "ri-loader-4-line animate-spin text-[#96680f]" : "ri-time-line text-[#a8ada7]"} text-[12px]`} />
                                    <span className="text-[10.5px] text-[#4c544f]">{label}</span>
                                    <span className="mono text-[8.5px] text-[#a8ada7]">{time}</span>
                                  </li>
                                </Fragment>
                              ))}
                            </ol>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {visiblePipelines.length === 0 && (
                  <tr><td colSpan={8} className="mono py-8 text-center text-[11px] text-[#8a918b]">No pipeline runs in this environment.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <p className="mono mt-5 border-t border-[var(--line)] pt-3 text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
          demo data · deployment actions are simulated in this preview
        </p>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-deployment-title"
            onSubmit={startDeployment}
            className="max-h-[min(680px,90vh)] w-full max-w-[520px] overflow-y-auto rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
              <div>
                <p className="mono-label text-[#8a918b]">delivery · manual trigger</p>
                <h2 id="new-deployment-title" className="mt-1 text-[18px] font-medium tracking-[-0.02em] text-[#0c1210]">New deployment</h2>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close dialog" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-[#8a918b] hover:bg-[#efede6] hover:text-[#0c1210]">
                <i className="ri-close-line text-[17px]" />
              </button>
            </div>
            <div className="space-y-4 px-5 py-4">
              <fieldset>
                <legend className="mb-2 text-[11px] font-medium text-[#4c544f]">Service</legend>
                <div className="flex flex-wrap gap-1.5">
                  {serviceOptions.map((option) => (
                    <button key={option} type="button" aria-pressed={service === option} onClick={() => setService(option)} className={`mono cursor-pointer rounded-[3px] border px-2 py-1.5 text-[9px] transition-colors ${service === option ? "border-[#0c1210] bg-[#0c1210] text-white" : "border-[var(--line-strong)] text-[#5d6660] hover:bg-white"}`}>
                      {option}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <fieldset>
                  <legend className="mb-2 text-[11px] font-medium text-[#4c544f]">Environment</legend>
                  <div className="flex gap-1.5" role="group" aria-label="Deployment environment">
                    {["staging", "production"].map((option) => (
                      <button key={option} type="button" aria-pressed={targetEnvironment === option} onClick={() => setTargetEnvironment(option)} className={`mono cursor-pointer rounded-[3px] border px-2 py-1.5 text-[9px] uppercase transition-colors ${targetEnvironment === option ? "border-[#0c1210] bg-[#0c1210] text-white" : "border-[var(--line-strong)] text-[#5d6660] hover:bg-white"}`}>
                        {option}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="block text-[11px] font-medium text-[#4c544f]">
                  Version
                  <input value={version} onChange={(event) => setVersion(event.target.value)} aria-label="Version" required className="field-input mt-2 h-8 w-full rounded-[4px] px-2.5 font-mono text-[11px]" />
                </label>
              </div>
              <fieldset>
                <legend className="mb-2 text-[11px] font-medium text-[#4c544f]">Strategy</legend>
                <div className="flex flex-wrap gap-1.5">
                  {strategies.map((option) => (
                    <button key={option} type="button" aria-pressed={strategy === option} onClick={() => setStrategy(option)} className={`mono cursor-pointer rounded-[3px] border px-2 py-1.5 text-[9px] transition-colors ${strategy === option ? "border-[#0c1210] bg-[#0c1210] text-white" : "border-[var(--line-strong)] text-[#5d6660] hover:bg-white"}`}>
                      {option}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="border-l-2 border-[#96680f] bg-[#f6e3da]/40 px-3 py-2">
                <p className="mono text-[9px] uppercase tracking-[0.1em] text-[#96680f]">
                  {targetEnvironment === "production" ? "approval required" : "no approval required"}
                </p>
                <p className="mt-1 text-[11px] leading-[1.55] text-[#5d6660]">
                  {targetEnvironment === "production"
                    ? "Production deploys wait for a human approval in the inbox. Rollback target is resolved before start."
                    : "Staging deploys run automatically and stream logs to this workspace."}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] px-5 py-3">
              <span className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">demo environment</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">Cancel</button>
                <button type="submit" disabled={!version.trim()} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40">
                  {targetEnvironment === "production" ? "Request approval" : "Start deployment"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
