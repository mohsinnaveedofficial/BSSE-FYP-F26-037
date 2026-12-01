"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  inboxItems,
  INBOX_FILTERS,
  TYPE_META,
} from "./inboxItems";

export default function InboxView() {
  const [filter, setFilter] = useState("all");
  const [activeId, setActiveId] = useState(inboxItems[0].id);
  const [decisions, setDecisions] = useState({});
  const [dialog, setDialog] = useState(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");

  const visible = inboxItems.filter((i) => filter === "all" || i.type === filter);
  const item = visible.find((i) => i.id === activeId) ?? visible[0];
  const decision = item ? decisions[item.id] : null;
  const openCount = inboxItems.filter((i) => !decisions[i.id]).length;

  useEffect(() => {
    if (!dialog) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setDialog(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dialog]);

  const closeDialog = () => {
    setDialog(null);
    setReason("");
  };

  const recordDecision = (status, decisionReason = "") => {
    if (!item || decisions[item.id]) return;
    setDecisions((current) => ({
      ...current,
      [item.id]: { status, reason: decisionReason },
    }));
    setNotice(
      `${item.id.toUpperCase()} ${status} in this demo. No external action was taken.`
    );
    closeDialog();
  };

  const reviseDecision = () => {
    if (!item || !decision) return;
    setDecisions((current) => ({ ...current, [item.id]: null }));
    setNotice(
      `${item.id.toUpperCase()} is pending again. The decision was only recorded in this demo.`
    );
  };

  const rejectItem = (event) => {
    event.preventDefault();
    const trimmedReason = reason.trim();
    if (!trimmedReason) return;
    recordDecision("rejected", trimmedReason);
  };

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">inbox · approvals</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                {openCount} open
              </span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Decisions waiting on a person.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Approvals routed to this workspace. OpsIntel prepares the change and the
              evidence; a human still decides.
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
          <div
            role="status"
            aria-live="polite"
            className="mb-4 flex items-start justify-between gap-3 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c]"
          >
            <p>{notice}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
              className="cursor-pointer text-[#285c4c] hover:text-[#0c1210]"
            >
              <i className="ri-close-line text-[14px]" />
            </button>
          </div>
        )}

        <div
          className="mb-4 tb-seg max-w-full overflow-x-auto"
          role="group"
          aria-label="Approval filter"
        >
          {INBOX_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              data-on={filter === f.key ? "true" : "false"}
              onClick={() => setFilter(f.key)}
              className="cursor-pointer whitespace-nowrap"
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
          <ul className="overflow-hidden rounded-[6px] border border-[var(--line)] lg:self-start">
            {visible.map((i) => {
              const on = item && i.id === item.id;
              const meta = TYPE_META[i.type];
              const itemDecision = decisions[i.id];
              return (
                <li key={i.id}>
                  <button
                    type="button"
                    onClick={() => setActiveId(i.id)}
                    aria-current={on ? "true" : undefined}
                    className={`w-full cursor-pointer border-b border-[var(--line)] px-3.5 py-3 text-left transition-colors last:border-0 ${
                      on ? "bg-[#0c1210]" : "bg-[#fbf9f4] hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <i
                        className={`${meta.icon} text-[12px] ${
                          on ? "text-[#8fc9b6]" : "text-[#8a918b]"
                        }`}
                      />
                      <span
                        className={`mono text-[8.5px] uppercase tracking-[0.1em] ${
                          on ? "text-[#9aa49e]" : "text-[#a8ada7]"
                        }`}
                      >
                        {meta.label}
                      </span>
                      <span
                        className={`mono ml-auto text-[8.5px] uppercase tracking-[0.08em] ${
                          itemDecision
                            ? itemDecision.status === "approved"
                              ? "text-[#8fc9b6]"
                              : "text-[#e6a58d]"
                            : on
                              ? "text-[#7d8a84]"
                              : "text-[#c4c8c2]"
                        }`}
                      >
                        {itemDecision ? itemDecision.status : i.age}
                      </span>
                    </div>
                    <p
                      className={`mt-1.5 line-clamp-2 text-[11.5px] leading-[1.5] ${
                        on ? "text-[#f4f2ec]" : "text-[#0c1210]"
                      }`}
                    >
                      {i.title}
                    </p>
                    <p
                      className={`mono mt-1 truncate text-[9px] uppercase tracking-[0.06em] ${
                        on ? "text-[#7d8a84]" : "text-[#a8ada7]"
                      }`}
                    >
                      {i.sub}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>

          {item && (
            <section id={`record-${item.id}`} className="console-panel min-w-0 overflow-hidden">
              <div className="border-b border-[var(--line)] px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono flex items-center gap-1.5 text-[9px] uppercase tracking-[0.1em] text-[#8a918b]">
                    <i className={`${TYPE_META[item.type].icon} text-[11px]`} />
                    {item.id}
                  </span>
                  {decision && (
                    <span
                      className={`mono rounded-[2px] border px-1.5 py-0.5 text-[8.5px] uppercase tracking-[0.08em] ${
                        decision.status === "approved"
                          ? "border-[#0f5f4f]/30 bg-[#0f5f4f]/[0.06] text-[#0f5f4f]"
                          : "border-[#c1441d]/30 bg-[#c1441d]/[0.05] text-[#a33c1c]"
                      }`}
                    >
                      {decision.status}
                    </span>
                  )}
                  <span className="mono ml-auto text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
                    requested by {item.requestedBy} · {item.age} ago
                  </span>
                </div>
                <h2 className="mt-2 max-w-[48ch] text-[15px] font-medium leading-snug tracking-[-0.01em] text-[#0c1210]">
                  {item.title}
                </h2>
                <p className="mono mt-1 text-[10px] text-[#8a918b]">{item.sub}</p>
              </div>

              <div className="grid gap-0 border-b border-[var(--line)] sm:grid-cols-3">
                {item.facts.map((f) => (
                  <div
                    key={f.label}
                    className="border-b border-[var(--line)] px-4 py-2.5 last:border-0 sm:border-b-0 sm:border-r sm:last:border-r-0"
                  >
                    <p className="mono text-[8.5px] uppercase tracking-[0.12em] text-[#a8ada7]">
                      {f.label}
                    </p>
                    <p className="mono mt-1 text-[10.5px] text-[#0c1210]">{f.value}</p>
                  </div>
                ))}
              </div>

              <div className="px-4 py-3.5">
                <p className="mono-label mb-2 text-[#8a918b]">evidence</p>
                <ul className="space-y-1.5">
                  {item.evidence.map((e) => (
                    <li key={e} className="flex gap-2">
                      <i className="ri-check-line mt-[2px] text-[12px] text-[#0f5f4f]" />
                      <span className="text-[11.5px] leading-[1.6] text-[#4c544f]">{e}</span>
                    </li>
                  ))}
                </ul>
                {item.href && (
                  <Link
                    href={item.href}
                    className="mono mt-3 inline-flex cursor-pointer items-center gap-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#0f5f4f] hover:underline"
                  >
                    open full record
                    <i className="ri-arrow-right-up-line text-[11px]" />
                  </Link>
                )}
              </div>

              <div className="border-t border-[var(--line)] px-4 py-3">
                {decision ? (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="max-w-[52ch]">
                      <p className="mono text-[8.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                        decision recorded · {decision.status} · simulated
                      </p>
                      {decision.reason && (
                        <p className="mt-1 text-[11px] leading-[1.55] text-[#4c544f]">
                          Reason: {decision.reason}
                        </p>
                      )}
                      <p className="mt-1 text-[10px] leading-[1.5] text-[#8a918b]">
                        This decision is local to the demo; it does not merge, execute,
                        promote, or grant access.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={reviseDecision}
                      className="whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-[#f4f2ec]"
                    >
                      Revise decision
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="mono max-w-[46ch] text-[8.5px] uppercase leading-relaxed tracking-[0.08em] text-[#a8ada7]">
                      approval never merges or executes on its own · simulated decision
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReason("");
                          setDialog("reject");
                        }}
                        className="whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-[#f4f2ec]"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialog("approve")}
                        className="whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] text-white transition-colors hover:bg-[#0f5f4f]"
                      >
                        Approve
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {dialog && item && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          {dialog === "reject" ? (
            <form
              role="dialog"
              aria-modal="true"
              aria-labelledby="inbox-decision-title"
              onSubmit={rejectItem}
              className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
            >
              <div className="border-b border-[var(--line)] px-5 py-4">
                <p className="mono-label text-[#8a918b]">reject · {item.id}</p>
                <h2 id="inbox-decision-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">
                  {item.title}
                </h2>
              </div>
              <div className="px-5 py-4">
                <label htmlFor="inbox-rejection-reason" className="mb-1.5 block text-[11px] text-[#4c544f]">
                  Reason for the requester
                </label>
                <textarea
                  id="inbox-rejection-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  placeholder="Add a reason for this decision"
                  className="field-input min-h-[96px] w-full resize-y rounded-[4px] px-2.5 py-2 text-[12px]"
                />
                <div className="mt-1 flex justify-between text-[9px] text-[#8a918b]">
                  <span>Saved locally in this demo only; nothing is sent.</span>
                  <span>{reason.length}/500</span>
                </div>
                <p className="mono mt-3 text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
                  simulated decision · audit-shaped
                </p>
              </div>
              <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
                <button
                  type="button"
                  onClick={closeDialog}
                  className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!reason.trim()}
                  className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Confirm rejection
                </button>
              </div>
            </form>
          ) : (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="inbox-decision-title"
              className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
            >
              <div className="border-b border-[var(--line)] px-5 py-4">
                <p className="mono-label text-[#8a918b]">approve · {item.id}</p>
                <h2 id="inbox-decision-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">
                  {item.title}
                </h2>
              </div>
              <div className="space-y-3 px-5 py-4">
                <p className="text-[12px] leading-relaxed text-[#5d6660]">
                  The decision is recorded on this page only. It will not merge a pull
                  request, execute a rollback, promote a deployment, or grant access.
                </p>
                <p className="mono border-t border-[var(--line)] pt-3 text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
                  simulated decision · audit-shaped
                </p>
              </div>
              <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
                <button
                  type="button"
                  onClick={closeDialog}
                  className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => recordDecision("approved")}
                  className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f]"
                >
                  Confirm approval
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
