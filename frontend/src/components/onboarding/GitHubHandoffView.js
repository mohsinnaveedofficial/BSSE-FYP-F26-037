"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Logo from "../landing/Logo";

const checks = [
  ["Redirect verified", "state matches the request"],
  ["Exchanging the code", "github.com/login/oauth/access_token"],
  ["Reading installations", "waiting"],
  ["Opening your workspace", "waiting"],
];

export default function GitHubHandoffView() {
  const [phase, setPhase] = useState("working");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setPhase("denied"), 1400);
    return () => window.clearTimeout(timer);
  }, [attempt]);

  function retry() {
    setPhase("working");
    setAttempt((value) => value + 1);
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <header className="flex h-[64px] items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
        <Logo />
        <span className="mono-label text-[#8a918b]">github handoff</span>
      </header>

      <main className="flex min-h-[calc(100vh-64px)] items-center justify-center px-6 py-12">
        <section className="auth-panel w-full max-w-[560px] p-7 sm:p-9" aria-live="polite">
          {phase === "working" ? (
            <>
              <p className="mono-label flex items-center gap-2 text-[#0f5f4f]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0f5f4f]" />
                authorising
              </p>
              <h1 className="display mt-3 text-[clamp(2rem,4vw,2.7rem)] leading-tight text-[#0c1210]">Talking to GitHub.</h1>
              <p className="mt-3 text-[13px] leading-[1.7] text-[#5d6660]">
                Exchanging a read-only authorisation for an installation token. This usually takes a second or two.
              </p>
              <ol className="mt-6 space-y-3">
                {checks.map(([title, detail], index) => {
                  const done = index === 0;
                  const current = index === 1;
                  return (
                    <li key={title} className="flex items-start gap-3 border-b border-[var(--line)] pb-3 last:border-0">
                      <span className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded-full ${done ? "bg-[#e6f0eb] text-[#0f5f4f]" : current ? "bg-[#f6f0dc] text-[#8b6820]" : "bg-[#efede6] text-[#9aa19b]"}`}>
                        <i className={`${done ? "ri-check-line" : current ? "ri-loader-4-line animate-spin" : "ri-more-line"} text-[12px]`} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] font-medium text-[#0c1210]">{title}</span>
                        <span className="mono mt-0.5 block truncate text-[9px] text-[#8a918b]">{detail}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="mono mt-5 text-[9px] uppercase tracking-[0.08em] text-[#9aa19b]">
                no repository content is read during this step
              </p>
            </>
          ) : (
            <>
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e6c6b8] bg-[#fbeee8] text-[#b23f20]">
                <i className="ri-close-line text-[18px]" />
              </span>
              <p className="mono-label mt-5 text-[#b23f20]">handoff interrupted</p>
              <h1 className="display mt-3 text-[clamp(1.8rem,3.8vw,2.4rem)] leading-tight text-[#0c1210]">
                GitHub sent us back without an authorisation.
              </h1>
              <p className="mt-3 text-[13px] leading-[1.7] text-[#5d6660]">
                Nothing was connected and no token was stored. This is usually a cancelled consent screen, an expired request, or a browser that already has a different GitHub account signed in.
              </p>

              <div className="mt-5 rounded-[4px] border border-[var(--line)] bg-[#f4f2ec] p-3">
                <p className="mono-label text-[#8a918b]">what GitHub returned</p>
                <p className="mono mt-1.5 text-[10px] text-[#5d6660]">error=access_denied</p>
                <p className="mono mt-1 text-[10px] text-[#5d6660]">error_description=The user denied the request</p>
              </div>

              <ul className="mt-5 space-y-2">
                {[
                  "Approve the read-only access request on the GitHub consent screen.",
                  "If the screen never appeared, check that pop-ups are allowed for github.com.",
                  "Signed in to the wrong GitHub account? Switch accounts, then try again.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2 text-[11px] leading-[1.6] text-[#5d6660]">
                    <i className="ri-arrow-right-s-line mt-0.5 text-[13px] text-[#8a918b]" />
                    {item}
                  </li>
                ))}
              </ul>

              <div className="mt-6 flex flex-wrap gap-2.5">
                <button type="button" onClick={retry} className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#0c1210] px-3.5 py-2.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f]">
                  <i className="ri-refresh-line text-[13px]" />
                  Try GitHub again
                </button>
                <Link href="/auth/login" className="inline-flex cursor-pointer items-center rounded-[4px] border border-[var(--line-strong)] px-3.5 py-2.5 text-[11px] text-[#4c544f] hover:bg-white">
                  Sign in with email instead
                </Link>
              </div>
              <p className="mono mt-5 text-[9px] uppercase tracking-[0.08em] text-[#9aa19b]">
                preview environment · this handoff is simulated, no GitHub app is installed
              </p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
