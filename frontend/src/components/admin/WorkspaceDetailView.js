"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useAdminWorkspace, useRenameAdminWorkspaceMutation, useUpdateUserRoleMutation } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";
import { Badge, PageHeader, Panel, TD_MONO_CLASS, TH_CLASS } from "@/components/admin/AdminUi";

const ROLE_OPTIONS = [
  ["admin", "Admin"],
  ["member", "Member"],
];

/**
 * One workspace, managed from the platform. The platform owner renames it, changes
 * member roles, and opens each of its repositories.
 */
export default function WorkspaceDetailView({ id }) {
  const workspace = useAdminWorkspace(id);
  const rename = useRenameAdminWorkspaceMutation();
  const changeRole = useUpdateUserRoleMutation();
  const queryClient = useQueryClient();

  if (workspace.isPending) return <LoadingState label="Loading workspace…" />;
  if (workspace.isError) {
    return <ErrorState error={workspace.error} onRetry={() => workspace.refetch()} title="Could not load this workspace." />;
  }
  const data = workspace.data;

  async function saveName(event) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!value || value === data.name) return;
    try {
      await rename.mutateAsync({ id: data.id, name: value });
    } catch {
      // The mutation shows the error as a toast.
    }
  }

  async function setRole(userId, role) {
    try {
      await changeRole.mutateAsync({ id: userId, role });
      queryClient.invalidateQueries({ queryKey: ["admin", "workspace", id] });
    } catch {
      // The mutation shows the error as a toast. A team needs at least one admin while it has members.
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="platform administration · workspace"
        title={data.name}
        description={`Created ${formatDateTime(data.createdAt)}. Owned by ${data.owner ? data.owner.name || data.owner.email : EMPTY_VALUE}.`}
      />

      <div className="space-y-6 px-4 py-6 sm:px-8">
        <Panel title="details">
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            <form key={data.name} onSubmit={saveName} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="flex-1">
                <span className="mb-1.5 block font-mono text-[9px] uppercase tracking-[.12em] text-[#8a908a]">workspace name</span>
                <input
                  name="name"
                  defaultValue={data.name}
                  maxLength={120}
                  required
                  className="field-input h-9 w-full rounded-[4px] px-3 text-[12.5px]"
                />
              </label>
              <button
                type="submit"
                disabled={rename.isPending}
                className="h-9 rounded bg-[#111713] px-3.5 font-mono text-[9px] uppercase text-[#f7f6f1] hover:bg-[#176454] disabled:opacity-50"
              >
                {rename.isPending ? "Saving…" : "Save name"}
              </button>
            </form>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
              <dt className="text-[#7a817b]">Onboarding</dt>
              <dd>
                {data.onboardingCompletedAt ? <Badge tone="good">Completed</Badge> : <Badge tone="warn">Not finished</Badge>}
              </dd>
              <dt className="text-[#7a817b]">Owner email</dt>
              <dd className="font-mono text-[11px] text-[#4e5751]">{data.owner?.email ?? EMPTY_VALUE}</dd>
              <dt className="text-[#7a817b]">Members</dt>
              <dd className="font-mono text-[11px] text-[#4e5751]">{data.members.length}</dd>
              <dt className="text-[#7a817b]">Repositories</dt>
              <dd className="font-mono text-[11px] text-[#4e5751]">{data.projects.length}</dd>
            </dl>
          </div>
        </Panel>

        <Panel title={`members · ${data.members.length}`}>
          {data.members.length === 0 ? (
            <EmptyState title="No members." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#e8e5dd]">
                    <th className={TH_CLASS}>Name</th>
                    <th className={TH_CLASS}>Email</th>
                    <th className={TH_CLASS}>Role</th>
                    <th className={TH_CLASS}>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {data.members.map((member) => (
                    <tr key={member.id} className="border-b border-[#ece9e2] last:border-0">
                      <td className="px-4 py-3 font-medium text-[#111713]">{member.name || EMPTY_VALUE}</td>
                      <td className="px-4 py-3 text-[#4e5751]">{member.email}</td>
                      <td className="px-4 py-3">
                        {member.role === "super_admin" ? (
                          <Badge tone="neutral">Owner</Badge>
                        ) : (
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            disabled={changeRole.isPending}
                            onChange={(event) => setRole(member.id, event.target.value)}
                            className="field-input h-8 rounded-[4px] px-2 text-[12px]"
                          >
                            {ROLE_OPTIONS.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className={TD_MONO_CLASS}>{formatDateTime(member.createdAt).split(",")[0]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title={`repositories · ${data.projects.length}`}>
          {data.projects.length === 0 ? (
            <EmptyState title="No repositories connected." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#e8e5dd]">
                    <th className={TH_CLASS}>Repository</th>
                    <th className={TH_CLASS}>Onboarding</th>
                    <th className={TH_CLASS}>Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {data.projects.map((project) => (
                    <tr key={project.id} className="border-b border-[#ece9e2] last:border-0">
                      <td className="px-4 py-3 font-medium text-[#111713]">{project.githubRepoFullName}</td>
                      <td className="px-4 py-3 font-mono text-[10.5px] text-[#6e766e]">{humanize(project.onboardingState)}</td>
                      <td className="px-4 py-3">
                        <Link href={`/repositories/${project.id}`} className="text-[#176454] hover:underline">
                          Open repository
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
