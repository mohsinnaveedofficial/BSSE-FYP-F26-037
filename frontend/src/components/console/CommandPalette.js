"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { allNavItems } from "./nav";

export default function CommandPalette({ open, onClose }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);

  const results = allNavItems.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => {
    if (open) {
      setQ("");
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  if (!open) return null;

  const go = (href) => {
    onClose();
    router.push(href);
  };

  const onKey = (e) => {
    if (e.key === "Escape") onClose();
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((v) => Math.min(v + 1, results.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setIdx((v) => Math.max(v - 1, 0)); }
    if (e.key === "Enter" && results[idx]) go(results[idx].href);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[14vh]" role="dialog" aria-modal="true" aria-label="Jump to">
      <div className="absolute inset-0 bg-[#0c1210]/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-[520px] overflow-hidden rounded-lg border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_30px_80px_-30px_rgba(12,18,16,0.6)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-4">
          <i className="ri-search-line text-[14px] text-[#8a918b]" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => { setQ(e.target.value); setIdx(0); }}
            onKeyDown={onKey}
            placeholder="Jump to…"
            className="h-12 w-full bg-transparent text-[13.5px] text-[#0c1210] outline-none placeholder:text-[#9aa19b]"
          />
          <kbd className="mono rounded-[3px] border border-[var(--line)] px-1 text-[9px] text-[#8a918b]">esc</kbd>
        </div>
        <ul className="max-h-[320px] overflow-y-auto py-1.5">
          {results.length === 0 && <li className="px-4 py-3 text-[12.5px] text-[#8a918b]">No matches</li>}
          {results.map((r, i) => (
            <li key={r.href}>
              <button
                type="button"
                onMouseEnter={() => setIdx(i)}
                onClick={() => go(r.href)}
                className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2 text-left text-[13px] text-[#0c1210] ${i === idx ? "bg-white" : ""}`}
              >
                <i className={`${r.icon} text-[15px] text-[#6d756f]`} />
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}