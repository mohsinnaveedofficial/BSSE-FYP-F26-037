"use client";

import { EMPTY_VALUE } from "@/lib/format";

export function Mono({ children, className = "" }) {
  return <span className={`font-mono text-[10px] uppercase tracking-[.14em] ${className}`}>{children}</span>;
}

export function PageHeader({ eyebrow, title, description, children = null }) {
  return (
    <div className="border-b border-[#e1ded6] bg-[#fbfaf6] px-4 py-5 sm:px-8 sm:py-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Mono className="text-[#8a908a]">{eyebrow}</Mono>
          <h1 className="mt-2 text-[26px] font-medium tracking-[-0.02em] text-[#111713]">{title}</h1>
          {description && <p className="mt-2 max-w-[66ch] text-[13px] leading-[1.65] text-[#5d6660]">{description}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatTile({ label, value, note }) {
  return (
    <div className="rounded-lg border border-[#e1ded6] bg-[#fbfaf6] p-4">
      <Mono className="text-[#8a908a]">{label}</Mono>
      <p className="mt-2 text-[22px] font-medium leading-none text-[#111713]">{value ?? EMPTY_VALUE}</p>
      {note && <p className="mt-2 text-[11px] text-[#7a817b]">{note}</p>}
    </div>
  );
}

export function Panel({ title, action = null, children }) {
  return (
    <section className="overflow-hidden rounded-lg border border-[#e1ded6] bg-[#fbfaf6]">
      <div className="flex items-center justify-between gap-3 border-b border-[#e8e5dd] px-4 py-3">
        <Mono className="text-[#6e766e]">{title}</Mono>
        {action}
      </div>
      {children}
    </section>
  );
}

export const TH_CLASS = "px-4 py-3 font-mono text-[9px] font-normal uppercase tracking-[.12em] text-[#8a908a]";
export const TD_MONO_CLASS = "px-4 py-3 font-mono text-[10.5px] text-[#6e766e]";

/** Previous and next buttons with a count. Hidden when everything fits on one page. */
export function Pager({ page, perPage, total, onPage, isFetching = false }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (pages <= 1) return null;
  const button = "h-7 rounded border border-[#dcd9d1] px-2.5 font-mono text-[8.5px] uppercase text-[#59615a] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex items-center justify-between gap-3 border-t border-[#e8e5dd] px-4 py-3">
      <Mono className="text-[#8a908a]">
        page {page} of {pages}{isFetching ? " · updating" : ""}
      </Mono>
      <div className="flex gap-2">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

const TONES = {
  good: "border-[#b9d3c8] bg-[#edf4ef] text-[#176454]",
  warn: "border-[#ecd9a6] bg-[#faf3dc] text-[#86621a]",
  bad: "border-[#e5b8aa] bg-[#fbeee9] text-[#8e371d]",
  neutral: "border-[#e2dfd7] bg-[#faf9f5] text-[#6e766e]",
};

export function Badge({ tone = "neutral", children }) {
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[.1em] ${TONES[tone] ?? TONES.neutral}`}>
      {children}
    </span>
  );
}
