"use client";

import { useEffect, useState } from "react";
import { pullRequests, REMEDIATION_STATUS } from "./remediationData";

const CHECK_ICON = {
  passed: { icon: "ri-check-line", color: "text-[#0f5f4f]", spin: "" },
  running: { icon: "ri-loader-3-line", color: "text-[#96680f]", spin: "animate-spin" },
  failed: { icon: "ri-close-line", color: "text-[#c1441d]", spin: "" },
};

export default function RemediationView() {
  const [prs, setPrs] = useState(pullRequests);
  const [activeId, setActiveId] = useState(pullRequests[0].id);
  const [dialog, setDialog] = useState(null);
  const [changeNote, setChangeNote] = useState("");
  const [notice, setNotice] = useState("");

  const pr = prs.find((p) => p.id === activeId) ?? prs[0];
  const isMerged = pr.status === "merged";
  const hasDecision = pr.status === "approved" || pr.status === "rejected";
  const footNote = {
    merged: "merged · no further action",
    approved: "decision recorded · approved · not merged",
    rejected: "decision recorded · rejected · not merged",
    changes: "merge requires a human reviewer",
    awaiting: "merge requires a human reviewer",
  }[pr.status];

  useEffect(() => {
    if (!dialog) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setDialog(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dialog]);

  const recordDecision = (status, message, note = "") => {
    const previousHumanApproval = pr.checks.find((check) => check.label === "human approval")?.state;
    setPrs((list) =>
      list.map((item) =>
        item.id === pr.id
          ? {
              ...item,
              previousStatus: item.status,
              previousHumanApproval,
              status,
              reviewNote: note,
              checks: item.checks.map((check) =>
                check.label === "human approval"
                  ? { ...check, state: status === "approved" ? "passed" : "failed" }
                  : check
              ),
            }
          : item
      )
    );
    setDialog(null);
    setChangeNote("");
    setNotice(message);
  };

  const requestChanges = (event) => {
    event.preventDefault();
    const note = changeNote.trim();
    if (!note) return;
    recordDecision(
      "rejected",
      `PR #${pr.id} rejected. The reason is saved locally in this demo; no external comment was sent.`,
      note
    );
  };

  const reviseDecision = () => {
    setPrs((list) =>
      list.map((item) => {
        if (item.id !== pr.id) return item;
        return {
          ...item,
          status: item.previousStatus ?? "awaiting",
          previousStatus: undefined,
          previousHumanApproval: undefined,
          reviewNote: "",
          checks: item.checks.map((check) =>
            check.label === "human approval"
              ? { ...check, state: item.previousHumanApproval ?? "running" }
              : check
          ),
        };
      })
    );
  };

  return (
    <div>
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

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {notice && (
          <div role="status" aria-live="polite" className="mb-4 flex items-start justify-between gap-3 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c]">
            <p>{notice}</p>
            <button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")} className="cursor-pointer text-[#285c4c] hover:text-[#0c1210]">
              <i className="ri-close-line text-[14px]" />
            </button>
          </div>
        )}
        <div className="grid gap-5 lg:grid-cols-[312px_minmax(0,1fr)]">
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
                {pr.reviewNote && (
                  <p className="mt-2 rounded-[3px] bg-[#f7f5ef] px-2 py-1.5 text-[10.5px] leading-relaxed text-[#5d6660]">
                    <span className="mono mr-1 text-[8.5px] uppercase tracking-[0.08em] text-[#8a918b]">review note · demo</span>
                    {pr.reviewNote}
                  </p>
                )}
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
                  {hasDecision ? (
                    <button
                      type="button"
                      onClick={reviseDecision}
                      className="cursor-pointer whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-[#f4f2ec]"
                    >
                      Revise decision
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isMerged}
                        onClick={() => {
                          setChangeNote("");
                          setDialog("request");
                        }}
                        className="cursor-pointer whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-[#f4f2ec] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        Request changes
                      </button>
                      <button
                        type="button"
                        disabled={isMerged}
                        onClick={() => setDialog("approve")}
                        className="cursor-pointer whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#0c1210]"
                      >
                        Approve PR
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        <p className="mono mt-3 text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
          Review decisions are simulated locally; no GitHub review or merge is sent.
        </p>
      </div>

      {dialog && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          {dialog === "request" ? (
            <form
              role="dialog"
              aria-modal="true"
              aria-labelledby="change-request-title"
              onSubmit={requestChanges}
              className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
            >
              <div className="border-b border-[var(--line)] px-5 py-4">
                <p className="mono-label text-[#8a918b]">change request</p>
                <h2 id="change-request-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">
                  Request changes on #{pr.id}
                </h2>
              </div>
              <div className="px-5 py-4">
                <label htmlFor="change-request-note" className="mb-1.5 block text-[11px] leading-relaxed text-[#4c544f]">
                  Describe what needs to change. The note will be kept with this demo decision.
                </label>
                <textarea
                  id="change-request-note"
                  value={changeNote}
                  onChange={(event) => setChangeNote(event.target.value)}
                  maxLength={500}
                  placeholder="e.g. add a regression test for the batched path"
                  className="field-input min-h-[96px] w-full resize-y rounded-[4px] px-2.5 py-2 text-[12px]"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
                <button type="button" onClick={() => setDialog(null)} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">
                  Cancel
                </button>
                <button type="submit" disabled={!changeNote.trim()} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40">
                  Send request
                </button>
              </div>
            </form>
          ) : (
            <div role="dialog" aria-modal="true" aria-labelledby="approval-title" className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]">
              <div className="border-b border-[var(--line)] px-5 py-4">
                <p className="mono-label text-[#8a918b]">approval</p>
                <h2 id="approval-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">Approve PR #{pr.id}?</h2>
              </div>
              <p className="px-5 py-4 text-[12px] leading-relaxed text-[#5d6660]">
                Approval records your review on the pull request. This demo does not merge it; the branch stays open for the team.
              </p>
              <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
                <button type="button" onClick={() => setDialog(null)} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => recordDecision("approved", `PR #${pr.id} approved in the demo and left unmerged.`)}
                  className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f]"
                >
                  Confirm approval
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}