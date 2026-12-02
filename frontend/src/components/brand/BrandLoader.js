/**
 * Full-screen loader drawn from the OpsIntel mark: the three logo bars pulse
 * like a signal meter. Shown while the session is being restored so the
 * console never flashes placeholder data.
 */
export default function BrandLoader({ label = "Loading your workspace" }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="brand-loader fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-[var(--paper)]"
    >
      <span className="flex h-12 w-12 items-end justify-center gap-[5px]" aria-hidden="true">
        <span className="brand-loader-bar h-[20px] w-[7px] rounded-[2px] bg-[#0f5f4f]" />
        <span className="brand-loader-bar h-[34px] w-[7px] rounded-[2px] bg-[#0c1210]" />
        <span className="brand-loader-bar h-[46px] w-[7px] rounded-[2px] bg-[#0c1210]" />
      </span>
      <span className="flex items-baseline text-[17px] font-semibold tracking-[-0.02em] text-[#0c1210]">
        Ops<span className="font-normal opacity-70">Intel</span>
      </span>
      <span className="mono text-[10px] uppercase tracking-[0.16em] text-[#8a918b]">{label}</span>
    </div>
  );
}
