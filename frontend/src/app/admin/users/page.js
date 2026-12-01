"use client";

import { useEffect, useMemo, useState } from "react";

const allWorkspaces = ["Northwind", "Atlas", "Helio", "Meridian", "Kestrel"];
const initialAccounts = [
  {
    id: "ruth-okafor",
    name: "Ruth Okafor",
    email: "r.okafor@opsintel.dev",
    role: "Super admin",
    workspaces: allWorkspaces,
    status: "Active",
    lastActive: "active now",
    joined: "2024-02-11",
    invite: "Accepted",
    own: true,
  },
  {
    id: "ellis-karlsson",
    name: "Ellis Karlsson",
    email: "e.karlsson@opsintel.dev",
    role: "Super admin",
    workspaces: allWorkspaces,
    status: "Active",
    lastActive: "26m ago",
    joined: "2024-01-08",
    invite: "Accepted",
  },
  {
    id: "mikael-lindqvist",
    name: "Mikael Lindqvist",
    email: "m.lindqvist@northwind.dev",
    role: "Admin",
    workspaces: ["Northwind"],
    status: "Active",
    lastActive: "12m ago",
    joined: "2024-02-12",
    invite: "Accepted",
  },
  {
    id: "divya-osei",
    name: "Divya Osei",
    email: "d.osei@atlas.dev",
    role: "Admin",
    workspaces: ["Atlas"],
    status: "Active",
    lastActive: "38m ago",
    joined: "2024-05-02",
    invite: "Accepted",
  },
  {
    id: "theo-nakamura",
    name: "Theo Nakamura",
    email: "t.nakamura@helio.dev",
    role: "Admin",
    workspaces: ["Helio"],
    status: "Active",
    lastActive: "3h ago",
    joined: "2025-01-15",
    invite: "Accepted",
  },
  {
    id: "ines-duarte",
    name: "Ines Duarte",
    email: "i.duarte@meridian.io",
    role: "Admin",
    workspaces: ["Meridian"],
    status: "Active",
    lastActive: "1h ago",
    joined: "2024-09-19",
    invite: "Accepted",
  },
  {
    id: "jonas-moreau",
    name: "Jonas Moreau",
    email: "j.moreau@northwind.dev",
    role: "Member",
    workspaces: ["Northwind", "Helio"],
    status: "Active",
    lastActive: "48m ago",
    joined: "2024-04-09",
    invite: "Accepted",
  },
  {
    id: "sana-venkat",
    name: "Sana Venkat",
    email: "s.venkat@northwind.dev",
    role: "Member",
    workspaces: ["Northwind"],
    status: "Active",
    lastActive: "2h ago",
    joined: "2024-06-17",
    invite: "Accepted",
  },
  {
    id: "ada-ibrahim",
    name: "Ada Ibrahim",
    email: "a.ibrahim@northwind.dev",
    role: "Member",
    workspaces: ["Atlas", "Northwind"],
    status: "Active",
    lastActive: "yesterday",
    joined: "2024-08-01",
    invite: "Accepted",
  },
  {
    id: "priya-raman",
    name: "Priya Raman",
    email: "p.raman@northwind.dev",
    role: "Member",
    workspaces: ["Northwind", "Meridian"],
    status: "Active",
    lastActive: "5h ago",
    joined: "2024-08-22",
    invite: "Accepted",
  },
  {
    id: "tomas-beck",
    name: "Tomas Beck",
    email: "t.beck@meridian.io",
    role: "Member",
    workspaces: ["Meridian"],
    status: "Active",
    lastActive: "4h ago",
    joined: "2024-11-12",
    invite: "Accepted",
  },
  {
    id: "hana-yusuf",
    name: "Hana Yusuf",
    email: "h.yusuf@kestrel.health",
    role: "Member",
    workspaces: ["Kestrel"],
    status: "Active",
    lastActive: "9h ago",
    joined: "2025-06-04",
    invite: "Accepted",
  },
  {
    id: "omar-haddad",
    name: "Omar Haddad",
    email: "o.haddad@northwind.dev",
    role: "Member",
    workspaces: ["Northwind"],
    status: "Invited",
    lastActive: "invite pending",
    joined: "—",
    invite: "Pending",
  },
  {
    id: "lena-fischer",
    name: "Lena Fischer",
    email: "l.fischer@northwind.dev",
    role: "Member",
    workspaces: ["Northwind"],
    status: "Suspended",
    lastActive: "18 days ago",
    joined: "2024-03-28",
    invite: "Accepted",
  },
];

const roleDescriptions = {
  "Super admin":
    "Owns the platform: every workspace, every account, billing, global policy and audit.",
  Admin:
    "Runs one workspace: members, repositories, delivery, approvals and settings.",
  Member:
    "Reads and investigates assigned projects. Cannot approve privileged changes.",
};

function Mono({ children, className = "" }) {
  return (
    <span
      className={`font-mono text-[10px] uppercase tracking-[.14em] ${className}`}
    >
      {children}
    </span>
  );
}

function SummaryCard({ label, value, note, icon, tone }) {
  return (
    <div className="min-h-[106px] bg-[#faf9f5] p-4 transition-colors hover:bg-white sm:p-5">
      <div className="flex items-start justify-between">
        <Mono className="text-[9px] text-[#899089]">{label}</Mono>
        <i
          className={`${icon} text-[15px] ${tone === "green" ? "text-[#176454]" : tone === "alert" ? "text-[#b94b31]" : "text-[#aaa99f]"}`}
        />
      </div>
      <p className="mt-2 text-[27px] font-medium leading-none tracking-[-.05em] text-[#111713]">
        {value}
      </p>
      <Mono className="mt-2 block text-[8px] text-[#999d96]">{note}</Mono>
    </div>
  );
}

function RoleBadge({ role }) {
  const styles =
    role === "Super admin"
      ? "bg-[#111713] text-white"
      : role === "Admin"
        ? "bg-[#e5f0e9] text-[#176454]"
        : "border border-[#e2dfd7] bg-[#f4f2ec] text-[#68716a]";
  const icon =
    role === "Super admin"
      ? "ri-shield-star-line"
      : role === "Admin"
        ? "ri-shield-user-line"
        : "ri-user-line";
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1 font-mono text-[8px] tracking-[.06em] ${styles}`}
    >
      <i className={icon} />
      {role}
    </span>
  );
}

function AccountDialog({
  account,
  onClose,
  onSaveRole,
  onChangeStatus,
  onToast,
}) {
  const [selectedRole, setSelectedRole] = useState(account.role);
  const [confirmRole, setConfirmRole] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const initials = account.name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const workspaces =
    account.role === "Super admin" ? allWorkspaces : account.workspaces;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#111713]/35 px-4 py-8 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Manage ${account.name}`}
        className="my-auto w-full max-w-[520px] overflow-hidden rounded-lg border border-[#e1ded6] bg-[#fbfaf6] shadow-[0_24px_80px_-28px_rgba(12,18,16,.5)]"
      >
        <header className="border-b border-[#e7e4dc] px-5 py-4">
          <Mono className="text-[8px] text-[#879087]">Platform · account</Mono>
          <div className="mt-1 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-md border border-[#e2dfd7] bg-[#f1efe9] font-mono text-[10px] text-[#176454]">
                {initials}
              </span>
              <div>
                <h2 className="text-[16px] font-medium tracking-[-.025em] text-[#1b221d]">
                  {account.name}
                </h2>
                <p className="mt-0.5 text-[10px] text-[#828981]">
                  {account.email}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#7e857e] hover:bg-[#eeece5]"
            >
              <i className="ri-close-line text-[16px]" />
            </button>
          </div>
        </header>
        <div className="max-h-[min(65vh,540px)] space-y-5 overflow-y-auto px-5 py-4">
          <section>
            <Mono className="mb-2 block text-[8px] text-[#858c84]">
              Account role
            </Mono>
            <div className="grid grid-cols-3 gap-2">
              {["Super admin", "Admin", "Member"].map((role) => (
                <button
                  key={role}
                  disabled={account.own}
                  onClick={() => {
                    setSelectedRole(role);
                    setConfirmRole(role !== account.role);
                  }}
                  className={`rounded-md border px-2 py-2 text-[9px] transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${selectedRole === role ? (role === "Super admin" ? "border-[#111713] bg-[#111713] text-white" : "border-[#176454] bg-[#edf4ef] text-[#176454]") : "border-[#e2dfd7] bg-[#faf9f5] text-[#6e766e] hover:border-[#aebdb2]"}`}
                >
                  {role}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[10px] leading-[1.65] text-[#777f77]">
              {account.own
                ? "You cannot change your own role. Another super admin has to do it."
                : roleDescriptions[selectedRole]}
            </p>
            {confirmRole && !account.own && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-[#d9e4dc] bg-[#f0f5f1] p-3">
                <p className="text-[9px] leading-relaxed text-[#58645b]">
                  This replaces {account.role} everywhere and will be recorded
                  in the audit log.
                </p>
                <button
                  onClick={() => {
                    onSaveRole(account.id, selectedRole);
                    onClose();
                  }}
                  className="shrink-0 rounded-md bg-[#111713] px-2.5 py-2 text-[8px] font-medium text-white hover:bg-[#176454]"
                >
                  Confirm change
                </button>
              </div>
            )}
          </section>

          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[#e6e3db] bg-[#e6e3db] sm:grid-cols-4">
            {[
              ["Status", account.status],
              ["Joined", account.joined],
              [
                "Workspaces",
                account.role === "Super admin"
                  ? "All"
                  : account.workspaces.length,
              ],
              ["Invites", account.invite],
            ].map(([label, value]) => (
              <div key={label} className="bg-[#f8f7f2] p-3">
                <dt>
                  <Mono className="text-[7px] text-[#90968e]">{label}</Mono>
                </dt>
                <dd className="mt-1 text-[9px] font-medium text-[#364039]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <Mono className="text-[8px] text-[#858c84]">
                Workspace access
              </Mono>
              <Mono className="text-[7px] text-[#999e97]">
                {account.role === "Super admin"
                  ? "Platform wide"
                  : `${account.workspaces.length} workspace${account.workspaces.length === 1 ? "" : "s"}`}
              </Mono>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(account.role === "Super admin"
                ? allWorkspaces
                : workspaces
              ).map((workspace) => (
                <span
                  key={workspace}
                  className="rounded border border-[#d9e1da] bg-[#f0f5f1] px-2 py-1 font-mono text-[8px] text-[#4e6e5e]"
                >
                  {workspace}
                </span>
              ))}
            </div>
          </section>

          {account.status === "Invited" && (
            <section className="flex items-center justify-between gap-3 border-t border-[#e6e3db] pt-4">
              <div>
                <p className="text-[10px] font-medium text-[#404940]">
                  Invite pending
                </p>
                <Mono className="mt-1 block text-[7px] text-[#92978f]">
                  Expires in 7 days
                </Mono>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => onToast("Invite resent.")}
                  className="h-7 rounded border border-[#dcd9d1] px-2.5 font-mono text-[7px] uppercase text-[#59615a] hover:bg-white"
                >
                  Resend invite
                </button>
                <button
                  onClick={() => onToast("Invite revoked.")}
                  className="h-7 rounded border border-[#e5c9bd] px-2.5 font-mono text-[7px] uppercase text-[#a54b32] hover:bg-[#fcf3ef]"
                >
                  Revoke
                </button>
              </div>
            </section>
          )}

          {!account.own && account.status !== "Invited" && (
            <section className="flex items-center justify-between gap-3 border-t border-[#e6e3db] pt-4">
              <div>
                <p className="text-[10px] font-medium text-[#404940]">
                  {account.status === "Suspended"
                    ? "Restore account"
                    : "Suspend account"}
                </p>
                <Mono className="mt-1 block text-[7px] text-[#92978f]">
                  Revokes sessions, keeps the role
                </Mono>
              </div>
              <button
                onClick={() => setConfirmStatus(true)}
                className="h-7 rounded border border-[#e5c9bd] px-2.5 font-mono text-[7px] uppercase text-[#a54b32] hover:bg-[#fcf3ef]"
              >
                {account.status === "Suspended" ? "Restore" : "Suspend"}
              </button>
            </section>
          )}

          <div className="border-t border-[#e6e3db] pt-3">
            <Mono className="text-[7px] text-[#999e97]">
              Simulated platform change
            </Mono>
          </div>
        </div>
        <footer className="flex justify-end border-t border-[#e7e4dc] px-5 py-3">
          <button
            onClick={onClose}
            className="h-8 rounded-md border border-[#dcd9d1] px-3 text-[10px] text-[#515951] hover:bg-white"
          >
            Done
          </button>
        </footer>
        {confirmStatus && (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-[#111713]/35 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setConfirmStatus(false);
            }}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              className="w-full max-w-sm rounded-lg border border-[#e1ded6] bg-[#fbfaf6] p-5 shadow-xl"
            >
              <Mono className="text-[8px] text-[#a34c34]">
                Platform · account access
              </Mono>
              <h3 className="mt-2 text-base font-medium text-[#1b221d]">
                {account.status === "Suspended"
                  ? "Restore this account?"
                  : "Suspend this account?"}
              </h3>
              <p className="mt-2 text-[11px] leading-relaxed text-[#6f776f]">
                {account.status === "Suspended"
                  ? "This restores access to the account. The action is recorded in the platform audit log."
                  : "Active sessions will be revoked. The account role and workspace history will be retained."}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  onClick={() => setConfirmStatus(false)}
                  className="h-8 rounded-md border border-[#dcd9d1] px-3 text-[10px]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    onChangeStatus(account.id);
                    setConfirmStatus(false);
                    onClose();
                  }}
                  className="h-8 rounded-md bg-[#a94b32] px-3 text-[10px] font-medium text-white"
                >
                  {account.status === "Suspended"
                    ? "Restore account"
                    : "Suspend account"}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function UsersPage() {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [roleFilter, setRoleFilter] = useState("All roles");
  const [workspaceFilter, setWorkspaceFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const visibleAccounts = useMemo(
    () =>
      accounts.filter((account) => {
        const roleMatches =
          roleFilter === "All roles" || account.role === roleFilter;
        const workspaceMatches =
          workspaceFilter === "All" ||
          account.role === "Super admin" ||
          account.workspaces.includes(workspaceFilter);
        const query = search.trim().toLowerCase();
        const searchMatches =
          !query ||
          [
            account.name,
            account.email,
            account.role,
            ...account.workspaces,
          ].some((value) => value.toLowerCase().includes(query));
        return roleMatches && workspaceMatches && searchMatches;
      }),
    [accounts, roleFilter, workspaceFilter, search],
  );

  const superAdmins = accounts.filter(
    (account) => account.role === "Super admin",
  ).length;
  const admins = accounts.filter((account) => account.role === "Admin").length;
  const members = accounts.filter(
    (account) => account.role === "Member",
  ).length;
  const pendingInvites = accounts.filter(
    (account) => account.status === "Invited",
  ).length;

  function notify(message) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2400);
  }

  function updateRole(id, role) {
    setAccounts((items) =>
      items.map((account) =>
        account.id === id ? { ...account, role } : account,
      ),
    );
  }

  function updateStatus(id) {
    setAccounts((items) =>
      items.map((account) =>
        account.id === id
          ? {
              ...account,
              status: account.status === "Suspended" ? "Active" : "Suspended",
            }
          : account,
      ),
    );
  }

  return (
    <main className="mx-auto max-w-[1440px]">
      <section className="border-b border-[#e4e1d9] bg-[#faf9f5] px-5 py-6 sm:px-8 sm:py-7 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
          <Mono className="text-[9px] text-[#69736b]">
            Platform administration · Accounts
          </Mono>
          <span className="font-mono text-[9px] text-[#b0b1aa]">
            {accounts.length} accounts
          </span>
        </div>
        <div className="mt-3 max-w-[800px]">
          <h1 className="text-[30px] font-medium leading-[1.12] tracking-[-.05em] text-[#111713]">
            Accounts and the one role they hold.
          </h1>
          <p className="mt-2 max-w-[720px] text-[13px] leading-[1.7] text-[#656d66]">
            Each account holds exactly one role, platform-wide. Changing it
            replaces the previous role everywhere; nothing is granted twice.
          </p>
          <span className="mt-4 inline-flex items-center gap-1.5 rounded border border-[#dcd9d1] px-2.5 py-1.5 font-mono text-[8px] uppercase tracking-[.1em] text-[#69736b]">
            <i className="ri-shield-star-line text-[#176454]" />
            Super admin only
          </span>
        </div>
      </section>

      <div className="space-y-5 px-4 py-5 sm:px-6 sm:py-5 lg:px-8">
        <section className="grid grid-cols-1 overflow-hidden rounded-md border border-[#dedbd3] bg-[#dedbd3] sm:grid-cols-2 sm:gap-px lg:grid-cols-4">
          <SummaryCard
            label="Super admins"
            value={superAdmins}
            note="Platform-wide authority"
            icon="ri-shield-star-line"
            tone="green"
          />
          <SummaryCard
            label="Workspace admins"
            value={admins}
            note="Their own workspace"
            icon="ri-shield-user-line"
            tone="green"
          />
          <SummaryCard
            label="Members"
            value={members}
            note="Assigned projects only"
            icon="ri-user-line"
          />
          <SummaryCard
            label="Pending invites"
            value={pendingInvites}
            note="Expire in 7 days"
            icon="ri-mail-send-line"
            tone="alert"
          />
        </section>

        <section className="overflow-hidden rounded-md border border-[#dedbd3] bg-[#faf9f5]">
          <div className="flex flex-col gap-2.5 border-b border-[#e5e2da] px-4 py-3 sm:px-5 lg:flex-row lg:items-center">
            <div
              className="flex w-fit shrink-0 items-center gap-0.5 rounded-md border border-[#e2dfd7] bg-[#f4f2ec] p-[3px]"
              role="group"
              aria-label="Role filter"
            >
              {["All roles", "Super admin", "Admin", "Member"].map((role) => (
                <button
                  key={role}
                  onClick={() => setRoleFilter(role)}
                  aria-pressed={roleFilter === role}
                  className={`rounded-[4px] px-2 py-1.5 font-mono text-[8px] transition-colors sm:px-2.5 ${roleFilter === role ? "bg-[#111713] text-[#faf9f5]" : "text-[#7d847e] hover:text-[#222a24]"}`}
                >
                  {role}
                </button>
              ))}
            </div>
            <div
              className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto rounded-md border border-[#e2dfd7] bg-[#f4f2ec] p-[3px] lg:ml-auto lg:flex-none"
              role="group"
              aria-label="Workspace filter"
            >
              {["All", ...allWorkspaces].map((workspace) => (
                <button
                  key={workspace}
                  onClick={() => setWorkspaceFilter(workspace)}
                  aria-pressed={workspaceFilter === workspace}
                  className={`shrink-0 rounded-[4px] px-2 py-1.5 font-mono text-[8px] transition-colors ${workspaceFilter === workspace ? "bg-[#111713] text-[#faf9f5]" : "text-[#7d847e] hover:text-[#222a24]"}`}
                >
                  {workspace}
                </button>
              ))}
            </div>
            <label className="flex h-8 min-w-0 items-center gap-2 rounded-md border border-[#e0ddd5] bg-[#fbfaf6] px-2.5 text-[#8b918a] lg:w-[205px]">
              <i className="ri-search-line text-[12px]" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search accounts"
                aria-label="Search accounts"
                className="min-w-0 flex-1 bg-transparent text-[10px] text-[#323a34] outline-none placeholder:text-[#a0a49e]"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="text-[#8e948d] hover:text-[#313a33]"
                >
                  <i className="ri-close-line" />
                </button>
              )}
            </label>
          </div>
          <div className="flex items-center justify-between border-b border-[#e8e5dd] px-4 py-2.5 sm:px-5">
            <Mono className="text-[8px] text-[#898f88]">Directory</Mono>
            <Mono className="text-[8px] text-[#969b94]">
              {visibleAccounts.length} shown
            </Mono>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e7e4dc]">
                  {[
                    "Account",
                    "Role",
                    "Workspaces",
                    "Status",
                    "Last active",
                    "Manage",
                  ].map((head) => (
                    <th
                      key={head}
                      className="px-4 py-3 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8a9089] sm:px-5"
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleAccounts.map((account) => (
                  <tr
                    key={account.id}
                    className="group border-b border-[#ece9e2] last:border-0 transition-colors hover:bg-white"
                  >
                    <td className="px-4 py-3 sm:px-5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#e4e1d9] bg-[#f4f2ec] font-mono text-[9px] text-[#176454]">
                          {account.name
                            .split(" ")
                            .map((part) => part[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 whitespace-nowrap text-[10px] font-medium text-[#202721]">
                            {account.name}
                            {account.own && (
                              <Mono className="rounded bg-[#edf1ed] px-1 py-0.5 text-[6px] text-[#68746c]">
                                You
                              </Mono>
                            )}
                          </span>
                          <span className="mt-0.5 block whitespace-nowrap font-mono text-[8px] text-[#92968f]">
                            {account.email}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 sm:px-5">
                      <RoleBadge role={account.role} />
                    </td>
                    <td className="px-4 py-3 text-[9px] text-[#656d66] sm:px-5">
                      {account.role === "Super admin"
                        ? "all workspaces"
                        : account.workspaces.join(", ")}
                    </td>
                    <td className="px-4 py-3 sm:px-5">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-[.06em] ${account.status === "Active" ? "text-[#176454]" : account.status === "Invited" ? "text-[#9b7330]" : "text-[#ae4b30]"}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${account.status === "Active" ? "bg-[#3b9177]" : account.status === "Invited" ? "bg-[#c2943b]" : "bg-[#c65032]"}`}
                        />
                        {account.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[8px] tabular-nums text-[#818880] sm:px-5">
                      {account.lastActive}
                    </td>
                    <td className="px-4 py-3 sm:px-5">
                      <button
                        onClick={() => setSelected(account)}
                        className="rounded border border-[#dcd9d1] px-2.5 py-1.5 font-mono text-[7px] uppercase tracking-[.1em] text-[#505951] transition-colors hover:border-[#9bbcae] hover:bg-[#edf4ef] hover:text-[#176454]"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
                {visibleAccounts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center">
                      <i className="ri-search-line text-xl text-[#a0a49e]" />
                      <p className="mt-2 text-xs text-[#626a63]">
                        No accounts match these filters.
                      </p>
                      <button
                        onClick={() => {
                          setSearch("");
                          setRoleFilter("All roles");
                          setWorkspaceFilter("All");
                        }}
                        className="mt-2 text-[10px] text-[#176454] hover:underline"
                      >
                        Clear filters
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col justify-between gap-1 border-t border-[#e7e4dc] px-4 py-3 sm:flex-row sm:items-center sm:px-5">
            <Mono className="text-[7px] text-[#9a9e97]">
              Role changes replace the previous role and are audited
            </Mono>
            <Mono className="text-[7px] text-[#a0a49e]">
              Showing {visibleAccounts.length} of {accounts.length}
            </Mono>
          </div>
        </section>
      </div>

      {selected && (
        <AccountDialog
          account={accounts.find((item) => item.id === selected.id) || selected}
          onClose={() => setSelected(null)}
          onSaveRole={updateRole}
          onChangeStatus={updateStatus}
          onToast={notify}
        />
      )}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[100] -translate-x-1/2 rounded-md border border-[#d8d6cd] bg-[#111713] px-4 py-2.5 text-xs text-white shadow-xl"
        >
          {toast}
        </div>
      )}
    </main>
  );
}
