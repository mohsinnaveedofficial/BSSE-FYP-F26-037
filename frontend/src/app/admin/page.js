"use client";

import { useAdminOverview } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, formatRelative, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";
import { Badge, Mono, PageHeader, Panel, StatTile, TD_MONO_CLASS, TH_CLASS } from "@/components/admin/AdminUi";

const SEVERITY_TONE = { HIGH: "bad", CRITICAL: "bad", MEDIUM: "warn", LOW: "neutral" };

export default function PlatformOverviewPage() {
  const overview = useAdminOverview();

  return (
    <>
      <PageHeader
        eyebrow="platform administration · overview"
        title="Platform overview."
        description="Counts and activity across every workspace on this instance. Platform owners do not belong to a workspace, so nothing here is filtered by team."
      />

      {overview.isPending ? (
        <LoadingState label="Loading platform data…" />
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => overview.refetch()} title="Could not load the platform overview." />
      ) : (
        <div className="space-y-6 px-4 py-6 sm:px-8">
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatTile
              label="accounts"
              value={overview.data.users.total}
              note={`${overview.data.users.platformOwners} owner · ${overview.data.users.teamAdmins} team admins · ${overview.data.users.members} members`}
            />
            <StatTile label="workspaces" value={overview.data.workspaces} note="teams owned by a team admin" />
            <StatTile label="connected repos" value={overview.data.connectedRepos} note="repositories onboarded across workspaces" />
            <StatTile label="open incidents" value={overview.data.incidents.open} note={`${overview.data.incidents.last7Days} detected in the last 7 days`} />
            <StatTile label="pending remediations" value={overview.data.pendingRemediations} note="waiting for an approval decision" />
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="recent incidents">
              {overview.data.recentIncidents.length === 0 ? (
                <EmptyState title="No incidents detected yet." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#e8e5dd]">
                        <th className={TH_CLASS}>Incident</th>
                        <th className={TH_CLASS}>Repository</th>
                        <th className={TH_CLASS}>State</th>
                        <th className={TH_CLASS}>Detected</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.data.recentIncidents.map((incident) => (
                        <tr key={incident.id} className="border-b border-[#ece9e2] last:border-0">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#111713]">{incident.title}</p>
                            <Badge tone={SEVERITY_TONE[incident.severity] ?? "neutral"}>{humanize(incident.severity)}</Badge>
                          </td>
                          <td className="px-4 py-3 text-[#4e5751]">{incident.projectName ?? EMPTY_VALUE}</td>
                          <td className="px-4 py-3 font-mono text-[10.5px] text-[#6e766e]">{humanize(incident.state)}</td>
                          <td className={TD_MONO_CLASS} title={formatDateTime(incident.detectedAt)}>{formatRelative(incident.detectedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="recent activity">
              {overview.data.recentAudit.length === 0 ? (
                <EmptyState title="No audit entries yet." />
              ) : (
                <ul className="divide-y divide-[#ece9e2]">
                  {overview.data.recentAudit.map((entry) => (
                    <li key={entry.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <Mono className="text-[#252c28]">{humanize(entry.action)}</Mono>
                        <span className="font-mono text-[10px] text-[#8a908a]" title={formatDateTime(entry.createdAt)}>
                          {formatRelative(entry.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] text-[#5d6660]">
                        {entry.actorEmail ?? (entry.actorType === "system" ? "System" : EMPTY_VALUE)}
                        {" · "}
                        {humanize(entry.entityType)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
