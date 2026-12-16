"use client";

import { useState } from "react";
import Link from "next/link";
import { useAdminWorkspaces } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, formatRelative } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";
import { Badge, PageHeader, Panel, Pager, TD_MONO_CLASS, TH_CLASS } from "@/components/admin/AdminUi";

const PER_PAGE = 30;

export default function WorkspacesPage() {
  const [page, setPage] = useState(1);
  const workspaces = useAdminWorkspaces({ page, perPage: PER_PAGE });
  const data = workspaces.data;

  return (
    <>
      <PageHeader
        eyebrow="platform administration · workspaces"
        title="Workspaces."
        description="Every team workspace on this instance, with its admin, size and onboarding state. Platform owners do not appear here because they have no workspace."
      />

      <div className="px-4 py-6 sm:px-8">
        {workspaces.isPending ? (
          <LoadingState label="Loading workspaces…" />
        ) : workspaces.isError ? (
          <ErrorState error={workspaces.error} onRetry={() => workspaces.refetch()} title="Could not load workspaces." />
        ) : (
          <Panel title={`${data.total} workspace${data.total === 1 ? "" : "s"}`}>
            {data.items.length === 0 ? (
              <EmptyState title="No workspaces yet." description="A workspace is created when a team admin signs up." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#e8e5dd]">
                      <th className={TH_CLASS}>Workspace</th>
                      <th className={TH_CLASS}>Admin</th>
                      <th className={TH_CLASS}>Members</th>
                      <th className={TH_CLASS}>Repositories</th>
                      <th className={TH_CLASS}>Onboarding</th>
                      <th className={TH_CLASS}>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((workspace) => (
                      <tr key={workspace.id} className="border-b border-[#ece9e2] last:border-0">
                        <td className="px-4 py-3 font-medium text-[#111713]">
                          <Link href={`/admin/workspaces/${workspace.id}`} className="hover:text-[#176454] hover:underline">
                            {workspace.name}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-[#252c28]">{workspace.owner.name || EMPTY_VALUE}</p>
                          <p className="font-mono text-[10px] text-[#8a908a]">{workspace.owner.email}</p>
                        </td>
                        <td className={TD_MONO_CLASS}>{workspace.memberCount}</td>
                        <td className={TD_MONO_CLASS}>{workspace.projectCount}</td>
                        <td className="px-4 py-3">
                          {workspace.onboardingCompletedAt ? (
                            <Badge tone="good">Completed</Badge>
                          ) : (
                            <Badge tone="warn">Not finished</Badge>
                          )}
                        </td>
                        <td className={TD_MONO_CLASS} title={formatDateTime(workspace.createdAt)}>
                          {formatRelative(workspace.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={page} perPage={PER_PAGE} total={data.total} onPage={setPage} isFetching={workspaces.isFetching} />
          </Panel>
        )}
      </div>
    </>
  );
}
