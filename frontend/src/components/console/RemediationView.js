"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useApprovals } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatRelative } from "@/lib/format";
import { formatUncalibratedScore, REMEDIATION_TYPE_LABELS } from "@/lib/remediation";
import { StatusBadge } from "./remediationUi";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const TYPE_FILTERS = [
  ["ALL", "All"],
  ["ROLLBACK", "Rollback"],
  ["NOTIFY_ONLY", "Notify only"],
  ["PROPOSE_PR", "Propose PR"],
];

export default function RemediationView() {
  const [type, setType] = useState("ALL");
  const list = useApprovals({ page: 1, perPage: 100 });
  const rows = useMemo(
    () =>
      (list.data?.items ?? [])
        .filter((r) => r.recommendedBy === "system")
        .filter((r) => type === "ALL" || r.type === type)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [list.data, type]
  );

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">recommendations</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            What OpsIntel recommends.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Rule-based recommendations for incidents. Each score is uncalibrated and is not a probability. Open an incident to see the reasons and safety checks.
          </p>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="tb-seg w-fit" role="group" aria-label="Filter by recommendation type">
          {TYPE_FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={type === key} data-on={type === key} onClick={() => setType(key)} className="cursor-pointer whitespace-nowrap">
              {label}
            </button>
          ))}
        </div>

        <div className="mt-4">
          {list.isPending ? (
            <LoadingState label="Loading recommendations…" />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} title="Could not load recommendations." />
          ) : rows.length === 0 ? (
            <EmptyState
              title="No recommendations yet."
              description="OpsIntel records a recommendation when an incident reaches a decision point with ranked suspects."
            />
          ) : (
            <section className="console-panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="data-table min-w-[860px]">
                  <thead>
                    <tr>
                      <th>Incident</th>
                      <th>Project</th>
                      <th>Recommendation</th>
                      <th>Score</th>
                      <th>Main reason</th>
                      <th>Safety</th>
                      <th>Status</th>
                      <th className="text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const firstReason = row.reasons?.[0]?.detail;
                      const firstBlock = row.safetyBlocks?.[0]?.message;
                      return (
                        <tr key={row.id}>
                          <td className="max-w-[260px]">
                            <Link href={`/incidents/${row.incidentId}`} className="text-[12px] text-[#0c1210] hover:underline">
                              {row.incident?.title || row.incidentId}
                            </Link>
                          </td>
                          <td className="mono text-[11px] text-[#5d6660]">{row.project?.githubRepoFullName || EMPTY_VALUE}</td>
                          <td className="text-[12px] text-[#0c1210]">
                            {row.type === "PROPOSE_PR" ? "Propose PR (not available yet)" : REMEDIATION_TYPE_LABELS[row.type]}
                          </td>
                          <td className="mono text-[10px] text-[#5d6660]">
                            {typeof row.confidence === "number" ? row.confidence.toFixed(2) : EMPTY_VALUE}
                            <span className="block text-[8.5px] text-[#a8ada7]">uncalibrated</span>
                          </td>
                          <td className="max-w-[320px] text-[11.5px] leading-[1.45] text-[#4c544f]">{firstReason || EMPTY_VALUE}</td>
                          <td className="max-w-[240px] text-[11px] text-[#8e371d]">
                            {firstBlock || <span className="text-[#a8ada7]">none</span>}
                          </td>
                          <td><StatusBadge status={row.status} /></td>
                          <td className="mono text-right text-[10.5px] text-[#8a918b]" title={formatUncalibratedScore(row.confidence)}>
                            {formatRelative(row.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
