"use client";

import { useEffect, useState } from "react";
import {
  rollbackTargets,
  safetyGates,
  lastExecution,
  rollbackHistory,
  RESULT_COLOR,
} from "./rollbacksData";

export default function RollbacksView() {
  const [approved, setApproved] = useState({});
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [reviewed, setReviewed] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!selectedTarget) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setSelectedTarget(null);
        setReviewed(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedTarget]);

  const closeDialog = () => {
    setSelectedTarget(null);
    setReviewed(false);
  };

  const confirmRollback = () => {
    if (!selectedTarget || !reviewed) return;
    const time = new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });
    setApproved((current) => ({ ...current, [selectedTarget.id]: time }));
    setNotice(
      `Rollback approved for ${selectedTarget.service}. Queued to return to ${selectedTarget.to}. Not executed in this demo.`
    );
    closeDialog();
  };

  return (
    <>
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
              your approval required
            </span>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {notice && (
          <div role="status" aria-live="polite" className="mb-4 flex items-start justify-between gap-3 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c]">
            <p>{notice}</p>
            <button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")} className="cursor-pointer text-[#285c4c] hover:text-[#0c1210]">
              <i className="ri-close-line text-[14px]" />
            </button>
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section className="console-panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
              <span className="mono-label text-[#8a918b]">available targets</span>
              <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
                resolved from deployment history
              </span>
            </div>
            <ul>
              {rollbackTargets.map((t) => {
                const approvedAt = approved[t.id];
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
                        {approvedAt ? (
                          <span role="status" className="mono rounded-[3px] border border-[#0f5f4f]/40 bg-[#0f5f4f]/[0.06] px-2.5 py-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#0f5f4f]">
                            approved · {approvedAt} UTC
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTarget(t);
                              setReviewed(false);
                            }}
                            className="mono cursor-pointer whitespace-nowrap rounded-[3px] border border-[var(--line-strong)] px-2.5 py-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#4c544f] transition-colors hover:border-[#0c1210]"
                          >
                            Approve &amp; execute
                          </button>
                        )}
                        <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
                          {t.reason}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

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

      {selectedTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="rollback-approval-title" className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]">
            <div className="border-b border-[var(--line)] px-5 py-4">
              <p className="mono-label text-[#8a918b]">rollback approval</p>
              <h2 id="rollback-approval-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">
                Return {selectedTarget.service} to {selectedTarget.to}?
              </h2>
            </div>
            <div className="space-y-3 px-5 py-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                {[
                  ["Service", selectedTarget.service],
                  ["Current", selectedTarget.from],
                  ["Target", `${selectedTarget.to} · ${selectedTarget.digest}`],
                  ["Environment", selectedTarget.env],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">{label}</dt>
                    <dd className="mono mt-0.5 text-[10.5px] text-[#0c1210]">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="border-t border-[var(--line)] pt-3 text-[11px] leading-[1.55] text-[#5d6660]">
                Approval queues the rollback; the platform still resolves the target and checks migrations before starting.
              </p>
              <label className="flex cursor-pointer items-start gap-2 border-t border-[var(--line)] pt-3 text-[11px] leading-[1.5] text-[#4c544f]">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => setReviewed(event.target.checked)}
                  className="mt-0.5 accent-[#0f5f4f]"
                />
                I reviewed the target and the safety checks for {selectedTarget.service}.
              </label>
              <p className="mono text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
                simulated decision · recorded for this demo session only
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
              <button type="button" onClick={closeDialog} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">
                Cancel
              </button>
              <button
                type="button"
                disabled={!reviewed}
                onClick={confirmRollback}
                className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Confirm rollback
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}