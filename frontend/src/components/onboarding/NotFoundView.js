import Link from "next/link";
import Logo from "../landing/Logo";

export default function NotFoundView() {
  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--paper)]">
      <div className="paper-grid absolute inset-0 opacity-60" aria-hidden="true" />
      <header className="relative flex h-[64px] items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
        <Logo />
        <Link href="/auth/login" className="mono-label cursor-pointer text-[#8a918b] transition-colors hover:text-[#0c1210]">
          sign in
        </Link>
      </header>
      <main className="relative flex flex-1 items-center justify-center px-6 py-16">
        <section className="w-full max-w-[640px]">
          <p className="mono-label text-[#8a918b]">route not found · 404</p>
          <h1 className="display mt-4 text-[clamp(2rem,4vw,3rem)] leading-tight text-[#0c1210]">
            This page isn&apos;t part of the runbook.
          </h1>
          <p className="mt-4 max-w-[540px] text-[14px] leading-[1.75] text-[#5d6660]">
            The address you opened doesn&apos;t exist in this preview. Head back to the homepage, or sign in to pick up where you left off.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/" className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#0c1210] px-4 py-2.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f]">
              Back to homepage<i className="ri-arrow-right-line text-[13px]" aria-hidden="true" />
            </Link>
            <Link href="/auth/login" className="inline-flex cursor-pointer items-center rounded-[4px] border border-[var(--line-strong)] px-4 py-2.5 text-[12px] text-[#4c544f] hover:bg-white">
              Sign in
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
