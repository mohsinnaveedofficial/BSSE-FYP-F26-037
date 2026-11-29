"use client";

import { useState } from "react";
import {
  rollbackTargets,
  safetyGates,
  lastExecution,
  rollbackHistory,
  RESULT_COLOR,
} from "./rollbacksData";

export default function RollbacksView() {
  const [requested, setRequested] = useState({});

  const request = (id) => setRequested((r) => ({ ...r, [id]: true }));

  return (
    <>
      {/* Page header */}
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">control · rollbacks</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                Northwind Labs · production
              </span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Return to the last known good.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Every rollback is resolved against a concrete image and requires a human
              decision. Nothing here executes automatically.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <span className="mono inline-flex items-center gap-1.5 rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9px] uppercase tracking-[0.1em] text-[#5d6660]">
              <i className="ri-lock-2-line text-[10px]" />
              admin approval required
            </span>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {/* Role notice */}
        <div className="mb-4 flex flex-wrap items-center gap-2 border-l-2 border-[#96680f] bg-[#f6e3da]/40 px-3 py-2">
          <i className="ri-information-line text-[13px] text-[#96680f]" />
          <p className="text-[11.5px] leading-relaxed text-[#4c544f]">
            Your role can request a rollback but not approve one. Requests appear in the
            admin inbox.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          {/* Available targets */}
          <section className="console-panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
              <span className="mono-label text-[#8a918b]">available targets</span>
              <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
                resolved from deployment history
              </span>
            </div>
            <ul>
              {rollbackTargets.map((t) => {
                const done = !!requested[t.id];
                return (
                  <li
                    key={t.id}
                    className="border-b border-[var(--line)] px-4 py-3 last:border-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="mono text-[12px] text-[#0c1210]">{t.service}</span>
                          <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#8a918b]">
                            {t.env}
                          </span>
                          <span className="mono rounded-[2px] border border-[var(--line-strong)] px-1 text-[8.5px] uppercase tracking-[0.08em] text-[#5d6660]">
                            {t.tag}
                          </span>
                        </div>
                        <p className="mono mt-1 text-[10.5px] text-[#5d6660]">
                          {t.from}{" "}
                          <i className="ri-arrow-right-line mx-1 text-[10px] text-[#c4c8c2]" />{" "}
                          {t.to}
                          <span className="ml-2 text-[#a8ada7]">{t.digest}</span>
                        </p>
                        <p className="mt-1 max-w-[58ch] text-[11px] leading-[1.6] text-[#6d756f]">
                          {t.note}
                        </p>
                      </div>
                      <div className="flex flex-none flex-col items-end gap-1.5">
                        <button
                          type="button"
                          disabled={done}
                          onClick={() => request(t.id)}
                          className={`mono whitespace-nowrap rounded-[3px] px-2.5 py-1.5 text-[9.5px] uppercase tracking-[0.08em] transition-colors border ${
                            done
                              ? "cursor-default border-[#0f5f4f]/40 bg-[#0f5f4f]/[0.06] text-[#0f5f4f]"
                              : "cursor-pointer border-[var(--line-strong)] text-[#4c544f] hover:border-[#0c1210]"
                          }`}
                        >
                          {done ? "Requested" : "Request rollback"}
                        </button>
                        <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
                          {done ? "sent to admin inbox" : t.reason}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Side column */}
          <aside className="flex flex-col gap-5">
            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">safety gates</span>
              </div>
              <ul className="px-4 py-3">
                {safetyGates.map((g) => (
                  <li
                    key={g}
                    className="flex gap-2 border-b border-[var(--line)] py-1.5 last:border-0"
                  >
                    <i className="ri-checkbox-circle-line mt-[2px] text-[11px] text-[#0f5f4f]" />
                    <span className="text-[11px] leading-[1.6] text-[#4c544f]">{g}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">last execution</span>
              </div>
              <div className="px-4 py-3">
                <p className="mono text-[11px] text-[#0c1210]">{lastExecution.title}</p>
                <p className="mono mt-1 text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">
                  {lastExecution.meta}
                </p>
                <p className="mt-2 text-[11px] leading-[1.6] text-[#6d756f]">
                  {lastExecution.note}
                </p>
              </div>
            </section>
          </aside>
        </div>

        {/* History */}
        <section className="console-panel mt-5 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
            <span className="mono-label text-[#8a918b]">rollback history</span>
            <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
              last 30 days
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table min-w-[760px]">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>From → To</th>
                  <th>Environment</th>
                  <th>Approved by</th>
                  <th>When</th>
                  <th className="text-right">Duration</th>
                  <th className="text-right">Result</th>
                </tr>
              </thead>
              <tbody>
                {rollbackHistory.map((h) => (
                  <tr key={`${h.service}-${h.when}`}>
                    <td className="mono text-[12px] text-[#0c1210]">{h.service}</td>
                    <td className="mono text-[10.5px] text-[#5d6660]">{h.path}</td>
                    <td className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                      {h.env}
                    </td>
                    <td className="mono text-[10.5px] text-[#4c544f]">{h.by}</td>
                    <td className="mono text-[10.5px] text-[#8a918b]">{h.when}</td>
                    <td className="mono text-right text-[10.5px] text-[#5d6660]">
                      {h.duration}
                    </td>
                    <td className="text-right">
                      <span
                        className="mono text-[9px] uppercase tracking-[0.08em]"
                        style={{ color: RESULT_COLOR[h.result] }}
                      >
                        {h.result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}