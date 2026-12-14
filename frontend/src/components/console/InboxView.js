"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { isAdminRole, useApprovals, useMe } from "@/lib/api/hooks";
import { formatRelative, EMPTY_VALUE } from "@/lib/format";
import { isOpen, requestedByLabel, REMEDIATION_TYPE_LABELS } from "@/lib/remediation";
import { DecisionDialog, StatusBadge } from "./remediationUi";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const FILTERS = [
  ["pending", "Pending"],
  ["all", "All"],
];

/** Pending first, then newest. */
function sortQueue(items) {
  return [...items].sort((a, b) => {
    const pendingOrder = (a.status === "PENDING" ? 0 : 1) - (b.status === "PENDING" ? 0 : 1);
    if (pendingOrder !== 0) return pendingOrder;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

export default function InboxView() {
  const me = useMe();
  const canDecide = isAdminRole(me.data?.role);
  const [filter, setFilter] = useState("pending");
  const [dialog, setDialog] = useState(null);
  const params = filter === "pending"
    ? { status: "PENDING", page: 1, perPage: 100 }
    : { page: 1, perPage: 100 };
  const list = useApprovals(params);
  const rows = useMemo(() => sortQueue(list.data?.items ?? []), [list.data]);

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">approvals</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Decisions waiting on a person.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Rollbacks and notify actions recommended or requested for incidents in your projects. {canDecide ? "Approve or reject here." : "An admin decides; you can see the status."}
          </p>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="tb-seg w-fit" role="group" aria-label="Filter approvals">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} data-on={filter === key} onClick={() => setFilter(key)} className="cursor-pointer whitespace-nowrap">
                {label}
              </button>
            ))}
          </div>
          {list.data && (
            <span className="mono text-[10px] text-[#8a918b]">{list.data.total} {filter === "pending" ? "pending" : "total"}</span>
          )}
        </div>

        <div className="mt-4">
          {list.isPending ? (
            <LoadingState label="Loading approvals…" />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} title="Could not load approvals." />
          ) : rows.length === 0 ? (
            <EmptyState
              title={filter === "pending" ? "Nothing waiting for a decision." : "No approvals yet."}
              description="Recommendations and requests appear here once an incident in one of your projects reaches a decision point."
            />
          ) : (
            <section className="console-panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="data-table min-w-[860px]">
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>Incident</th>
                      <th>Project</th>
                      <th>Type</th>
                      <th>Requested by</th>
                      <th>Status</th>
                      <th className="text-right">Created</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const projectName = row.project?.githubRepoFullName || row.project?.name || EMPTY_VALUE;
                      const canAct = canDecide && row.status === "PENDING" && row.type !== "PROPOSE_PR";
                      return (
                        <tr key={row.id}>
                          <td>
                            {row.incident?.severity ? (
                              <span className={`sev sev--${row.incident.severity}`}>SEV-{row.incident.severity}</span>
                            ) : (
                              EMPTY_VALUE
                            )}
                          </td>
                          <td className="max-w-[300px]">
                            <Link href={`/incidents/${row.incidentId}`} className="text-[12px] text-[#0c1210] hover:underline">
                              {row.incident?.title || row.incidentId}
                            </Link>
                          </td>
                          <td className="mono text-[11px] text-[#5d6660]">{projectName}</td>
                          <td className="text-[12px] text-[#4c544f]">
                            {row.type === "PROPOSE_PR" ? "Propose PR (not available yet)" : REMEDIATION_TYPE_LABELS[row.type] ?? row.type}
                          </td>
                          <td className="text-[11.5px] text-[#5d6660]">{requestedByLabel(row)}</td>
                          <td><StatusBadge status={row.status} /></td>
                          <td className="mono text-right text-[10.5px] text-[#8a918b]">{formatRelative(row.createdAt)}</td>
                          <td className="text-right">
                            {canAct && (
                              <span className="inline-flex gap-1.5">
                                <button type="button" onClick={() => setDialog({ remediation: row, kind: "approve", projectId: row.projectId, projectName })} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0f5f4f]">Approve</button>
                                <button type="button" onClick={() => setDialog({ remediation: row, kind: "reject", projectId: row.projectId, projectName })} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1 text-[11px] text-[#4c544f] hover:bg-white">Reject</button>
                              </span>
                            )}
                            {!canDecide && row.status === "PENDING" && (
                              <span className="mono text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">awaiting admin</span>
                            )}
                            {row.status !== "PENDING" && isOpen(row) && (
                              <span className="mono text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">in progress</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {list.data?.total > rows.length && (
                <p className="mono border-t border-[var(--line)] px-4 py-2 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
                  showing {rows.length} of {list.data.total}
                </p>
              )}
            </section>
          )}
        </div>
      </div>

      {dialog && (
        <DecisionDialog
          remediation={dialog.remediation}
          kind={dialog.kind}
          projectId={dialog.projectId}
          projectName={dialog.projectName}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
