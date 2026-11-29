"use client";

import { Fragment, useState } from "react";

const deployments = [
  ["checkout-api", "v2.14.3", "dpl-8841", "production", "canary 25%", "in progress", "#0f5f4f", true, "—", "12 min ago", "r.okafor"],
  ["payments-worker", "v1.9.0", "dpl-8839", "production", "rolling", "succeeded", "#0f5f4f", false, "4m 12s", "38 min ago", "d.osei"],
  ["storefront-web", "v5.2.1", "dpl-8836", "production", "blue/green", "succeeded", "#0f5f4f", false, "2m 41s", "2 hours ago", "j.moreau"],
  ["checkout-api", "v2.14.3-rc1", "dpl-8833", "staging", "canary 50%", "succeeded", "#0f5f4f", false, "3m 08s", "3 hours ago", "r.okafor"],
  ["search-indexer", "v0.8.4", "dpl-8829", "production", "rolling", "succeeded", "#0f5f4f", false, "6m 20s", "6 hours ago", "t.nakamura"],
  ["payments-worker", "v1.8.7", "dpl-8824", "production", "rolling", "rolled back", "#96680f", false, "2m 55s", "yesterday", "m.lindqvist"],
  ["internal-admin", "v3.1.0", "dpl-8821", "production", "manual gate", "succeeded", "#0f5f4f", false, "1m 44s", "2 days ago", "j.moreau"],
  ["storefront-web", "pr-412", "dpl-8818", "preview", "ephemeral", "failed", "#c1441d", false, "1m 06s", "2 days ago", "a.ibrahim"],
];

const bars = [
  [14.8462, 0], [17.4615, 0], [13.5385, 0], [18.7692, 0], [21.3846, 1], [16.1538, 0], [12.2308, 0],
  [20.0769, 0], [17.4615, 0], [22.6923, 1], [18.7692, 0], [14.8462, 0], [24, 1], [16.1538, 0],
];

const envs = ["all", "production", "staging", "preview"];

export default function DeploymentsView() {
  const [tab, setTab] = useState("deployments");
  const [env, setEnv] = useState("all");
  const [open, setOpen] = useState(null);

  const rows = deployments.filter((d) => env === "all" || d[3] === env);

  const tabBtn = (key, label, count) => (
    <button
      type="button"
      onClick={() => setTab(key)}
      className={`mono cursor-pointer whitespace-nowrap border-b-2 pb-1.5 text-[10px] uppercase tracking-[0.13em] transition-colors ${
        tab === key ? "border-[#0f5f4f] text-[#0c1210]" : "border-transparent text-[#8a918b] hover:text-[#0c1210]"
      }`}
    >
      {label}
      <span className="ml-1.5 text-[9px] text-[#b3b8b2]">{count}</span>
    </button>
  );

  return (
    <div className="px-4 py-5 lg:px-8 lg:py-6">
      <div className="mb-5 flex flex-col gap-4 border-b border-[var(--line)] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-end gap-6">
          <div className="flex gap-5">
            {tabBtn("deployments", "Deployments", 8)}
            {tabBtn("pipelines", "Pipeline runs", 6)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="hidden items-end gap-[3px] sm:flex" aria-hidden="true">
            {bars.map(([h, hi], i) => (
              <span
                key={i}
                className="w-[5px] rounded-[1px]"
                style={{ height: h, backgroundColor: hi ? "rgba(15, 95, 79, 0.75)" : "rgba(12, 18, 16, 0.16)" }}
              />
            ))}
            <span className="mono ml-2 self-end text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">14d</span>
          </div>
          <div className="tb-seg" role="group" aria-label="Filter by environment">
            {envs.map((e) => (
              <button key={e} type="button" data-on={env === e} onClick={() => setEnv(e)} className="cursor-pointer whitespace-nowrap">
                {e}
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
                <th>Service · version</th>
                <th>Env</th>
                <th>Strategy</th>
                <th>Status</th>
                <th className="text-right">Duration</th>
                <th className="text-right">Started</th>
                <th>Author</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([svc, ver, id, e, strategy, status, color, live, dur, started, author]) => {
                const isOpen = open === id;
                return (
                  <Fragment key={id}>
                    <tr data-click="true" onClick={() => setOpen(isOpen ? null : id)}>
                      <td className="text-center">
                        <i className={`ri-arrow-right-s-line inline-block text-[12px] text-[#a8ada7] transition-transform ${isOpen ? "rotate-90" : ""}`} />
                      </td>
                      <td>
                        <span className="mono text-[12px] text-[#0c1210]">{svc}</span>
                        <span className="mono ml-2 text-[10.5px] text-[#5d6660]">{ver}</span>
                        <span className="mono ml-2 text-[9px] text-[#b3b8b2]">{id}</span>
                      </td>
                      <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#8a918b]">{e}</td>
                      <td className="mono text-[10.5px] text-[#5d6660]">{strategy}</td>
                      <td>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
                          <span className={`dotm ${live ? "pulse-dot" : ""}`} style={{ backgroundColor: color }} />
                          {status}
                        </span>
                      </td>
                      <td className="mono text-right text-[11px] text-[#5d6660]">{dur}</td>
                      <td className="mono text-right text-[11px] text-[#8a918b]">{started}</td>
                      <td className="mono text-[10.5px] text-[#8a918b]">{author}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td />
                        <td colSpan={7} className="bg-[#f4f2ec]">
                          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 py-1 sm:grid-cols-4">
                            {[
                              ["deployment", id],
                              ["version", ver],
                              ["environment", e],
                              ["strategy", strategy],
                            ].map(([k, v]) => (
                              <div key={k}>
                                <dt className="mono text-[8.5px] uppercase tracking-[0.14em] text-[#8a918b]">{k}</dt>
                                <dd className="mono mt-0.5 text-[11px] text-[#0c1210]">{v}</dd>
                              </div>
                            ))}
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="mono py-8 text-center text-[11px] text-[#8a918b]">No deployments in this environment.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mono py-8 text-center text-[11px] text-[#8a918b]">Pipeline runs view not added yet.</p>
      )}

      <p className="mono mt-5 border-t border-[var(--line)] pt-3 text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
        demo data · deployment actions are simulated in this preview
      </p>
    </div>
  );
}