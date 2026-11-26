"use client";

import { useState } from "react";

const items = [
  ["Which systems does OpsIntel connect to?", "OpsIntel reads from GitHub, GitHub Actions, Docker, Prometheus, Loki, and application telemetry via OpenTelemetry. Integrations are read-first; write scope is granted per service and environment when you enable remediation."],
  ["Does the agent change production on its own?", "No. The agent can investigate, correlate, and draft a patch or a rollback plan. Applying a change requires approval from a named reviewer on the owning team. Every request records scope, rollback target, and expiry."],
  ["How does an incident get connected to a commit?", "OpsIntel aligns deployment events, feature flag changes, and repository activity on the incident timeline, then reads the diffs in the suspect window against the failing code path. The result cites the specific commit and explains the mechanism, not just a similarity score."],
  ["Can a proposed fix be tested before production?", "Where your environment supports it, OpsIntel replays the failing traces against a staging target and reports the test output alongside the proposal. If validation isn't available, the proposal is marked as unverified and the approval gate stays strict."],
  ["What happens if a change makes things worse?", "Every proposal declares a known-good revision before it is offered. Recovery can roll back to that revision, and the incident record keeps the full sequence of actions so the next responder can see what was attempted."],
  ["Do we have to move hosting or replace our monitoring?", "No. OpsIntel stays in front of the tools you already run. Your workloads remain in your infrastructure, your code remains in your repository, and your existing alerting keeps working."],
];

export default function Faq() {
  const [open, setOpen] = useState(0);

  return (
    <>
      {items.map(([q, a], i) => {
        const isOpen = open === i;
        return (
          <div key={q} className="stagger-item group border-b border-[var(--line)]">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? -1 : i)}
              className="flex w-full cursor-pointer items-center justify-between gap-6 py-5 text-left"
            >
              <span className="flex items-baseline gap-4">
                <span className="mono text-[10.5px] text-[#b3b8b2]">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-[15px] font-medium text-[#0c1210] transition-colors group-hover:text-[#0f5f4f]">{q}</span>
              </span>
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] transition-all duration-300 ${
                  isOpen ? "rotate-45 bg-[#0c1210] text-[#f4f2ec]" : "text-[#0c1210] group-hover:border-[#0c1210]"
                }`}
              >
                <i className="ri-add-line text-[14px]" />
              </span>
            </button>
            <div className={`grid overflow-hidden transition-all duration-300 ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
              <div className="min-h-0">
                <p className="max-w-3xl pb-6 pl-9 text-[14px] leading-[1.75] text-[#5d6660]">{a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}