"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useApprovals } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatRelative } from "@/lib/format";
import { isInFlight, requestedByLabel } from "@/lib/remediation";
import { StatusBadge } from "./remediationUi";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

/** What a rollback has produced so far, in words the API actually reports. */
function resultText(row) {
  switch (row.status) {
    case "PENDING":
      return "Awaiting an admin decision";
    case "APPROVED":
      return "Approved, queued to run";
    case "EXECUTING":
      return "Running: deploy, health check and recovery check in progress";
    case "SUCCEEDED":
      return "Succeeded. The incident was resolved.";
    case "FAILED":
      return row.failureReason ? `Failed: ${row.failureReason}` : "Failed. The incident stays open.";
    case "REFUSED":
      return row.failureReason ? `Refused: ${row.failureReason}` : "Refused by safety rules.";
    case "REJECTED":
      return "Rejected. The incident stays open.";
    case "EXPIRED":
      return "Expired before a decision.";
    default:
      return EMPTY_VALUE;
  }
}

export default function RollbacksView() {
  const list = useApprovals({ page: 1, perPage: 100 });
  const rows = useMemo(
    () =>
      (list.data?.items ?? [])
        .filter((r) => r.type === "ROLLBACK")
        .sort((a, b) => {
          const live = (isInFlight(b) ? 1 : 0) - (isInFlight(a) ? 1 : 0);
          return live || new Date(b.createdAt) - new Date(a.createdAt);
        }),
    [list.data]
  );

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">rollbacks</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Rollbacks and their results.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Every rollback request in your projects, with its status and outcome. Running rollbacks refresh every 5 seconds.
          </p>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {list.isPending ? (
          <LoadingState label="Loading rollbacks…" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} title="Could not load rollbacks." />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No rollbacks yet."
            description="A rollback appears here once it is recommended or requested for an incident."
          />
        ) : (
          <section className="console-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="data-table min-w-[900px]">
                <thead>
                  <tr>
                    <th>Incident</th>
                    <th>Project</th>
                    <th>Status</th>
                    <th>Result</th>
                    <th>Requested by</th>
                    <th className="text-right">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="max-w-[260px]">
                        <Link href={`/incidents/${row.incidentId}`} className="text-[12px] text-[#0c1210] hover:underline">
                          {row.incident?.title || row.incidentId}
                        </Link>
                      </td>
                      <td className="mono text-[11px] text-[#5d6660]">{row.project?.githubRepoFullName || EMPTY_VALUE}</td>
                      <td><StatusBadge status={row.status} /></td>
                      <td className="max-w-[360px] text-[11.5px] leading-[1.5] text-[#4c544f]">{resultText(row)}</td>
                      <td className="text-[11.5px] text-[#5d6660]">{requestedByLabel(row)}</td>
                      <td className="mono text-right text-[10.5px] text-[#8a918b]">{formatRelative(row.executionFinishedAt ?? row.updatedAt ?? row.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
