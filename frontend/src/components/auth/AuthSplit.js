import AuthAside from "./AuthAside";

export default function AuthSplit({ eyebrow, title, lead, highlights, children }) {
  return (
    <div className="relative min-h-screen w-full bg-[var(--paper)] lg:grid lg:grid-cols-[0.95fr_1.05fr]">
      <AuthAside highlights={highlights} />

      <main className="relative flex min-h-screen flex-col bg-[var(--paper)]">
        <div className="flex h-[64px] shrink-0 items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
          <p className="mono-label text-[#8a918b]">account access</p>
          <p className="mono flex items-center gap-2 text-[9.5px] uppercase tracking-[0.14em] text-[#8a918b]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f]/50 pulse-dot" />
            preview build
          </p>
        </div>

        <div className="flex flex-1 items-center px-6 py-14 lg:px-12 lg:py-16">
          <div className="mx-auto w-full max-w-[440px]">
            <p className="mono-label flex items-center gap-3 text-[#8a918b]">
              <span className="hero-rule" aria-hidden="true" />
              {eyebrow}
            </p>
            <h1 className="display mt-4 text-[clamp(1.95rem,3.1vw,2.55rem)] text-[#0c1210]">{title}</h1>
            <p className="mt-3 max-w-[390px] text-[13.5px] leading-[1.72] text-[#5d6660]">{lead}</p>
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}