"use client";

import { useMemo, useState } from "react";
import {
  useProjects,
  useReleasesAcrossProjects,
  useTriggerManualCheckMutation,
} from "@/lib/api/hooks";
import {
  EMPTY_VALUE,
  formatDateTime,
  formatRelative,
  humanize,
  shortSha,
} from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const STATUS_COLOR = {
  success: "#0f5f4f",
  failure: "#c1441d",
  error: "#c1441d",
};

function byNewest(a, b) {
  return new Date(b.statusOccurredAt ?? 0) - new Date(a.statusOccurredAt ?? 0);
}

export default function DeploymentsView() {
  const projectsQuery = useProjects({ page: 1, perPage: 100 });
  const projects = projectsQuery.data?.items ?? [];
  const releasesQuery = useReleasesAcrossProjects(projects);
  const triggerCheck = useTriggerManualCheckMutation();
  const [checkingId, setCheckingId] = useState(null);

  const [environment, setEnvironment] = useState("all");
  const [needle, setNeedle] = useState("");

  const environments = useMemo(() => {
    const names = new Set(releasesQuery.items.map((release) => release.environment).filter(Boolean));
    return [...names].sort();
  }, [releasesQuery.items]);

  const rows = useMemo(() => {
    const query = needle.trim().toLowerCase();
    return releasesQuery.items
      .filter((release) => environment === "all" || release.environment === environment)
      .filter(
        (release) =>
          !query ||
          release.sha?.toLowerCase().includes(query) ||
          release.project?.githubRepoFullName?.toLowerCase().includes(query)
      )
      .sort(byNewest);
  }, [releasesQuery.items, environment, needle]);

  const header = (
    <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
      <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">delivery</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Releases across your repositories.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Each row is a GitHub deployment status. Migration rows changed the database schema in that release.
          </p>
        </div>
      </div>
    </div>
  );

  if (projectsQuery.isPending) {
    return (
      <>
        {header}
        <LoadingState label="Loading repositories…" />
      </>
    );
  }
  if (projectsQuery.isError) {
    return (
      <>
        {header}
        <ErrorState error={projectsQuery.error} onRetry={() => projectsQuery.refetch()} title="Could not load repositories." />
      </>
    );
  }

  return (
    <>
      {header}
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {releasesQuery.partial && (
          <p role="alert" className="mb-4 rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] px-3 py-2 text-[12px] text-[#8e371d]">
            Some repositories could not be loaded. The list below may be incomplete.
          </p>
        )}

        <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="tb-seg w-fit" role="group" aria-label="Filter by environment">
            {["all", ...environments].map((env) => (
              <button
                key={env}
                type="button"
                aria-pressed={environment === env}
                data-on={environment === env}
                onClick={() => setEnvironment(env)}
                className="cursor-pointer whitespace-nowrap"
              >
                {env}
              </button>
            ))}
          </div>
          <input
            type="search"
            placeholder="Filter by repository or commit"
            aria-label="Filter releases"
            value={needle}
            onChange={(event) => setNeedle(event.target.value)}
            className="field-input h-8 w-full rounded-[4px] px-2.5 text-[12px] sm:w-[264px]"
          />
        </div>

        <div className="mt-4">
          {releasesQuery.isPending ? (
            <LoadingState label="Loading releases…" />
          ) : releasesQuery.isError ? (
            <ErrorState error={releasesQuery.errors[0]} onRetry={() => releasesQuery.refetch()} title="Could not load releases." />
          ) : rows.length === 0 ? (
            <EmptyState
              title={releasesQuery.items.length === 0 ? "No releases recorded yet." : "No releases match these filters."}
              description={
                releasesQuery.items.length === 0
                  ? "GitHub deployment events appear here after a repository deploys."
                  : undefined
              }
            />
          ) : (
            <section className="console-panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="data-table min-w-[720px]">
                  <thead>
                    <tr>
                      <th>Repository</th>
                      <th>Commit</th>
                      <th>Environment</th>
                      <th>Status</th>
                      <th>Migration</th>
                      <th>Updated</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((release) => {
                      const isChecking = triggerCheck.isPending && checkingId === release.id;
                      return (
                        <tr key={release.id}>
                          <td className="mono text-[11.5px] text-[#0c1210]">
                            {release.project?.githubRepoFullName || EMPTY_VALUE}
                          </td>
                          <td>
                            <span className="mono rounded-[2px] bg-[#f4f2ec] px-1 py-px text-[10px] text-[#5d6660]">
                              {shortSha(release.sha)}
                            </span>
                            {release.description && (
                              <span className="mt-0.5 block max-w-[38ch] truncate text-[10.5px] text-[#8a918b]">
                                {release.description}
                              </span>
                            )}
                          </td>
                          <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#8a918b]">
                            {release.environment || EMPTY_VALUE}
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
                              <span className="dotm" style={{ backgroundColor: STATUS_COLOR[release.status] || "#96680f" }} />
                              {humanize(release.status)}
                            </span>
                          </td>
                          <td>
                            {release.hasMigration ? (
                              <span className="mono rounded-[2px] border border-[#e6d4a9] bg-[#f7f0dc] px-1.5 py-px text-[8.5px] uppercase tracking-[0.1em] text-[#86621a]">
                                migration
                              </span>
                            ) : (
                              <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#a8ada7]">none</span>
                            )}
                          </td>
                          <td className="mono text-[10.5px] text-[#8a918b]" title={formatDateTime(release.statusOccurredAt)}>
                            {formatRelative(release.statusOccurredAt)}
                          </td>
                          <td className="text-right">
                            <button
                              type="button"
                              disabled={isChecking || triggerCheck.isPending}
                              onClick={() => {
                                setCheckingId(release.id);
                                triggerCheck.mutate(release.id, {
                                  onSettled: () => setCheckingId(null),
                                });
                              }}
                              className="mono cursor-pointer rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9.5px] uppercase tracking-[0.08em] text-[#0c1210] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {isChecking ? "Checking…" : "Run check"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {releasesQuery.truncated && (
                <p className="mono border-t border-[var(--line)] px-4 py-2 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
                  showing the newest 100 releases per repository
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
