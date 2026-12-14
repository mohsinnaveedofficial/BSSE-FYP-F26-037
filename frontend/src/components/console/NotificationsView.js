"use client";

import Link from "next/link";
import { useState } from "react";
import { useNotificationDeliveries, useProjects } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, formatRelative, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const PAGE_SIZE = 30;

const STATUS_STYLE = {
  SENT: "text-[#0f5f4f]",
  PENDING: "text-[#96680f]",
  FAILED: "text-[#c1441d]",
};

export default function NotificationsView() {
  const projectsQuery = useProjects({ page: 1, perPage: 100 });
  const projects = projectsQuery.data?.items ?? [];
  const [selectedId, setSelectedId] = useState("");
  // Falls back to the first repository when the chosen one is no longer listed.
  const activeId = projects.some((p) => p.id === selectedId) ? selectedId : projects[0]?.id || "";

  const deliveries = useNotificationDeliveries(activeId, { page: 1, perPage: PAGE_SIZE });
  const items = deliveries.data?.items ?? [];
  const total = deliveries.data?.total;

  return (
    <>
      <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">notifications</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              What was sent, and to whom.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Telegram and email deliveries for each repository. Change routing on the repository&apos;s
              notifications tab.
            </p>
          </div>
          {projects.length > 0 && (
            <select
              aria-label="Select repository"
              value={activeId}
              onChange={(event) => setSelectedId(event.target.value)}
              className="field-input h-8 rounded-[4px] px-2.5 text-[12px]"
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.githubRepoFullName}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {projectsQuery.isPending ? (
          <LoadingState label="Loading repositories…" />
        ) : projectsQuery.isError ? (
          <ErrorState error={projectsQuery.error} onRetry={() => projectsQuery.refetch()} title="Could not load repositories." />
        ) : projects.length === 0 ? (
          <EmptyState
            title="No repositories connected."
            description="Notifications are sent per repository. Connect one to start receiving alerts."
            action={
              <Link href="/repositories" className="mono cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#f4f2ec] hover:bg-[#0f5f4f]">
                Connect a repository
              </Link>
            }
          />
        ) : (
          <section className="console-panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
              <span className="mono-label text-[#8a918b]">deliveries</span>
              {activeId && (
                <Link
                  href={`/repositories/${activeId}`}
                  className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline"
                >
                  configure routing
                </Link>
              )}
            </div>
            {deliveries.isPending ? (
              <LoadingState label="Loading deliveries…" />
            ) : deliveries.isError ? (
              <ErrorState error={deliveries.error} onRetry={() => deliveries.refetch()} title="Could not load deliveries." />
            ) : items.length === 0 ? (
              <EmptyState
                title="No notifications sent yet."
                description="Deliveries appear once an incident is detected or a test notification is sent."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="data-table min-w-[720px]">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>Channel</th>
                        <th>Recipient</th>
                        <th>Status</th>
                        <th>Error</th>
                        <th className="text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((delivery) => (
                        <tr key={delivery.id}>
                          <td className="mono text-[10.5px] text-[#0c1210]">{humanize(delivery.type)}</td>
                          <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#5d6660]">
                            {humanize(delivery.channel)}
                          </td>
                          <td className="max-w-[220px] truncate text-[11.5px] text-[#4c544f]">{delivery.recipient || EMPTY_VALUE}</td>
                          <td className={`mono text-[10px] uppercase tracking-[0.08em] ${STATUS_STYLE[delivery.status] || "text-[#5d6660]"}`}>
                            {humanize(delivery.status)}
                            {delivery.attempts > 1 && <span className="ml-1 text-[#a8ada7]">×{delivery.attempts}</span>}
                          </td>
                          <td className="max-w-[260px] truncate text-[11px] text-[#8e371d]">{delivery.error || EMPTY_VALUE}</td>
                          <td className="mono text-right text-[10.5px] text-[#8a918b]" title={formatDateTime(delivery.createdAt)}>
                            {formatRelative(delivery.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {total != null && total > items.length && (
                  <p className="mono border-t border-[var(--line)] px-4 py-2 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
                    showing {items.length} of {total}
                  </p>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </>
  );
}
