"use client";

import Link from "next/link";
import {
  useIncidentsAcrossProjects,
  useProjects,
  useMetricsAcrossProjects,
  useReleasesAcrossProjects,
} from "@/lib/api/hooks";
import {
  EMPTY_VALUE,
  formatDuration,
  formatRelative,
  humanize,
  median,
  shortSha,
} from "@/lib/format";
import { EmptyState, ErrorState, LoadingState, NoDataYet } from "./QueryStates";
import { fleetServerErrorRate } from "@/lib/monitoring";

const CLOSED_STATES = new Set(["RESOLVED", "DISMISSED"]);
const FAILED_DEPLOY_STATUSES = new Set(["failure", "error"]);
const RECENT_LIMIT = 8;

/**
 * Overview numbers computed only from fetched projects, releases and incidents.
 * A value is null when its denominator is zero, so the UI shows "No data yet".
 */
export function computeOverviewStats(releases, incidents) {
  const succeeded = releases.filter((release) => release.status === "success").length;
  const failed = releases.filter((release) => FAILED_DEPLOY_STATUSES.has(release.status)).length;
  const finished = succeeded + failed;

  const releaseIdsWithIncident = new Set(
    incidents.map((incident) => incident.releaseId).filter(Boolean)
  );
  const releasesWithIncident = releases.filter((release) =>
    releaseIdsWithIncident.has(release.id)
  ).length;

  const restoreTimes = incidents
    .filter((incident) => incident.resolvedAt && incident.detectedAt)
    .map((incident) => new Date(incident.resolvedAt) - new Date(incident.detectedAt))
    .filter((ms) => ms >= 0);

  return {
    deploySuccess: finished ? succeeded / finished : null,
    deploySuccessNote: `${succeeded} of ${finished} finished deploys`,
    changeFailure: releases.length ? releasesWithIncident / releases.length : null,
    changeFailureNote: `${releasesWithIncident} of ${releases.length} releases had an incident`,
    openIncidents: incidents.filter((incident) => !CLOSED_STATES.has(incident.state)).length,
    medianRestoreMs: median(restoreTimes),
    restoreSamples: restoreTimes.length,
  };
}

function byNewest(field) {
  return (a, b) => new Date(b[field] ?? 0) - new Date(a[field] ?? 0);
}

function StatCell({ label, value, note, color }) {
  return (
    <div className="stat-cell">
      <p className="mono text-[9px] uppercase tracking-[0.15em] text-[#8a918b]">{label}</p>
      <div className="mt-1.5 text-[21px] font-medium leading-none tracking-[-0.02em] text-[#0c1210]">
        {value}
      </div>
      <p className="mono mt-2 text-[9.5px] tracking-[0.03em]" style={{ color: color || "#8a918b" }}>
        {note}
      </p>
    </div>
  );
}

function Panel({ label, right = null, children }) {
  return (
    <section className="console-panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
        <span className="mono-label text-[#8a918b]">{label}</span>
        {right}
      </div>
      {children}
    </section>
  );
}

export default function DashboardView() {
  const projectsQuery = useProjects({ page: 1, perPage: 100 });
  const projects = projectsQuery.data?.items ?? [];
  const incidentsQuery = useIncidentsAcrossProjects(projects);
  const releasesQuery = useReleasesAcrossProjects(projects);
  const metricsQuery = useMetricsAcrossProjects(projects, "1h");
  const errorRate = fleetServerErrorRate(metricsQuery.responses);

  const projectsLoading = projectsQuery.isPending;
  const dataLoading = projectsLoading || incidentsQuery.isPending || releasesQuery.isPending;
  const stats = computeOverviewStats(releasesQuery.items, incidentsQuery.items);
  const partialFailure = incidentsQuery.partial || releasesQuery.partial;

  const recentIncidents = [...incidentsQuery.items].sort(byNewest("detectedAt")).slice(0, RECENT_LIMIT);
  const recentReleases = [...releasesQuery.items].sort(byNewest("statusOccurredAt")).slice(0, RECENT_LIMIT);

  const pendingValue = "…";
  const percent = (value) => (value == null ? <NoDataYet /> : `${(value * 100).toFixed(1)}%`);

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">workspace overview</span>
              {!projectsLoading && (
                <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                  {projects.length} {projects.length === 1 ? "repository" : "repositories"} connected
                </span>
              )}
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Operations, in one frame.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Deploys and incidents across your connected repositories. Figures show only what OpsIntel has recorded.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <Link
              href="/repositories"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-git-repository-line text-[13px]" />
              Connect repository
            </Link>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {partialFailure && (
          <p role="alert" className="mb-4 rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] px-3 py-2 text-[12px] text-[#8e371d]">
            Some repositories could not be loaded. Figures below may be incomplete.
          </p>
        )}

        {projectsQuery.isError ? (
          <ErrorState error={projectsQuery.error} onRetry={() => projectsQuery.refetch()} title="Could not load repositories." />
        ) : projectsLoading ? (
          <LoadingState label="Loading overview…" />
        ) : projects.length === 0 ? (
          <EmptyState
            title="No repositories connected yet."
            description="Connect a repository to see deploys, incidents and delivery metrics here."
            action={
              <Link href="/repositories" className="mono cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#f4f2ec] hover:bg-[#0f5f4f]">
                Connect a repository
              </Link>
            }
          />
        ) : (
          <>
            <div className="stat-strip grid-cols-2 lg:grid-cols-5">
              <StatCell
                label="deploy success"
                value={dataLoading ? pendingValue : percent(stats.deploySuccess)}
                note={dataLoading ? "" : stats.deploySuccessNote}
                color="#0f5f4f"
              />
              <StatCell
                label="change failure"
                value={dataLoading ? pendingValue : percent(stats.changeFailure)}
                note={dataLoading ? "" : stats.changeFailureNote}
                color="#c1441d"
              />
              <StatCell
                label="open incidents"
                value={incidentsQuery.isPending ? pendingValue : stats.openIncidents}
                note={incidentsQuery.truncated ? "newest 100 per repository" : "all recorded incidents"}
                color="#96680f"
              />
              <StatCell
                label="median restore"
                value={dataLoading ? pendingValue : stats.medianRestoreMs == null ? <NoDataYet /> : formatDuration(stats.medianRestoreMs)}
                note={dataLoading ? "" : `${stats.restoreSamples} resolved incidents`}
                color="#4c544f"
              />
              <StatCell
                label="error rate"
                value={metricsQuery.isPending ? pendingValue : percent(errorRate)}
                note={metricsQuery.isPending ? "" : `last hour · ${metricsQuery.responses.length} of ${projects.length} projects`}
              />
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <Panel label="recent incidents">
                  {incidentsQuery.isError ? (
                    <ErrorState error={incidentsQuery.errors[0]} onRetry={() => incidentsQuery.refetch()} title="Could not load incidents." />
                  ) : incidentsQuery.isPending ? (
                    <LoadingState label="Loading incidents…" />
                  ) : recentIncidents.length === 0 ? (
                    <p className="px-4 py-6 text-[12px] text-[#5d6660]">No incidents recorded.</p>
                  ) : (
                    <ul>
                      {recentIncidents.map((incident) => (
                        <li key={incident.id} className="border-b border-[var(--line)] last:border-0">
                          <Link href={`/incidents/${incident.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white">
                            <span className={`sev sev--${incident.severity}`}>SEV-{incident.severity}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12.5px] text-[#0c1210]">{incident.title}</span>
                              <span className="mono mt-0.5 block truncate text-[9.5px] uppercase tracking-[0.06em] text-[#8a918b]">
                                {incident.project?.githubRepoFullName || EMPTY_VALUE} · {humanize(incident.state)}
                              </span>
                            </span>
                            <span className="mono hidden text-[9.5px] text-[#a8ada7] sm:block">
                              {formatRelative(incident.detectedAt)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>

              <Panel label="repositories">
                <ul>
                  {projects.map((project) => (
                    <li key={project.id} className="border-b border-[var(--line)] last:border-0">
                      <Link href={`/repositories/${project.id}`} className="flex items-center gap-2 px-4 py-2.5 transition-colors hover:bg-white">
                        <i className="ri-git-repository-line text-[12px] text-[#a0a6a0]" />
                        <span className="mono min-w-0 flex-1 truncate text-[11.5px] text-[#0c1210]">
                          {project.githubRepoFullName}
                        </span>
                        <span className="mono text-[9px] uppercase tracking-[0.06em] text-[#a8ada7]">
                          {project.stack && project.stack !== "UNKNOWN" ? project.stack : "undetected"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>

            <div className="mt-5">
              <Panel label="recent releases" right={<Link href="/deployments" className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">all deployments</Link>}>
                {releasesQuery.isError ? (
                  <ErrorState error={releasesQuery.errors[0]} onRetry={() => releasesQuery.refetch()} title="Could not load releases." />
                ) : releasesQuery.isPending ? (
                  <LoadingState label="Loading releases…" />
                ) : recentReleases.length === 0 ? (
                  <p className="px-4 py-6 text-[12px] text-[#5d6660]">No deployments recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="data-table min-w-[620px]">
                      <thead>
                        <tr>
                          <th>Repository</th>
                          <th>Commit</th>
                          <th>Environment</th>
                          <th>Status</th>
                          <th className="text-right">Updated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentReleases.map((release) => (
                          <tr key={release.id}>
                            <td className="mono text-[11.5px] text-[#0c1210]">{release.project?.githubRepoFullName || EMPTY_VALUE}</td>
                            <td className="mono text-[11.5px] text-[#5d6660]">{shortSha(release.sha)}</td>
                            <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#8a918b]">{release.environment || EMPTY_VALUE}</td>
                            <td className="text-[12px] text-[#4c544f]">{humanize(release.status)}</td>
                            <td className="mono text-right text-[10.5px] text-[#8a918b]">{formatRelative(release.statusOccurredAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </div>
          </>
        )}
      </div>
    </>
  );
}
