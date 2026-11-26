"use client";

import { useState } from "react";
import { TimelineCard, RootCauseCard, FixCard } from "./Cards";

const stats = [
  ["sources merged", "6"],
  ["evidence cited", "19"],
  ["files touched", "2"],
  ["human approvals", "1"],
];

const tabs = [
  {
    id: "timeline",
    icon: "ri-time-line",
    title: "Correlated timeline",
    sub: "Every signal on one clock",
    text: "Deploys, flags, metrics, logs, and traces are merged into a single ordered record. The agent annotates what changed before the first anomaly.",
  },
  {
    id: "cause",
    icon: "ri-code-s-slash-line",
    title: "Root cause",
    sub: "The change behind the failure",
    text: "The agent reads the diffs in the suspect window against the failing code path and cites the exact commit.",
  },
  {
    id: "fix",
    icon: "ri-shield-check-line",
    title: "Remediation",
    sub: "A reviewed fix, not a blind one",
    text: "A scoped patch is drafted with its rollback target and held at the approval gate until a named reviewer signs off.",
  },
];

function Panel({ id }) {
  const Card = id === "timeline" ? TimelineCard : id === "cause" ? RootCauseCard : FixCard;
  return (
    <div className="panel-in">
      <Card />
    </div>
  );
}

export default function IncidentTabs() {
  const [active, setActive] = useState("timeline");
  const current = tabs.find((t) => t.id === active);

  return (
    <>
      <div>
        <div
          role="tablist"
          aria-label="Incident investigation stages"
          className="flex flex-col divide-y divide-white/10 border-y border-white/10"
        >
          {tabs.map((t) => {
            const on = t.id === active;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                aria-controls={`panel-${t.id}`}
                id={`tab-${t.id}`}
                type="button"
                onClick={() => setActive(t.id)}
                className="group flex cursor-pointer items-center gap-4 py-5 text-left transition-opacity"
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                    on
                      ? "border-[#2f6b5c] bg-[#10231e] text-[#63b39c]"
                      : "border-white/10 text-[#7d8a82] group-hover:text-[#b6c1ba]"
                  }`}
                >
                  <i className={`${t.icon} text-[14px]`} />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-[15px] font-medium transition-colors ${
                      on ? "text-[#f4f2ec]" : "text-[#96a29a] group-hover:text-[#f4f2ec]"
                    }`}
                  >
                    {t.title}
                  </span>
                  {on && <span className="mt-1.5 block text-[12.5px] leading-[1.65] text-[#96a29a]">{t.sub}</span>}
                </span>
                <i
                  className={`ri-arrow-right-up-line text-[15px] transition-all ${
                    on ? "text-[#63b39c] opacity-100" : "opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>
        <p className="mt-6 text-[13.5px] leading-[1.7] text-[#96a29a]">{current.text}</p>
      </div>

      <div role="tabpanel" id={`panel-${active}`} aria-labelledby={`tab-${active}`} className="min-w-0">
        <Panel key={active} id={active} />
        <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-white/10 bg-white/10 sm:grid-cols-4">
          {stats.map(([label, value]) => (
            <div key={label} className="bg-[#0c1210] px-3 py-2.5">
              <p className="mono text-[9px] uppercase tracking-[0.12em] text-[#6f7c74]">{label}</p>
              <p className="mono mt-1 text-[13px] text-[#e9e6dd]">{value}</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}