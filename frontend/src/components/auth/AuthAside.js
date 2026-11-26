import Logo from "../landing/Logo";
import Link from "next/link";

const defaultHighlights = [
  ["One timeline", "Deploys, logs, traces, and commits aligned on a single incident clock."],
  ["Cited reasoning", "Every root cause points back to the evidence it came from."],
  ["Human approval", "No production write executes without a named reviewer."],
];

const ledger = [
  ["02:41:08", "web@4c1e2f", "detected", 420],
  ["02:41:26", "p99 +38%", "explained", 620],
  ["02:41:41", "patch #284", "awaiting approval", 820],
];

export default function AuthAside({ highlights = defaultHighlights }) {
  return (
    <aside className="relative flex flex-col overflow-hidden bg-[#0b110f] px-6 py-7 text-[#f4f2ec] lg:min-h-screen lg:justify-between lg:px-12 lg:py-10">
      <div className="ink-grid grid-drift absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="auth-glow absolute inset-0" aria-hidden="true" />
      <span className="auth-mark auth-mark--tl hidden lg:block" aria-hidden="true" />
      <span className="auth-mark auth-mark--tr hidden lg:block" aria-hidden="true" />
      <span className="auth-mark auth-mark--bl hidden lg:block" aria-hidden="true" />
      <span className="auth-mark auth-mark--br hidden lg:block" aria-hidden="true" />

      <div className="relative flex items-center justify-between">
        <Logo dark />
        <Link href="/" className="mono-label cursor-pointer text-[#8b978f] transition-colors hover:text-[#f4f2ec]">
          back to site
        </Link>
      </div>

      <div className="relative mt-12 lg:mt-0">
        <p className="mono-label flex items-center gap-2.5 text-[#7d8a82]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#63b39c] pulse-dot" />
          opsintel workspace
        </p>
        <h2 className="display mt-6 text-[clamp(1.9rem,2.55vw,2.85rem)] leading-[1.08] text-[#f4f2ec]">
          <span className="auth-line"><span>Detect with intelligence.</span></span>
          <span className="auth-line"><span>Recover with <em className="italic text-[#8fc6b4]">control</em>.</span></span>
        </h2>

        <div className="auth-ledger mt-8 rounded-md border border-[rgba(244,242,236,0.14)] bg-[rgba(244,242,236,0.035)]">
          <div className="flex items-center justify-between border-b border-[rgba(244,242,236,0.12)] px-4 py-2.5">
            <p className="mono text-[9.5px] uppercase tracking-[0.16em] text-[#7d8a82]">incident replay</p>
            <p className="mono flex items-center gap-1.5 text-[9.5px] uppercase tracking-[0.14em] text-[#63b39c]">
              <span className="h-1 w-1 rounded-full bg-[#63b39c] pulse-dot" />
              live
            </p>
          </div>
          {ledger.map(([time, name, status, delay]) => (
            <div
              key={time}
              className="auth-ledger-row flex items-center gap-3 border-b border-[rgba(244,242,236,0.08)] px-4 py-2.5"
              style={{ animationDelay: `${delay}ms` }}
            >
              <span className="mono text-[10px] text-[#6b7871]">{time}</span>
              <span className="mono min-w-0 flex-1 truncate text-[11px] text-[#d8d5cc]">{name}</span>
              <span className="mono whitespace-nowrap text-[9.5px] uppercase tracking-[0.1em] text-[#8fc6b4]">{status}</span>
            </div>
          ))}
          <div className="px-4 py-3">
            <div className="h-px w-full overflow-hidden bg-[rgba(244,242,236,0.1)]">
              <span className="auth-track block h-px w-full bg-[linear-gradient(90deg,rgba(99,179,156,0.95),rgba(99,179,156,0.08))]" />
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="mono text-[9px] uppercase tracking-[0.14em] text-[#5f6f67]">read-only connection</span>
              <span className="mono text-[9px] uppercase tracking-[0.14em] text-[#5f6f67]">no writes</span>
            </div>
          </div>
        </div>
      </div>

      <div className="relative mt-10 hidden lg:block">
        <ul className="border-t border-[rgba(244,242,236,0.12)]">
          {highlights.map(([title, text], i) => (
            <li key={title} className="auth-highlight flex gap-4 border-b border-[rgba(244,242,236,0.12)] py-3.5">
              <span className="mono mt-0.5 w-5 shrink-0 text-[10px] text-[#5f6f67]">{String(i + 1).padStart(2, "0")}</span>
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[#e9e6dd]">{title}</p>
                <p className="mt-0.5 text-[11.5px] leading-[1.6] text-[#93a098]">{text}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mono mt-5 text-[9.5px] uppercase tracking-[0.14em] text-[#5f6f67]">
          Preview environment · authentication sandbox
        </p>
      </div>
    </aside>
  );
}