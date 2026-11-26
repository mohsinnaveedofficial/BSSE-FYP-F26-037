"use client";

import { useEffect, useState } from "react";

const steps = [
  { icon: "ri-alarm-warning-line", time: "14:02:11", title: "SLO breached", sub: "checkout-api · p95 1.9s", tone: "border-[#4a2a1d] bg-[#221410] text-[#e89372]" },
  { icon: "ri-links-line", time: "14:02:26", title: "Context correlated", sub: "3 services · 1 deploy · 2 commits", tone: "border-[#1d3f37] bg-[#10231e] text-[#63b39c]" },
  { icon: "ri-code-s-slash-line", time: "14:03:04", title: "Cause located", sub: "a91f2c4 · retry ceiling removed", tone: "border-[#1d3f37] bg-[#10231e] text-[#63b39c]" },
  { icon: "ri-git-pull-request-line", time: "14:03:41", title: "Patch drafted", sub: "restore cap + backoff guard", tone: "border-[#26332d] bg-[#141d19] text-[#a7b3ac]" },
  { icon: "ri-user-star-line", time: "14:04:02", title: "Awaiting approval", sub: "reviewer · payments-owners", tone: "border-[#3a3a24] bg-[#1c1c12] text-[#c9bd7a]" },
];

export default function IncidentRibbon() {
  const [active, setActive] = useState(2);

  useEffect(() => {
    const t = setInterval(() => setActive((v) => (v + 1) % steps.length), 2600);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="relative">
      <div className="relative border-y border-[#1e2a25] bg-[#0e1613] text-[#e9e6dd]">
        <div className="ink-grid grid-drift absolute inset-0 opacity-40" aria-hidden="true" />
        <div className="ribbon-scan pointer-events-none absolute inset-y-0 left-0 w-[38%]" aria-hidden="true" />
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_120%_at_50%_0%,rgba(47,107,92,0.16),rgba(14,22,19,0))]"
          aria-hidden="true"
        />

        <div className="relative mx-auto w-full px-6 py-7 lg:px-10">
          <div className="hero-fade flex items-center justify-between" style={{ animationDelay: "120ms" }}>
            <div className="flex items-center gap-3">
              <span className="h-2 w-2 rounded-full bg-[#c1441d] pulse-dot" />
              <span className="mono text-[11px] tracking-[0.08em] text-[#9aa79f]">incident / checkout-api</span>
              <span className="mono hidden items-center gap-1.5 text-[9.5px] tracking-[0.12em] text-[#6f7c74] sm:flex">
                <i className="ri-time-line text-[10px]" />
                {steps[active].time}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="mono rounded-[3px] border border-[#4a2a1d] bg-[#2a1710] px-1.5 py-0.5 text-[9.5px] tracking-[0.1em] text-[#e89372]">
                SEV-2
              </span>
              <span className="mono hidden items-center gap-1.5 text-[9.5px] tracking-[0.1em] text-[#7d8a82] sm:flex">
                <span className="h-1 w-1 rounded-full bg-[#63b39c] pulse-dot" />
                replay
              </span>
              <span className="mono text-[9.5px] tabular-nums tracking-[0.1em] text-[#7d8a82]">
                {String(active + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}
              </span>
            </div>
          </div>

          <div className="no-scrollbar mt-7 overflow-x-auto pb-1">
            <div className="relative min-w-[900px]">
              <ol className="relative grid grid-cols-5 gap-5">
                {steps.map((s, i) => {
                  const state = i < active ? "done" : i === active ? "active" : "idle";
                  return (
                    <li key={s.title} className="ribbon-seq" style={{ animationDelay: `${240 + i * 110}ms` }}>
                      <div className="ribbon-node" data-state={state}>
                        <div className="relative flex items-center">
                          <span className={`ribbon-dot flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border ${s.tone}`}>
                            <i className={`${s.icon} text-[11px]`} />
                          </span>
                          {i < steps.length - 1 && (
                            <span
                              className="ribbon-seg absolute left-[26px] right-[-20px] top-1/2 h-px"
                              data-filled={i < active ? "true" : "false"}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="ribbon-body">
                          <p className="mono mt-3.5 text-[9.5px] tracking-[0.12em] text-[#6f7c74]">{s.time}</p>
                          <p className="mt-1 text-[13px] font-medium text-[#e9e6dd]">{s.title}</p>
                          <p className="mono mt-1 text-[10px] leading-[1.6] text-[#93a097]">{s.sub}</p>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>

          <div className="relative mt-6 h-px w-full overflow-hidden bg-[#1e2a25]">
            <div
              className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#c1441d] via-[#63b39c] to-[#63b39c] transition-[width] duration-[1500ms] ease-out"
              aria-hidden="true"
              style={{ width: `${(active / steps.length) * 100}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}