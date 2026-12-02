"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import BrandLoader from "@/components/brand/BrandLoader";
import {
  isAdminRole,
  useCompleteOnboardingMutation,
  useConnectGithubMutation,
  useGithubInstallation,
  useInviteMemberMutation,
  useMe,
  useRenameTeamMutation,
} from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";

const STEPS = [
  ["team", "Name your team", "ri-team-line"],
  ["github", "Connect GitHub", "ri-github-fill"],
  ["install", "Install the GitHub App", "ri-apps-2-line"],
  ["invite", "Invite teammates", "ri-user-add-line"],
];

const primaryBtn =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60";
const ghostBtn =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] px-4 text-[13px] font-medium text-[#0c1210] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60";

export default function OnboardingFlow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: me, isPending, isError, error } = useMe();
  const signedOut = isError && [401, 403].includes(error?.response?.status);

  const githubConnected = Boolean(me?.github?.connected);
  const installation = useGithubInstallation({ enabled: githubConnected });

  const [chosenStep, setStep] = useState(null);
  const [notice, setNotice] = useState(() => searchParams.get("github_error") || "");

  // Until the user picks a step, start at the first unfinished one. Returning
  // from GitHub (OAuth or app install) lands back here and resumes correctly.
  let step = chosenStep;
  if (!step && me) {
    const backFromGithub =
      searchParams.get("installation_id") ||
      searchParams.get("setup_action") ||
      searchParams.get("github") === "connected";
    step = githubConnected || backFromGithub ? "install" : "team";
  }

  useEffect(() => {
    if (signedOut) router.replace("/auth/login?next=/onboarding");
    else if (me && !isAdminRole(me.role)) router.replace("/dashboard");
  }, [signedOut, me, router]);

  if (isPending || !me || !step || signedOut || !isAdminRole(me.role)) {
    return <BrandLoader label="Preparing your workspace" />;
  }

  const index = STEPS.findIndex(([key]) => key === step);

  return (
    <div className="relative min-h-screen w-full bg-[var(--paper)]">
      <div className="paper-grid absolute inset-0 opacity-50" aria-hidden="true" />
      <header className="relative flex h-[64px] items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
        <span className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-end justify-center gap-[3px]" aria-hidden="true">
            <span className="h-[10px] w-[4px] rounded-[1px] bg-[#0f5f4f]" />
            <span className="h-[17px] w-[4px] rounded-[1px] bg-[#0c1210]" />
            <span className="h-[23px] w-[4px] rounded-[1px] bg-[#0c1210]" />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.02em] text-[#0c1210]">
            Ops<span className="font-normal opacity-70">Intel</span>
          </span>
        </span>
        <span className="mono text-[10px] uppercase tracking-[0.14em] text-[#8a918b]">
          team setup · step {index + 1} of {STEPS.length}
        </span>
      </header>

      <main className="relative mx-auto grid w-full max-w-[980px] gap-8 px-6 py-12 lg:grid-cols-[260px_1fr] lg:py-16">
        <ol className="space-y-1">
          {STEPS.map(([key, label, icon], i) => {
            const done = i < index || (key === "github" && githubConnected) || (key === "install" && installation.data?.installed);
            const active = key === step;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => setStep(key)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-left text-[13px] transition-colors ${active ? "bg-white text-[#0c1210] shadow-[0_1px_0_var(--line)]" : "text-[#5d6660] hover:bg-white/60"
                    }`}
                >
                  <span
                    className={`flex h-7 w-7 flex-none items-center justify-center rounded-full border text-[13px] ${done ? "border-[#b8d2c4] bg-[#e6f0e9] text-[#0f5f4f]" : active ? "border-[#0c1210] text-[#0c1210]" : "border-[var(--line-strong)] text-[#9aa19b]"
                      }`}
                  >
                    <i className={done ? "ri-check-line" : icon} />
                  </span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>

        <section className="auth-panel p-7 lg:p-9">
          {notice && (
            <p role="alert" className="mb-5 rounded-md border border-[#f0c9b9] bg-[#fbece5] px-3.5 py-2.5 text-[12.5px] text-[#9a3a1c]">
              {notice}
            </p>
          )}
          {step === "team" && <TeamStep me={me} onDone={() => setStep("github")} />}
          {step === "github" && (
            <GithubStep me={me} connected={githubConnected} onNext={() => setStep("install")} onError={setNotice} />
          )}
          {step === "install" && (
            <InstallStep
              connected={githubConnected}
              installation={installation}
              onBack={() => setStep("github")}
              onNext={() => setStep("invite")}
            />
          )}
          {step === "invite" && <InviteStep onBack={() => setStep("install")} />}
        </section>
      </main>
    </div>
  );
}

function StepHeading({ eyebrow, title, children }) {
  return (
    <>
      <p className="mono-label text-[#8a918b]">{eyebrow}</p>
      <h1 className="display mt-3 text-[clamp(1.6rem,2.6vw,2.1rem)] text-[#0c1210]">{title}</h1>
      <p className="mt-3 max-w-[56ch] text-[13.5px] leading-[1.7] text-[#5d6660]">{children}</p>
    </>
  );
}

function TeamStep({ me, onDone }) {
  const [name, setName] = useState(me.team?.name || "");
  const [error, setError] = useState("");
  const rename = useRenameTeamMutation();

  async function submit(e) {
    e.preventDefault();
    const value = name.trim();
    if (value.length < 2 || value.length > 60) {
      setError("Team name must be between 2 and 60 characters.");
      return;
    }
    try {
      if (value !== me.team?.name) await rename.mutateAsync(value);
      onDone();
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <StepHeading eyebrow="welcome" title={`Welcome, ${(me.name || "").split(" ")[0] || "there"}.`}>
        You&apos;re the admin of a new OpsIntel team. Give it a name your teammates will recognise. You can change it later.
      </StepHeading>
      <label htmlFor="team-name" className="mt-7 block text-[12px] font-medium text-[#3a423d]">
        Team name
      </label>
      <input
        id="team-name"
        autoFocus
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError("");
        }}
        className="field-input mt-1.5 h-11 w-full rounded-md px-3 text-[13.5px]"
        placeholder="Acme Platform"
      />
      {error && <p role="alert" className="mt-2 text-[12px] text-[#b23f20]">{error}</p>}
      <div className="mt-7 flex justify-end">
        <button type="submit" className={primaryBtn} disabled={rename.isPending}>
          {rename.isPending ? "Saving…" : <>Continue<i className="ri-arrow-right-line" /></>}
        </button>
      </div>
    </form>
  );
}

function GithubStep({ me, connected, onNext, onError }) {
  const connect = useConnectGithubMutation();
  return (
    <>
      <StepHeading eyebrow="step 2 · github" title="Connect your GitHub account.">
        OpsIntel uses your GitHub sign-in to list the repositories you can access. You&apos;ll be sent to GitHub to approve access, then brought back here.
      </StepHeading>
      <div className="mt-7 flex items-center justify-between gap-4 rounded-md border border-[var(--line)] bg-white px-4 py-3.5">
        <span className="flex items-center gap-3">
          <i className="ri-github-fill text-[22px] text-[#0c1210]" />
          <span>
            <span className="block text-[13px] font-medium text-[#0c1210]">GitHub</span>
            <span className="mono block text-[10.5px] text-[#8a918b]">
              {connected ? `connected as @${me.github?.login ?? "github"}` : "not connected"}
            </span>
          </span>
        </span>
        {connected ? (
          <span className="mono rounded-[3px] border border-[#b8d2c4] bg-[#e6f0e9] px-2 py-1 text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f]">
            connected
          </span>
        ) : (
          <button
            type="button"
            className={primaryBtn}
            disabled={connect.isPending}
            onClick={() => {
              onError("");
              connect.mutate({ returnTo: "/onboarding" });
            }}
          >
            {connect.isPending ? "Opening GitHub…" : "Connect GitHub"}
          </button>
        )}
      </div>
      <div className="mt-7 flex justify-end">
        <button type="button" className={primaryBtn} disabled={!connected} onClick={onNext}>
          Continue<i className="ri-arrow-right-line" />
        </button>
      </div>
    </>
  );
}

function InstallStep({ connected, installation, onBack, onNext }) {
  const { data, isFetching, refetch, isError } = installation;
  const installed = Boolean(data?.installed);

  return (
    <>
      <StepHeading eyebrow="step 3 · github app" title="Install the OpsIntel GitHub App.">
        The app lets OpsIntel receive push and release events and read commit diffs for the repositories you choose. Install it on your personal account or your organisation.
      </StepHeading>

      {!connected && (
        <p className="mt-6 text-[12.5px] text-[#9a3a1c]">Connect GitHub first so we can find your installations.</p>
      )}

      {connected && (
        <div className="mt-7 space-y-3">
          {installed ? (
            data.installations.map((item) => (
              <div key={item.installationId} className="flex items-center justify-between rounded-md border border-[var(--line)] bg-white px-4 py-3">
                <span className="text-[13px] text-[#0c1210]">
                  <i className="ri-building-2-line mr-2 text-[#8a918b]" />
                  {item.accountLogin}
                  <span className="mono ml-2 text-[10px] text-[#8a918b]">{item.repositorySelection === "all" ? "all repos" : "selected repos"}</span>
                </span>
                <span className="mono text-[10px] uppercase tracking-[0.1em] text-[#0f5f4f]">
                  {item.suspended ? "suspended" : "installed"}
                </span>
              </div>
            ))
          ) : (
            <div className="rounded-md border border-dashed border-[var(--line-strong)] bg-white px-4 py-4 text-[12.5px] leading-[1.6] text-[#5d6660]">
              {isFetching ? "Checking your GitHub installations…" : isError ? "Couldn't check installations right now." : "No installation found yet."}
              {!data?.installUrl && !isFetching && (
                <span className="mt-1 block text-[11.5px] text-[#9a3a1c]">
                  The server has no GITHUB_APP_SLUG configured, so the install link is unavailable. Ask your administrator to set it.
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {data?.installUrl && (
              <a href={data.installUrl} className={installed ? ghostBtn : primaryBtn}>
                <i className="ri-apps-2-line" />
                {installed ? "Add another account" : "Install on GitHub"}
              </a>
            )}
            <button type="button" className={ghostBtn} onClick={() => refetch()} disabled={isFetching}>
              <i className={`ri-refresh-line ${isFetching ? "animate-spin" : ""}`} />
              I&apos;ve installed it, check again
            </button>
          </div>
          <p className="text-[11.5px] leading-[1.6] text-[#8a918b]">
            GitHub notifies OpsIntel about new installations by webhook, which can take a few seconds.
          </p>
        </div>
      )}

      <div className="mt-8 flex items-center justify-between">
        <button type="button" className={ghostBtn} onClick={onBack}>
          <i className="ri-arrow-left-line" />Back
        </button>
        <button type="button" className={installed ? primaryBtn : ghostBtn} onClick={onNext}>
          {installed ? "Continue" : "Skip for now"}<i className="ri-arrow-right-line" />
        </button>
      </div>
    </>
  );
}

function InviteStep({ onBack }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState([]);
  const [error, setError] = useState("");
  const invite = useInviteMemberMutation();
  const complete = useCompleteOnboardingMutation();

  async function submit(e) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError("Enter a valid email address.");
      return;
    }
    try {
      await invite.mutateAsync(value);
      setSent((list) => [value, ...list.filter((item) => item !== value)]);
      setEmail("");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  async function finish() {
    try {
      await complete.mutateAsync();
      router.replace("/dashboard");
    } catch {
      // toast already shown
    }
  }

  return (
    <>
      <StepHeading eyebrow="step 4 · team" title="Invite your teammates.">
        Each person gets an email with a link to set their password and join your team as a member. Links expire after 7 days.
      </StepHeading>
      <form onSubmit={submit} noValidate className="mt-7 flex flex-col gap-2 sm:flex-row">
        <input
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError("");
          }}
          placeholder="teammate@company.com"
          aria-label="Teammate email"
          className="field-input h-10 flex-1 rounded-md px-3 text-[13px]"
        />
        <button type="submit" className={primaryBtn} disabled={invite.isPending}>
          {invite.isPending ? "Sending…" : "Send invite"}
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-[12px] text-[#b23f20]">{error}</p>}
      {sent.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--line)] rounded-md border border-[var(--line)] bg-white">
          {sent.map((item) => (
            <li key={item} className="flex items-center justify-between px-4 py-2.5 text-[12.5px] text-[#0c1210]">
              {item}
              <span className="mono text-[10px] uppercase tracking-[0.1em] text-[#0f5f4f]">invite sent</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-8 flex items-center justify-between">
        <button type="button" className={ghostBtn} onClick={onBack}>
          <i className="ri-arrow-left-line" />Back
        </button>
        <button type="button" className={primaryBtn} onClick={finish} disabled={complete.isPending}>
          {complete.isPending ? "Finishing…" : sent.length ? "Go to dashboard" : "Skip and go to dashboard"}
          <i className="ri-arrow-right-line" />
        </button>
      </div>
    </>
  );
}
