"use client";

import { useState } from "react";
import { useAdminAudit } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";
import { PageHeader, Panel, Pager, TD_MONO_CLASS, TH_CLASS } from "@/components/admin/AdminUi";

const PER_PAGE = 30;

function shortId(id) {
  return id ? id.slice(0, 8) : EMPTY_VALUE;
}

function ChangeDetails({ before, after }) {
  if (!before && !after) return <span className="text-[#a8ada7]">{EMPTY_VALUE}</span>;
  return (
    <details className="text-[11px]">
      <summary className="cursor-pointer text-[#176454]">View change</summary>
      <pre className="mt-2 max-h-56 max-w-[420px] overflow-auto rounded bg-[#f4f2ec] p-2 font-mono text-[10px] text-[#3f4840]">
        {JSON.stringify({ before, after }, null, 2)}
      </pre>
    </details>
  );
}

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const audit = useAdminAudit({ page, perPage: PER_PAGE });
  const data = audit.data;

  return (
    <>
      <PageHeader
        eyebrow="platform administration · activity"
        title="Activity logs."
        description="Every recorded action across all workspaces and the platform, newest first. Covers repository ownership changes, remediation decisions and fix attempts. Role changes are not recorded yet. Entries are never edited or deleted."
      />

      <div className="px-4 py-6 sm:px-8">
        {audit.isPending ? (
          <LoadingState label="Loading audit log…" />
        ) : audit.isError ? (
          <ErrorState error={audit.error} onRetry={() => audit.refetch()} title="Could not load the audit log." />
        ) : (
          <Panel title={`${data.total} entr${data.total === 1 ? "y" : "ies"}`}>
            {data.items.length === 0 ? (
              <EmptyState title="No audit entries yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#e8e5dd]">
                      <th className={TH_CLASS}>When</th>
                      <th className={TH_CLASS}>Action</th>
                      <th className={TH_CLASS}>Entity</th>
                      <th className={TH_CLASS}>Actor</th>
                      <th className={TH_CLASS}>Project</th>
                      <th className={TH_CLASS}>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((entry) => (
                      <tr key={entry.id} className="border-b border-[#ece9e2] align-top last:border-0">
                        <td className={TD_MONO_CLASS} title={formatDateTime(entry.createdAt)}>
                          {formatDateTime(entry.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-medium text-[#252c28]">{humanize(entry.action)}</td>
                        <td className="px-4 py-3 text-[#4e5751]">
                          {humanize(entry.entityType)}
                          <span className="block font-mono text-[10px] text-[#8a908a]">{shortId(entry.entityId)}</span>
                        </td>
                        <td className="px-4 py-3 text-[#4e5751]">
                          {entry.actorEmail ?? (entry.actorType === "system" ? "System" : EMPTY_VALUE)}
                        </td>
                        <td className={TD_MONO_CLASS}>{shortId(entry.projectId)}</td>
                        <td className="px-4 py-3">
                          <ChangeDetails before={entry.before} after={entry.after} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={page} perPage={PER_PAGE} total={data.total} onPage={setPage} isFetching={audit.isFetching} />
          </Panel>
        )}
      </div>
    </>
  );
}
