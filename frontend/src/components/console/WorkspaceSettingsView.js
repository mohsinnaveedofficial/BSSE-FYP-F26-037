"use client";

import Link from "next/link";
import SystemSettingsView from "@/components/admin/SystemSettingsView";
import RoleChip from "./RoleChip";
import { ErrorState, LoadingState } from "./QueryStates";
import {
  useGithubInstallation,
  useMe,
  useRenameTeamMutation,
  useTeam,
} from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime } from "@/lib/format";

function Panel({ label, children }) {
  return (
    <section className="console-panel max-w-[760px] overflow-hidden">
      <div className="border-b border-[var(--line)] px-4 py-3">
        <p className="mono-label text-[#8a918b]">{label}</p>
      </div>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-[12px] text-[#5d6660]">{label}</span>
      <span className="text-[12.5px] text-[#0c1210]">{children}</span>
    </div>
  );
}

/**
 * Workspace settings for the signed-in team. Team admins can rename the
 * workspace. Members see the same facts read-only. Everything shown comes from
 * the API.
 */
function TeamWorkspaceSettings() {
  const { data: me } = useMe();
  const team = useTeam();
  const github = useGithubInstallation();
  const rename = useRenameTeamMutation();
  const canManage = me?.role === "admin";

  if (team.isPending) {
    return <LoadingState label="Loading workspace…" />;
  }
  if (team.isError) {
    return <ErrorState error={team.error} onRetry={() => team.refetch()} title="Could not load workspace settings." />;
  }

  const { team: workspace, members, invitations } = team.data;
  const owner = members.find((member) => member.id === workspace.ownerId);

  async function saveName(event) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!value || value === workspace.name) return;
    try {
      await rename.mutateAsync(value);
    } catch {
      // The mutation already shows the error as a toast.
    }
  }

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">settings · workspace</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            {workspace.name}
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            {canManage
              ? "Your team workspace. Rename it here. Invite people and manage repositories from their own pages."
              : "Your team workspace. Only team admins can change these settings."}
          </p>
        </div>
      </div>

      <div className="space-y-5 px-4 py-5 lg:px-8 lg:py-6">
        <Panel label="general">
          {canManage ? (
            <form key={workspace.name} onSubmit={saveName} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="flex-1">
                <span className="mono-label mb-1.5 block text-[#8a918b]">workspace name</span>
                <input
                  name="name"
                  defaultValue={workspace.name}
                  maxLength={120}
                  required
                  className="field-input h-9 w-full rounded-[4px] px-3 text-[12.5px]"
                />
              </label>
              <button
                type="submit"
                disabled={rename.isPending}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-[4px] bg-[#0c1210] px-3.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:opacity-60"
              >
                {rename.isPending ? "Saving…" : "Save name"}
              </button>
            </form>
          ) : (
            <Row label="Workspace name">{workspace.name}</Row>
          )}
          <div className="mt-3 divide-y divide-[var(--line)] border-t border-[var(--line)]">
            <Row label="Created">{formatDateTime(workspace.createdAt)}</Row>
            <Row label="Owner">
              {owner ? `${owner.name || owner.email} · ${owner.email}` : EMPTY_VALUE}
            </Row>
            <Row label="Your role">
              <RoleChip role={me?.role} />
            </Row>
          </div>
        </Panel>

        <Panel label="setup">
          <div className="divide-y divide-[var(--line)]">
            <Row label="Onboarding">
              {workspace.onboardingCompletedAt ? (
                <>Completed {formatDateTime(workspace.onboardingCompletedAt)}</>
              ) : (
                <span className="text-[#86621a]">Not finished</span>
              )}
            </Row>
          </div>
          {!workspace.onboardingCompletedAt && canManage && (
            <Link
              href="/onboarding"
              className="mt-3 inline-flex h-8 items-center rounded-[4px] border border-[var(--line-strong)] px-3 text-[12px] text-[#0c1210] hover:bg-white"
            >
              Finish setup
            </Link>
          )}
        </Panel>

        <Panel label="people">
          <div className="divide-y divide-[var(--line)]">
            <Row label="Members">{members.length}</Row>
            <Row label="Pending invitations">{canManage ? invitations.length : EMPTY_VALUE}</Row>
          </div>
          <Link href="/settings/members" className="mt-3 inline-flex text-[12px] text-[#0f5f4f] hover:underline">
            Manage members
          </Link>
        </Panel>

        <Panel label="github">
          {github.isPending ? (
            <p className="text-[12.5px] text-[#7a817b]">Checking GitHub…</p>
          ) : github.isError ? (
            <p className="text-[12.5px] text-[#c1441d]">Could not check the GitHub App status.</p>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              <Row label="GitHub account">{github.data.connected ? `@${github.data.login}` : "Not connected"}</Row>
              <Row label="OpsIntel app">{github.data.installed ? "Installed" : "Not installed"}</Row>
            </div>
          )}
          <Link href="/integrations" className="mt-3 inline-flex text-[12px] text-[#0f5f4f] hover:underline">
            Open integrations
          </Link>
        </Panel>
      </div>
    </>
  );
}

/** Platform owners have no workspace, so their settings page shows the whole platform's settings. */
export default function WorkspaceSettingsView() {
  const { data: me, isPending } = useMe();
  if (isPending) return <LoadingState label="Loading settings…" />;
  if (me?.role === "super_admin") return <SystemSettingsView />;
  return <TeamWorkspaceSettings />;
}
