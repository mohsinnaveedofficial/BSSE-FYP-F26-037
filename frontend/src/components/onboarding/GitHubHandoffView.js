"use client";

import Link from "next/link";
import Logo from "../landing/Logo";
import { useConnectGithubMutation, useGithubInstallation, useMe } from "@/lib/api/hooks";

/**
 * Where GitHub sign-in can land. Shows the real connection and app installation
 * state from the API, with the next step for each case.
 */
export default function GitHubHandoffView() {
  const me = useMe();
  const connected = Boolean(me.data?.github?.connected);
  const installation = useGithubInstallation({ enabled: connected });
  const connect = useConnectGithubMutation();

  let body;
  if (me.isPending) {
    body = <p className="text-[13px] text-[#5d6660]">Checking your GitHub connection…</p>;
  } else if (me.isError) {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-[#5d6660]">Sign in to OpsIntel to see your GitHub connection.</p>
        <Link href="/auth/login?next=/github-handoff" className="text-[12.5px] text-[#0f5f4f] hover:underline">
          Sign in
        </Link>
      </div>
    );
  } else if (!connected) {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-[#5d6660]">Your OpsIntel account is not linked to GitHub yet.</p>
        <button
          type="button"
          onClick={() => connect.mutate({ returnTo: "/github-handoff" })}
          disabled={connect.isPending}
          className="inline-flex h-9 w-fit cursor-pointer items-center rounded-[4px] bg-[#0c1210] px-3.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:opacity-60"
        >
          {connect.isPending ? "Redirecting…" : "Connect GitHub"}
        </button>
      </div>
    );
  } else if (installation.isPending) {
    body = <p className="text-[13px] text-[#5d6660]">Checking the OpsIntel GitHub App…</p>;
  } else {
    const installUrl = installation.data?.installUrl;
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-[#0c1210]">
          Connected as <span className="mono">@{me.data.github.login}</span>.
        </p>
        <p className="text-[12.5px] text-[#5d6660]">
          {installation.data?.installed
            ? "The OpsIntel GitHub App is installed for your account or organisation."
            : "The OpsIntel GitHub App is not installed for your account or organisation yet."}
        </p>
        {!installation.data?.installed && installUrl && (
          <a href={installUrl} className="text-[12.5px] text-[#0f5f4f] hover:underline">
            Install the GitHub App
          </a>
        )}
        <Link
          href={me.data.needsOnboarding ? "/onboarding" : "/dashboard"}
          className="inline-flex h-9 w-fit items-center rounded-[4px] bg-[#0c1210] px-3.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f]"
        >
          Continue to OpsIntel
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <header className="flex h-[64px] items-center border-b border-[var(--line)] px-6 lg:px-12">
        <Logo />
      </header>
      <main className="mx-auto max-w-[520px] px-6 py-16">
        <p className="mono-label text-[#8a918b]">github</p>
        <h1 className="display mt-3 text-[26px] leading-[1.1] tracking-[-0.02em] text-[#0c1210]">GitHub connection</h1>
        <div className="mt-6">{body}</div>
      </main>
    </div>
  );
}
