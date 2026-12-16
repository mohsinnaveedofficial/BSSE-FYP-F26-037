/** Bordered console section with a mono label, an optional right-side aside, and content. */
export function ConsolePanel({ label, aside = null, children }) {
  return (
    <section className="console-panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
        <h2 className="mono-label text-[#8a918b]">{label}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
