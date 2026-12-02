"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Logo from "../landing/Logo";
import { markOnboardingComplete } from "./workspaceStore";

const steps = [
  {
    label: "what this is",
    title: "It watches what you shipped.",
    description:
      "OpsIntel reads deploy records, telemetry and errors. When something breaks beyond normal, it opens an incident, ranks the commits that could have caused it, and proposes one of three responses.",
    bullets: [
      "Evidence first: every claim links to a signal, a log line or a diff.",
      "Nothing is merged or rolled back until a human approves it.",
      "Alerts reach you on Telegram and email within seconds.",
    ],
  },
  {
    label: "connect",
    title: "Point it at one repository.",
    description:
      "Choose a repository and OpsIntel reads the module graph to detect your stack. It proposes a Dockerfile, a CI/CD workflow and telemetry wiring — as a pull request you review, or as files you download.",
    bullets: [
      "Read access to code, deploy records and logs.",
      "Write access is limited to opening pull requests.",
      "You can remove access at any time from integrations.",
    ],
  },
  {
    label: "alerts",
    title: "Decide where the alarm lands.",
    description:
      "Link a Telegram chat for the fastest path to approval, and add email recipients for the people who need a record. Both channels get a one-click link back to the incident.",
    bullets: [
      "One-time code links your Telegram chat in under a minute.",
      "Minimum severity and quiet repeat windows stop alert storms.",
      "Send a test notification before you trust it in production.",
    ],
  },
];

function IncidentCard() {
  return (
    <div className="mt-7 rounded-[5px] border border-[var(--line)] bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="mono-label text-[#8a918b]">a recent incident</span>
        <span className="mono rounded-[3px] border border-[#e6c6b8] bg-[#fbeee8] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-[#a44222]">
          SEV-2
        </span>
      </div>
      <p className="mt-3 text-[13px] font-medium text-[#0c1210]">
        Capture latency above SLO after idempotency change
      </p>
      <div className="mono mt-3 flex flex-wrap gap-2 text-[9px] text-[#69726c]">
        <span className="rounded border border-[var(--line)] px-1.5 py-1">suspect 8f31c2a</span>
        <span className="rounded border border-[var(--line)] px-1.5 py-1">confidence 82%</span>
        <span className="rounded border border-[var(--line)] px-1.5 py-1">proposed pull request</span>
      </div>
    </div>
  );
}

function AlertChannels() {
  return (
    <div className="mt-7 grid gap-3 sm:grid-cols-2">
      {[
        ["ri-telegram-2-line", "Telegram", "fastest path to an approval"],
        ["ri-mail-line", "Email", "a record for on-call"],
      ].map(([icon, name, description]) => (
        <div key={name} className="rounded-[5px] border border-[var(--line)] bg-white p-3">
          <p className="flex items-center gap-2 text-[12.5px] font-medium text-[#0c1210]">
            <i className={`${icon} text-[15px] text-[#0f5f4f]`} />
            {name}
          </p>
          <p className="mt-1 text-[11px] text-[#7b837d]">{description}</p>
        </div>
      ))}
    </div>
  );
}

export default function WelcomeView() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const current = steps[step];

  function finishOnboarding(destination = "/dashboard") {
    try {
      markOnboardingComplete();
    } catch {
      setError("We couldn't save onboarding in this browser. Check site storage and try again.");
      return;
    }
    router.push(destination);
  }

  return (
    <div className="min-h-screen bg-[var(--paper)] lg:grid lg:grid-cols-[340px_1fr]">
      <aside className="relative flex min-h-[260px] flex-col justify-between overflow-hidden bg-[#0c1210] px-7 py-7 text-[#f4f2ec] lg:min-h-screen lg:px-10 lg:py-10">
        <div className="ink-grid absolute inset-0 opacity-50" aria-hidden="true" />
        <div className="relative">
          <Logo dark />
          <p className="mono-label mt-14 text-[#8b9991] lg:mt-20">first login</p>
          <h1 className="display mt-3 max-w-[280px] text-[clamp(1.7rem,3vw,2.25rem)] leading-tight">
            Three steps, about four minutes.
          </h1>
          <ol className="mt-8 space-y-4">
            {[
              "It watches what you shipped.",
              "Point it at one repository.",
              "Decide where the alarm lands.",
            ].map((label, index) => (
              <li key={label} className={`flex items-center gap-3 text-[12px] ${index === step ? "text-[#f4f2ec]" : "text-[#738078]"}`}>
                <span className={`mono flex h-6 w-6 items-center justify-center rounded-full border text-[9px] ${index <= step ? "border-[#63b39c] text-[#8fc9b6]" : "border-[#35423b] text-[#718078]"}`}>
                  {index < step ? <i className="ri-check-line text-[12px]" /> : index + 1}
                </span>
                {label}
              </li>
            ))}
          </ol>
        </div>
        <p className="mono-label relative mt-8 text-[#718078]">{step + 1}/3</p>
      </aside>

      <main className="flex min-h-[calc(100vh-260px)] flex-col lg:min-h-screen">
        <header className="flex items-center justify-between border-b border-[var(--line)] px-6 py-4 lg:px-12">
          <span className="mono-label text-[#8a918b]">welcome · northwind-labs</span>
          <div className="flex items-center gap-4 text-[12px]">
            <button type="button" onClick={() => finishOnboarding()} className="cursor-pointer text-[#5d6660] underline-offset-4 hover:underline">
              Skip for now
            </button>
            <Link href="/auth/login" className="cursor-pointer text-[#5d6660] underline-offset-4 hover:underline">
              Sign out
            </Link>
          </div>
        </header>

        <section className="mx-auto flex w-full max-w-[780px] flex-1 flex-col justify-center px-6 py-10 lg:px-12 lg:py-16">
          <p className="mono-label text-[#8a918b]">step 0{step + 1} · {current.label}</p>
          <h2 className="display mt-3 text-[clamp(1.9rem,3.8vw,2.8rem)] leading-tight text-[#0c1210]">{current.title}</h2>
          <p className="mt-4 max-w-[650px] text-[14px] leading-[1.75] text-[#5d6660]">{current.description}</p>

          <ul className="mt-6 space-y-3">
            {current.bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-2.5 text-[12.5px] leading-[1.6] text-[#414a44]">
                <i className="ri-check-line mt-0.5 text-[14px] text-[#0f5f4f]" />
                {bullet}
              </li>
            ))}
          </ul>

          {step === 0 && <IncidentCard />}
          {step === 2 && <AlertChannels />}

          {error && <p role="alert" className="mt-4 text-[12px] text-[#b23f20]">{error}</p>}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {step < 2 ? (
              <button
                type="button"
                onClick={() => setStep((value) => Math.min(value + 1, 2))}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#0c1210] px-4 py-2.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
              >
                {step === 0 ? "Continue" : "Continue — alert routing"}
                <i className="ri-arrow-right-line text-[13px]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => finishOnboarding("/github-handoff")}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#0c1210] px-4 py-2.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
              >
                Connect my first repository
                <i className="ri-arrow-right-line text-[13px]" />
              </button>
            )}
            {step > 0 && (
              <button type="button" onClick={() => setStep((value) => Math.max(value - 1, 0))} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-4 py-2.5 text-[12px] text-[#4c544f] hover:bg-white">
                Back
              </button>
            )}
            <button type="button" onClick={() => finishOnboarding()} className="cursor-pointer px-2 py-2.5 text-[11px] text-[#7b837d] underline-offset-4 hover:underline">
              skip this step
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
