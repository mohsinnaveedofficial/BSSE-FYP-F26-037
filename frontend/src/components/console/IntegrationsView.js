"use client";

import Link from "next/link";
import { ErrorState, LoadingState } from "./QueryStates";
import GlobalIntegrationsView from "@/components/admin/GlobalIntegrationsView";
import { useConnectGithubMutation, useGithubInstallation, useMe, useProjects } from "@/lib/api/hooks";
import { EMPTY_VALUE } from "@/lib/format";

const ACCESS = [
  ["Repository metadata", "Read", "Repository names, default branches, visibility and installation state."],
  ["Source contents", "Read", "Manifests and source needed to detect services and suggest setup."],
  ["Workflow runs", "Read", "Pipeline status and deployment context for rollbacks and delivery history."],
  [
    "Pull requests",
    "Write, gated",
    "A fix pull request is opened only after an admin approves the remediation and the project has fix pull requests turned on.",
  ],
];

function Panel({ label, children }) {
  return (
    <section className="console-panel overflow-hidden">
      <div className="border-b border-[var(--line)] px-4 py-3">
        <p className="mono-label text-[#8a918b]">{label}</p>
      </div>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}

function TeamIntegrations() {
  const github = useGithubInstallation();
  const connect = useConnectGithubMutation();
  const projects = useProjects({ page: 1, perPage: 1 });

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <p className="mono-label text-[#8a918b]">integrations · github</p>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            GitHub access.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            OpsIntel needs your GitHub sign-in and the OpsIntel GitHub App to read your repositories. This page shows
            what is connected today.
          </p>
        </div>
      </div>

      <div className="space-y-5 px-4 py-5 lg:px-8 lg:py-6">
        {github.isPending ? (
          <LoadingState label="Checking GitHub…" />
        ) : github.isError ? (
          <ErrorState error={github.error} onRetry={() => github.refetch()} title="Could not check GitHub." />
        ) : (
          <>
            <Panel label="github account">
              {github.data.connected ? (
                <p className="text-[13px] text-[#0c1210]">Signed in as <span className="mono">@{github.data.login}</span>.</p>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[13px] text-[#5d6660]">Your GitHub account is not linked yet.</p>
                  <button
                    type="button"
                    onClick={() => connect.mutate({ returnTo: "/integrations" })}
                    disabled={connect.isPending}
                    className="inline-flex h-9 cursor-pointer items-center justify-center rounded-[4px] bg-[#0c1210] px-3.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:opacity-60"
                  >
                    {connect.isPending ? "Redirecting…" : "Connect GitHub"}
                  </button>
                </div>
              )}
            </Panel>

            <Panel label="opsintel github app">
              {github.data.installed ? (
                <p className="text-[13px] text-[#0c1210]">The app is installed for your account or organisation.</p>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[13px] text-[#5d6660]">
                    {github.data.installUrl
                      ? "The app is not installed for your account or organisation yet."
                      : "The GitHub App is not configured on this server. Ask the platform administrator to set GITHUB_APP_SLUG."}
                  </p>
                  {github.data.installUrl && (
                    <a
                      href={github.data.installUrl}
                      className="inline-flex h-9 items-center justify-center rounded-[4px] border border-[var(--line-strong)] px-3.5 text-[12px] text-[#0c1210] hover:bg-white"
                    >
                      Install on GitHub
                    </a>
                  )}
                </div>
              )}
              {github.data.installations.length > 0 && (
                <ul className="mt-4 divide-y divide-[var(--line)] border-t border-[var(--line)]">
                  {github.data.installations.map((item) => (
                    <li key={item.installationId} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="text-[13px] text-[#0c1210]">{item.accountLogin}</span>
                      <span className="mono text-[10px] uppercase text-[#8a918b]">
                        {item.suspended ? "Suspended" : item.repositorySelection ?? EMPTY_VALUE}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel label="repositories">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-[#0c1210]">
                  {projects.isPending
                    ? "Counting…"
                    : projects.isError
                      ? EMPTY_VALUE
                      : `${projects.data.total} connected ${projects.data.total === 1 ? "repository" : "repositories"}`}
                </p>
                <Link href="/repositories" className="text-[12px] text-[#0f5f4f] hover:underline">
                  Manage repositories
                </Link>
              </div>
            </Panel>

            <Panel label="what opsintel reads and writes">
              <ul className="divide-y divide-[var(--line)]">
                {ACCESS.map(([what, level, detail]) => (
                  <li key={what} className="grid gap-1 py-3 sm:grid-cols-[180px_120px_1fr] sm:gap-4">
                    <span className="text-[13px] font-medium text-[#0c1210]">{what}</span>
                    <span className="mono text-[10px] uppercase text-[#0f5f4f]">{level}</span>
                    <span className="text-[12.5px] leading-[1.6] text-[#5d6660]">{detail}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </>
        )}
      </div>
    </>
  );
}

/** Platform owners see every GitHub App installation on the instance. */
export default function IntegrationsView() {
  const { data: me, isPending } = useMe();
  if (isPending) return <LoadingState label="Loading integrations…" />;
  if (me?.role === "super_admin") return <GlobalIntegrationsView />;
  return <TeamIntegrations />;
}
