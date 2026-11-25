const sources = [
  "GitHub",
  "GitHub Actions",
  "Docker",
  "Prometheus",
  "Loki",
  "OpenTelemetry traces",
  "Feature flags",
  "Service ownership",
];

function Group({ hidden = false }) {
  return (
    <div className="flex shrink-0 items-center" aria-hidden={hidden || undefined}>
      {sources.map((s) => (
        <span key={s} className="mono flex items-center gap-3 pr-9 text-[10.5px] uppercase tracking-[0.14em] text-[#6c756e]">
          <i className="ri-checkbox-blank-circle-fill text-[4px] text-[#c1c5bf]" />
          {s}
        </span>
      ))}
    </div>
  );
}

export default function Marquee() {
  return (
    <div className="border-b border-[var(--line)] bg-[#f4f2ec]">
      <div className="mx-auto flex w-full items-center gap-6 px-6 py-4 lg:px-10">
        <span className="mono-label shrink-0 text-[#8a918b]">reads from</span>
        <div className="marquee relative flex-1 overflow-hidden">
          <div className="marquee-track">
            <Group />
            <Group hidden />
          </div>
        </div>
        <span className="mono-label hidden shrink-0 items-center gap-2 text-[#0f5f4f] sm:flex">
          <i className="ri-lock-2-line text-[11px]" />
          read-first
        </span>
      </div>
    </div>
  );
}