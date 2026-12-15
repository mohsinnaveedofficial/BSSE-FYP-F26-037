"use client";

import { useAdminIntegrations } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, formatRelative, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";
import { Badge, PageHeader, Panel, StatTile, TD_MONO_CLASS, TH_CLASS } from "@/components/admin/AdminUi";

const STATUS_TONE = { active: "good", suspended: "warn", removed: "bad" };

export default function IntegrationsPage() {
  const integrations = useAdminIntegrations();

  return (
    <>
      <PageHeader
        eyebrow="platform administration · integrations"
        title="Global integrations."
        description="GitHub App installations for this instance. Each row is a GitHub account that has installed the OpsIntel app, with the number of repositories connected from it. Install and remove the app on GitHub, not here."
      />

      <div className="space-y-6 px-4 py-6 sm:px-8">
        {integrations.isPending ? (
          <LoadingState label="Loading integrations…" />
        ) : integrations.isError ? (
          <ErrorState error={integrations.error} onRetry={() => integrations.refetch()} title="Could not load integrations." />
        ) : (
          <>
            <section className="grid gap-3 sm:grid-cols-3">
              <StatTile label="installations" value={integrations.data.items.length} note="GitHub accounts with the app" />
              <StatTile
                label="active"
                value={integrations.data.items.filter((item) => item.status === "active").length}
                note="not suspended or removed"
              />
              <StatTile
                label="connected repos"
                value={integrations.data.items.reduce((sum, item) => sum + item.connectedRepos, 0)}
                note="across all installations"
              />
            </section>

            <Panel title="github app installations">
              {integrations.data.items.length === 0 ? (
                <EmptyState
                  title="No GitHub App installations yet."
                  description="An installation appears here after a GitHub account installs the OpsIntel app and the installation webhook arrives."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#e8e5dd]">
                        <th className={TH_CLASS}>Account</th>
                        <th className={TH_CLASS}>Type</th>
                        <th className={TH_CLASS}>Repositories granted</th>
                        <th className={TH_CLASS}>Connected repos</th>
                        <th className={TH_CLASS}>Status</th>
                        <th className={TH_CLASS}>Installed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {integrations.data.items.map((item) => (
                        <tr key={item.id} className="border-b border-[#ece9e2] last:border-0">
                          <td className="px-4 py-3 font-medium text-[#111713]">{item.accountLogin}</td>
                          <td className="px-4 py-3 text-[#4e5751]">{humanize(item.accountType)}</td>
                          <td className="px-4 py-3 text-[#4e5751]">{humanize(item.repositorySelection)}</td>
                          <td className={TD_MONO_CLASS}>{item.connectedRepos}</td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[item.status] ?? "neutral"}>{humanize(item.status)}</Badge>
                          </td>
                          <td className={TD_MONO_CLASS} title={formatDateTime(item.createdAt)}>
                            {formatRelative(item.createdAt) || EMPTY_VALUE}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </>
        )}
      </div>
    </>
  );
}
