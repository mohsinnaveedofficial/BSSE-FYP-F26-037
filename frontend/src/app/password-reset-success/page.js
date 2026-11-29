import Link from "next/link";
import Logo from "../../components/landing/Logo";

export const metadata = { title: "Password updated · OpsIntel" };

const details = [
  ["credentials", "updated"],
  ["reset link", "consumed"],
  ["next step", "sign in"],
];

export default function PasswordResetSuccessPage() {
  return (
    <div className="relative flex min-h-screen w-full flex-col bg-[var(--paper)]">
      <div className="paper-grid absolute inset-0 opacity-60" aria-hidden="true" />

      <header className="relative mx-auto flex h-[64px] w-full items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
        <Logo />
        <div className="flex items-center gap-5">
          <span className="mono hidden items-center gap-2 text-[9.5px] uppercase tracking-[0.14em] text-[#8a918b] sm:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f]/50 pulse-dot" />
            preview build
          </span>
          <Link href="/auth/login" className="mono-label cursor-pointer text-[#8a918b] transition-colors hover:text-[#0c1210]">
            sign in
          </Link>
        </div>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-6 py-16">
        <section className="auth-panel w-full max-w-[520px] p-8">
          <div className="flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#b8d2c4] bg-[#e6f0e9] text-[#0f5f4f]">
              <i className="ri-check-line text-[20px]" aria-hidden="true" />
            </span>
            <span className="mono text-[9.5px] uppercase tracking-[0.14em] text-[#b3b0a6]">opsintel · account</span>
          </div>

          <p className="mono-label mt-6 text-[#8a918b]">reset complete</p>
          <h1 className="display mt-3 text-[clamp(1.9rem,3.4vw,2.4rem)] text-[#0c1210]">Password updated.</h1>
          <p className="mt-3 text-[14px] leading-[1.7] text-[#5d6660]">
            Your new password is active. Sign in with it to continue — any other sessions should be treated as signed out.
          </p>

          <dl className="mt-6 divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {details.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="mono text-[10px] uppercase tracking-[0.1em] text-[#8a918b]">{label}</dt>
                <dd className="mono truncate text-[11.5px] text-[#0c1210]">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-7 flex flex-col gap-2.5">
            <Link
              href="/auth/login"
              className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
            >
              Sign in<i className="ri-arrow-right-line text-[14px]" aria-hidden="true" />
            </Link>
            <Link
              href="/"
              className="flex h-11 w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-md border border-[var(--line-strong)] px-4 text-[13.5px] font-medium text-[#0c1210] transition-colors hover:border-[#0c1210]/40 hover:bg-[#fbf9f4]"
            >
              Back to OpsIntel home
            </Link>
          </div>

          <p className="mono mt-6 text-[10px] leading-relaxed text-[#9aa19b]">
            preview environment · password stored as a salted hash in this browser
          </p>
        </section>
      </main>
    </div>
  );
}