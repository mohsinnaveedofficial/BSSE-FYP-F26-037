"use client";

import { useEffect, useMemo, useState } from "react";
import {
  useMe,
  useUpdateUserRoleMutation,
  useUsers,
} from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import { EMPTY_VALUE, formatDateTime, formatRelative } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";

const ROLE_OPTIONS = [
  {
    value: "super_admin",
    label: "Super admin",
    description: "Full platform access, including changing any account's role.",
  },
  {
    value: "admin",
    label: "Admin",
    description: "Manages team invitations and reviews webhook delivery failures.",
  },
  {
    value: "member",
    label: "Member",
    description: "Reads projects, deployments and incidents.",
  },
];

const ROLE_LABEL = Object.fromEntries(ROLE_OPTIONS.map((option) => [option.value, option.label]));

function Mono({ children, className = "" }) {
  return <span className={`font-mono text-[10px] uppercase tracking-[.14em] ${className}`}>{children}</span>;
}

function RoleBadge({ role }) {
  const tone =
    role === "super_admin"
      ? "border-[#111713] bg-[#111713] text-white"
      : role === "admin"
        ? "border-[#b9d3c8] bg-[#edf4ef] text-[#176454]"
        : "border-[#e2dfd7] bg-[#faf9f5] text-[#6e766e]";
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[.1em] ${tone}`}>
      {ROLE_LABEL[role] ?? role ?? EMPTY_VALUE}
    </span>
  );
}

function SummaryCard({ label, value, note }) {
  return (
    <div className="rounded-lg border border-[#e1ded6] bg-[#fbfaf6] p-4">
      <Mono className="text-[#8a908a]">{label}</Mono>
      <p className="mt-2 text-[22px] font-medium leading-none text-[#111713]">{value}</p>
      <p className="mt-2 text-[11px] text-[#7a817b]">{note}</p>
    </div>
  );
}

function RoleDialog({ account, onClose }) {
  const [selectedRole, setSelectedRole] = useState(account.role);
  const [saveError, setSaveError] = useState("");
  const updateRole = useUpdateUserRoleMutation();
  const changed = selectedRole !== account.role;

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function save() {
    setSaveError("");
    try {
      await updateRole.mutateAsync({ id: account.id, role: selectedRole });
      onClose();
    } catch (error) {
      setSaveError(normalizeApiError(error).message);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0d1310]/45 px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="role-dialog-title"
        className="w-full max-w-md rounded-xl border border-[#ddd9d0] bg-[#fbfaf6] p-5 shadow-2xl"
      >
        <Mono className="text-[#8a908a]">change role</Mono>
        <h2 id="role-dialog-title" className="mt-1 text-[17px] font-medium text-[#111713]">
          {account.name || account.email}
        </h2>
        <p className="mt-1 text-[12px] text-[#7a817b]">{account.email}</p>

        <div className="mt-4 grid gap-2" role="radiogroup" aria-label="Account role">
          {ROLE_OPTIONS.map((option) => {
            const on = selectedRole === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setSelectedRole(option.value)}
                className={`cursor-pointer rounded-md border p-3 text-left transition-colors ${on ? "border-[#176454] bg-[#edf4ef]" : "border-[#e2dfd7] bg-white hover:border-[#aebdb2]"
                  }`}
              >
                <span className="block text-[12.5px] font-medium text-[#111713]">{option.label}</span>
                <span className="mt-0.5 block text-[11px] leading-[1.5] text-[#6e766e]">{option.description}</span>
              </button>
            );
          })}
        </div>

        {changed && (
          <p className="mt-3 text-[11px] leading-[1.5] text-[#8e371d]">
            This replaces the current {ROLE_LABEL[account.role]} role. The change applies on the next request.
          </p>
        )}
        {saveError && (
          <p role="alert" className="mt-3 text-[11px] text-[#c1441d]">
            {saveError}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={updateRole.isPending}
            className="h-8 rounded border border-[#dcd9d1] px-3 font-mono text-[9px] uppercase text-[#59615a] hover:bg-white disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!changed || updateRole.isPending}
            className="h-8 rounded bg-[#111713] px-3 font-mono text-[9px] uppercase text-[#f7f6f1] hover:bg-[#176454] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {updateRole.isPending ? "Saving…" : "Save role"}
          </button>
        </div>
      </section>
    </div>
  );
}

export default function UsersPage() {
  const me = useMe();
  const canManage = me.data?.role === "super_admin";
  const users = useUsers({ enabled: canManage });

  const [roleFilter, setRoleFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);

  const accounts = useMemo(() => users.data ?? [], [users.data]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return accounts.filter((account) => {
      const roleMatches = roleFilter === "all" || account.role === roleFilter;
      const searchMatches =
        !needle ||
        account.name?.toLowerCase().includes(needle) ||
        account.email?.toLowerCase().includes(needle) ||
        account.githubLogin?.toLowerCase().includes(needle);
      return roleMatches && searchMatches;
    });
  }, [accounts, roleFilter, search]);

  const countByRole = (role) => accounts.filter((account) => account.role === role).length;

  const header = (
    <div className="border-b border-[#e1ded6] bg-[#fbfaf6] px-4 py-5 sm:px-8 sm:py-6">
      <Mono className="text-[#8a908a]">platform administration · accounts</Mono>
      <h1 className="mt-2 text-[26px] font-medium tracking-[-0.02em] text-[#111713]">Accounts and roles.</h1>
      <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
        Every account holds one role. Only super admins can change roles.
      </p>
    </div>
  );

  if (me.isPending) {
    return (
      <>
        {header}
        <LoadingState label="Checking access…" />
      </>
    );
  }

  if (!canManage) {
    return (
      <>
        {header}
        <EmptyState
          title="Super admins only."
          description="Account roles can only be viewed and changed by a super admin."
        />
      </>
    );
  }

  return (
    <>
      {header}
      <div className="space-y-6 px-4 py-6 sm:px-8">
        {users.isPending ? (
          <LoadingState label="Loading accounts…" />
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => users.refetch()} title="Could not load accounts." />
        ) : (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label="accounts" value={accounts.length} note="registered users" />
              <SummaryCard label="super admins" value={countByRole("super_admin")} note="full platform access" />
              <SummaryCard label="admins" value={countByRole("admin")} note="team and webhook access" />
              <SummaryCard label="members" value={countByRole("member")} note="read access" />
            </section>

            <section className="overflow-hidden rounded-lg border border-[#e1ded6] bg-[#fbfaf6]">
              <div className="flex flex-col gap-3 border-b border-[#e8e5dd] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div role="group" aria-label="Role filter" className="flex flex-wrap gap-1 rounded-md border border-[#e1ded6] bg-[#f4f2ec] p-1">
                  {[["all", "All roles"], ...ROLE_OPTIONS.map((o) => [o.value, o.label])].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRoleFilter(value)}
                      aria-pressed={roleFilter === value}
                      className={`rounded-[4px] px-2.5 py-1.5 font-mono text-[8.5px] uppercase tracking-[.08em] transition-colors ${roleFilter === value ? "bg-[#111713] text-[#faf9f5]" : "text-[#7d847e] hover:text-[#222a24]"
                        }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name, email or GitHub login"
                  aria-label="Search accounts"
                  className="h-8 w-full rounded-md border border-[#e1ded6] bg-white px-3 text-[12px] outline-none focus:border-[#176454] sm:w-[280px]"
                />
              </div>

              {visible.length === 0 ? (
                <EmptyState
                  title={accounts.length === 0 ? "No accounts yet." : "No accounts match these filters."}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#e8e5dd] text-[#8a908a]">
                        <th className="px-4 py-3 font-mono text-[9px] font-normal uppercase tracking-[.12em]">Account</th>
                        <th className="px-4 py-3 font-mono text-[9px] font-normal uppercase tracking-[.12em]">Role</th>
                        <th className="px-4 py-3 font-mono text-[9px] font-normal uppercase tracking-[.12em]">Email</th>
                        <th className="px-4 py-3 font-mono text-[9px] font-normal uppercase tracking-[.12em]">Joined</th>
                        <th className="px-4 py-3 font-mono text-[9px] font-normal uppercase tracking-[.12em]">Last update</th>
                        <th className="px-4 py-3" aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((account) => {
                        const own = account.id === me.data?.id;
                        return (
                          <tr key={account.id} className="border-b border-[#ece9e2] last:border-0">
                            <td className="px-4 py-3">
                              <p className="font-medium text-[#111713]">{account.name || EMPTY_VALUE}</p>
                              <p className="font-mono text-[10px] text-[#8a908a]">
                                {account.githubLogin ? `@${account.githubLogin}` : "no GitHub link"}
                                {own && " · you"}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <RoleBadge role={account.role} />
                            </td>
                            <td className="px-4 py-3 text-[#4e5751]">
                              {account.email}
                              {!account.isEmailVerified && (
                                <span className="ml-2 font-mono text-[8.5px] uppercase text-[#a54b32]">unverified</span>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono text-[10.5px] text-[#6e766e]" title={formatDateTime(account.createdAt)}>
                              {formatDateTime(account.createdAt).split(",")[0]}
                            </td>
                            <td className="px-4 py-3 font-mono text-[10.5px] text-[#6e766e]">
                              {formatRelative(account.updatedAt)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setEditing(account)}
                                disabled={own}
                                title={own ? "You cannot change your own role." : undefined}
                                className="h-7 rounded border border-[#dcd9d1] px-2.5 font-mono text-[8.5px] uppercase text-[#59615a] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                Change role
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {editing && <RoleDialog account={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
