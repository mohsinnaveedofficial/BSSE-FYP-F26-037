"use client";

import { useState } from "react";
import { pullRequests, REMEDIATION_STATUS } from "./remediationData";

const CHECK_ICON = {
  passed: { icon: "ri-check-line", color: "text-[#0f5f4f]", spin: "" },
  running: { icon: "ri-loader-3-line", color: "text-[#96680f]", spin: "animate-spin" },
  failed: { icon: "ri-close-line", color: "text-[#c1441d]", spin: "" },
};

export default function RemediationView() {
  const [prs, setPrs] = useState(pullRequests);
  const [activeId, setActiveId] = useState(pullRequests[0].id);

  const pr = prs.find((p) => p.id === activeId) ?? prs[0];
  const isMerged = pr.status === "merged";
  const footNote = {
    merged: "merged · no further action",
    approved: "approved · merge path is open",
    changes: "changes requested · waiting for a new commit",
    awaiting: "merge requires a human reviewer",
  }[pr.status];

  const setStatus = (status) =>
    setPrs((list) =>
      list.map((p) => {
        if (p.id !== pr.id) return p;
        const approved = status === "approved";
        return {
          ...p,
          status,
          checks: p.checks.map((c) =>
            c.label === "human approval"
              ? { ...c, state: approved ? "passed" : "failed" }
              : c
          ),
        };
      })
    );

  return (
    <div>
      {/* Page header */}
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">remediation</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                {prs.length} proposals
              </span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Proposed fixes, held for review.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              OpsIntel writes the diff and validates it in a sandbox. Approval opens
              the merge path — it never merges for you.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <span className="mono rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9px] uppercase tracking-[0.1em] text-[#5d6660]">
              auto-merge disabled
            </span>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="grid gap-5 lg:grid-cols-[312px_minmax(0,1fr)]">
          {/* PR queue */}
          <aside>
            <p className="mono-label mb-2 text-[#8a918b]">pull request queue</p>
            <ul className="overflow-hidden rounded-[6px] border border-[var(--line)]">
              {prs.map((p) => {
                const on = p.id === pr.id;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(p.id)}
                      aria-current={on ? "true" : undefined}
                      className={`w-full cursor-pointer border-b border-[var(--line)] px-3.5 py-3 text-left transition-colors last:border-0 ${
                        on ? "bg-[#0c1210]" : "bg-[#fbf9f4] hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`mono text-[10px] ${
                            on ? "text-[#8fc9b6]" : "text-[#8a918b]"
                          }`}
                        >
                          #{p.id}
                        </span>
                        <span
                          className={`ml-auto mono text-[8.5px] uppercase tracking-[0.1em] ${
                            on ? "text-[#9aa49e]" : "text-[#a8ada7]"
                          }`}
                        >
                          {REMEDIATION_STATUS[p.status]}
                        </span>
                      </div>
                      <p
                        className={`mono mt-1 text-[11.5px] ${
                          on ? "text-[#f4f2ec]" : "text-[#0c1210]"
                        }`}
                      >
                        {p.repo}
                      </p>
                      <p
                        className={`mt-1 line-clamp-2 text-[11px] leading-[1.5] ${
                          on ? "text-[#9aa49e]" : "text-[#6d756f]"
                        }`}
                      >
                        {p.title}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* PR detail */}
          <div className="min-w-0">
            <div className="console-panel overflow-hidden">
              <div className="border-b border-[var(--line)] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono rounded-[2px] bg-[#f4f2ec] px-1 py-px text-[9.5px] text-[#5d6660]">
                    #{pr.id}
                  </span>
                  <span className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                    {pr.incident} · {pr.author}
                  </span>
                  <span className="mono ml-auto text-[9.5px] text-[#a8ada7]">
                    {pr.stats}
                  </span>
                </div>
                <h2 className="mt-2 text-[14px] font-medium leading-snug tracking-[-0.01em] text-[#0c1210]">
                  {pr.title}
                </h2>
                <p className="mono mt-1 text-[9.5px] text-[#a8ada7]">{pr.branch}</p>
                <p className="mt-2 max-w-[70ch] text-[12px] leading-[1.65] text-[#5d6660]">
                  {pr.summary}
                </p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
                  {pr.checks.map((c) => {
                    const ic = CHECK_ICON[c.state];
                    return (
                      <span
                        key={c.label}
                        className="mono flex items-center gap-1.5 text-[9px] uppercase tracking-[0.08em] text-[#5d6660]"
                      >
                        <i
                          className={`${ic.icon} text-[13px] ${ic.spin} ${ic.color}`}
                          aria-label={c.state}
                        />
                        {c.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-0 border-b border-[var(--line)] sm:grid-cols-2 lg:grid-cols-3">
                {pr.validation.map((v) => (
                  <div
                    key={v.label}
                    className="border-b border-[var(--line)] px-4 py-2.5 last:border-0 sm:border-r"
                  >
                    <p className="mono text-[8.5px] uppercase tracking-[0.12em] text-[#a8ada7]">
                      {v.label}
                    </p>
                    <p
                      className="mono mt-1 text-[11px]"
                      style={{ color: "rgb(15, 95, 79)" }}
                    >
                      {v.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="px-3 py-3">
                <pre className="code-pane p-0">
                  <code>
                    {pr.diff.map((line, i) => (
                      <span
                        key={i}
                        className={`block px-3 py-[1px] ${
                          line.t === "ctx" ? "" : `diff-${line.t}`
                        }`}
                      >
                        <span className="mr-3 inline-block w-3 select-none text-right text-[#3f4b45]">
                          {i + 1}
                        </span>
                        {line.s}
                      </span>
                    ))}
                  </code>
                </pre>
              </div>

              <div className="flex flex-col gap-2 border-t border-[var(--line)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="mono text-[8.5px] uppercase leading-relaxed tracking-[0.08em] text-[#a8ada7]">
                  {footNote}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isMerged || pr.status === "changes"}
                    onClick={() => setStatus("changes")}
                    className="cursor-pointer whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-[#f4f2ec] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    Request changes
                  </button>
                  <button
                    type="button"
                    disabled={isMerged || pr.status === "approved"}
                    onClick={() => setStatus("approved")}
                    className="cursor-pointer whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#0c1210]"
                  >
                    Approve PR
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}