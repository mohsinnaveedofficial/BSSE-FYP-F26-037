"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const kickers = ["the AI operations layer", "context, not guesswork", "from signal to fix"];
const barHeights = [9, 16, 7, 21, 12, 24, 8, 18, 11, 22, 9, 14, 19, 7, 23, 12];

export default function Hero({ children }) {
  const ref = useRef(null);
  const [k, setK] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setK((v) => (v + 1) % kickers.length), 2800);
    return () => clearInterval(t);
  }, []);

  const onMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  };

  return (
    <section ref={ref} onMouseMove={onMove} className="relative overflow-hidden border-b border-[var(--line)]">
      <div className="paper-grid absolute inset-0 opacity-60" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_65%_55%_at_50%_18%,rgba(251,249,244,0.92),rgba(244,242,236,0.55))]"
        aria-hidden="true"
      />
      <div className="hero-glow pointer-events-none absolute inset-0" aria-hidden="true" />

      <div className="relative mx-auto w-full px-6 pt-8 lg:px-10 lg:pt-10">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--line)] pb-4">
          <span className="mono-label flex items-center gap-2.5 text-[#8a918b]">
            <i className="ri-command-line text-[12px] text-[#0f5f4f]" />
            operations intelligence
          </span>
          <span className="mono-label hidden text-[#8f958f] lg:block">detect · explain · approve · recover</span>
          <span className="mono-label flex items-center gap-2 text-[#6c756e]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f] pulse-dot" />
            v1 · public beta
          </span>
        </div>

        <div className="relative mx-auto max-w-[1080px] pb-14 pt-14 text-center lg:pb-20 lg:pt-20">
          <span className="hero-tick hero-tick--tl" aria-hidden="true" />
          <span className="hero-tick hero-tick--tr" aria-hidden="true" />
          <span className="hero-tick hero-tick--bl" aria-hidden="true" />
          <span className="hero-tick hero-tick--br" aria-hidden="true" />

          <div className="hero-fade flex items-center justify-center gap-3 text-[#0f5f4f]" style={{ animationDelay: "80ms" }}>
            <span className="hero-rule" />
            <span className="kicker-viewport">
              {kickers.map((t, i) => (
                <span key={t} className="kicker-item mono-label" data-active={i === k} aria-hidden={i !== k}>
                  {t}
                </span>
              ))}
            </span>
            <span className="hero-rule" />
          </div>

          <h1 className="display te mt-7 text-[clamp(2.7rem,7.2vw,5.9rem)] leading-[0.94] tracking-[-0.03em] text-[#0c1210]">
            <span className="hero-mask">
              <span className="hero-rise" style={{ animationDelay: "140ms" }}>Ship with confidence.</span>
            </span>
            <span className="hero-mask">
              <span className="hero-rise italic text-[#0f5f4f]" style={{ animationDelay: "260ms" }}>Recover with control.</span>
              <span className="hero-swipe" aria-hidden="true" />
            </span>
          </h1>

          <p className="hero-fade mx-auto mt-8 max-w-[37rem] text-[16.5px] leading-[1.7] text-[#4c544f]" style={{ animationDelay: "400ms" }}>
            OpsIntel reads your repositories, pipelines, and telemetry as one system — then investigates what broke, names the change responsible, and prepares the fix for a person to approve.
          </p>

          <div className="hero-fade mt-9 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: "480ms" }}>
            <Link
              href="/auth/signup"
              className="group inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-[#0c1210] px-6 py-3.5 text-[14px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
            >
              Start free
              <i className="ri-arrow-right-line text-[15px] transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/platform"
              className="group inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border border-[var(--line-strong)] px-6 py-3.5 text-[14px] font-medium text-[#0c1210] transition-colors hover:border-[#0c1210]"
            >
              <i className="ri-arrow-down-line text-[15px] transition-transform group-hover:translate-y-0.5" />
              See how it works
            </Link>
          </div>

          <div className="hero-fade mt-10" style={{ animationDelay: "560ms" }}>
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
              {[
                ["6", "signal sources"],
                ["1", "incident record"],
                ["0", "unapproved writes"],
              ].map(([n, l]) => (
                <span key={l} className="flex items-baseline gap-2">
                  <span className="mono text-[12px] tabular-nums text-[#0c1210]">{n}</span>
                  <span className="mono-label text-[#8a918b]">{l}</span>
                </span>
              ))}
            </div>
          </div>

          <div
            className="hero-fade mt-9 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 border-t border-[var(--line)] pt-7"
            style={{ animationDelay: "640ms" }}
          >
            <span className="mono-label text-[#8a918b]">signals in</span>
            <span className="flex h-6 items-end gap-[3px]" aria-hidden="true">
              {barHeights.map((h, i) => (
                <span
                  key={i}
                  className="signal-bar w-[3px] rounded-full bg-[#0f5f4f]/40"
                  style={{ height: `${h}px`, animationDelay: `${i * 110}ms` }}
                />
              ))}
            </span>
            <span className="mono-label flex items-center gap-1.5 text-[#0f5f4f]">
              <i className="ri-checkbox-blank-circle-fill text-[4px]" />
              6 sources connected
            </span>
          </div>
        </div>
      </div>

      {children}
    </section>
  );
}