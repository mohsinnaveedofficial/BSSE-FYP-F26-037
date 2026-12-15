"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Popover from "./popover";
import RoleChip from "./RoleChip";
import { navGroups, isActive, initialsOf } from "./nav";
import { ROLE_LABELS, useApprovals } from "@/lib/api/hooks";

const badgeTone = {
  warn: "bg-[#c1441d]/15 text-[#e08a6c]",
  good: "bg-[#63b39c]/12 text-[#8fc9b6]",
};

/** Only the approvals queue has a live count. Other entries have no badge. */
function railBadge(item, pendingApprovals) {
  if (item.href !== "/inbox") return null;
  return pendingApprovals > 0 ? String(pendingApprovals) : null;
}

export default function Rail({ me, collapsed = false, onNavigate, onOpenPalette }) {
  const pathname = usePathname();
  const approvals = useApprovals({ status: "PENDING", page: 1, perPage: 1 }, { enabled: Boolean(me) });
  const pendingApprovals = approvals.data?.total ?? 0;
  const teamName = me?.role === "super_admin" ? "Whole platform" : me?.team?.name || "Workspace";
  const userName = me?.name || me?.email || "";

  return (
    <div className="console-rail flex h-full flex-col">
      <div className={`flex h-[56px] items-center border-b border-[#1b2521] ${collapsed ? "justify-center px-0" : "px-4"}`}>
        <Link href="/dashboard" onClick={onNavigate} className="flex cursor-pointer items-center gap-2.5" aria-label="OpsIntel console">
          <span className="flex h-6 w-6 flex-none items-end justify-center gap-[2.5px]">
            <span className="h-[8px] w-[3px] rounded-[1px] bg-[#63b39c]" />
            <span className="h-[14px] w-[3px] rounded-[1px] bg-[#e7e5dd]" />
            <span className="h-[19px] w-[3px] rounded-[1px] bg-[#e7e5dd]" />
          </span>
          {!collapsed && (
            <span className="flex items-baseline gap-1.5 text-[15px] font-semibold tracking-[-0.02em] text-[#f4f2ec]">
              Ops<span className="font-normal opacity-60">Intel</span>
              <span className="mono text-[8.5px] uppercase tracking-[0.18em] text-[#63b39c]">console</span>
            </span>
          )}
        </Link>
      </div>

      <div className="relative border-b border-[#1b2521] px-3 py-3">
        <Popover
          width="w-[212px]"
          className="left-0"
          trigger={({ open, toggle }) => (
            <button
              type="button"
              aria-expanded={open}
              aria-label="Switch workspace"
              onClick={toggle}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[5px] border border-[#242f2b] bg-[#111917] text-left transition-colors hover:border-[#33423c] ${collapsed ? "justify-center px-0 py-1.5" : "px-2 py-1.5"}`}
            >
              <span className="mono flex h-6 w-6 flex-none items-center justify-center rounded-[4px] bg-[#1d2a26] text-[10px] font-medium text-[#a9d8c8]">
                {initialsOf(teamName)}
              </span>
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-[#e7e5dd]">{teamName}</span>
                    <span className="mono block text-[9px] uppercase tracking-[0.14em] text-[#6d7a74]">{ROLE_LABELS[me?.role] ?? "member"} access</span>
                  </span>
                  <i className="ri-expand-up-down-line text-[12px] text-[#6d7a74]" />
                </>
              )}
            </button>
          )}
        >
          {(close) => (
            <div className="py-1">
              <p className="mono-label px-3 py-1.5 text-[#8a918b]">workspaces</p>
              <button
                type="button"
                onClick={close}
                className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[12.5px] text-[#0c1210] transition-colors hover:bg-white"
              >
                {teamName}
                <i className="ri-check-line text-[14px] text-[#0f5f4f]" />
              </button>
              <Link
                href="/settings/members"
                onClick={() => {
                  close();
                  onNavigate?.();
                }}
                className="flex w-full cursor-pointer items-center gap-2 border-t border-[var(--line)] px-3 py-2 text-[12px] text-[#0f5f4f] transition-colors hover:bg-white"
              >
                <i className="ri-team-line text-[13px]" />
                Manage team
              </Link>
            </div>
          )}
        </Popover>
      </div>

      <nav className="no-scrollbar flex-1 overflow-y-auto px-3 py-4" aria-label="Workspace">
        {navGroups.map((g) => (
          <div key={g.label} className="mb-5">
            {!collapsed ? (
              <p className="rail-group-label mb-1.5 flex items-center gap-1.5 px-2.5">{g.label}</p>
            ) : (
              <div className="mx-2.5 mb-2 h-px bg-[#1b2521]" />
            )}
            <div className="flex flex-col gap-0.5">
              {g.items.map((it) => (
                <Link
                  key={it.href}
                  href={it.href}
                  title={it.label}
                  data-active={isActive(pathname, it.href)}
                  onClick={onNavigate}
                  className={`rail-link cursor-pointer ${collapsed ? "justify-center" : ""}`}
                >
                  <span className="rail-ic"><i className={it.icon} /></span>
                  {!collapsed && <span className="flex-1 truncate">{it.label}</span>}
                  {!collapsed && railBadge(it, pendingApprovals) && (
                    <span className={`mono rounded-[3px] px-1 py-px text-[9px] leading-[14px] ${badgeTone.warn}`}>
                      {railBadge(it, pendingApprovals)}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        ))}
        {me?.role === "super_admin" && (
          <div className="mb-5">
            {!collapsed ? (
              <p className="rail-group-label mb-1.5 flex items-center gap-1.5 px-2.5">Platform</p>
            ) : (
              <div className="mx-2.5 mb-2 h-px bg-[#1b2521]" />
            )}
            <Link
              href="/admin"
              title="Platform admin"
              data-active={isActive(pathname, "/admin")}
              onClick={onNavigate}
              className={`rail-link cursor-pointer ${collapsed ? "justify-center" : ""}`}
            >
              <span className="rail-ic"><i className="ri-shield-star-line" /></span>
              {!collapsed && <span className="flex-1 truncate">Platform admin</span>}
            </Link>
          </div>
        )}
      </nav>

      <div className="border-t border-[#1b2521] px-3 py-3">
        <div className="flex flex-col gap-2.5">
          {!collapsed && (
            <div className="rounded-[5px] border border-[#242f2b] bg-[#111917] px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="mono text-[8.5px] uppercase tracking-[0.14em] text-[#5f6b66]">signed in</span>
                <span className="mono text-[8.5px] uppercase tracking-[0.12em] text-[#7d8a84]">{me?.github?.connected ? "github linked" : "github not linked"}</span>
              </div>
              <p className="mono mt-1 truncate text-[11px] text-[#d6d3cb]">{userName}</p>
              <div className="mt-1.5"><RoleChip role={me?.role} /></div>
            </div>
          )}
          <button
            type="button"
            onClick={onOpenPalette}
            title="Jump to…"
            className={`flex cursor-pointer items-center rounded-[5px] border border-[#242f2b] py-1.5 text-[11.5px] text-[#8b958f] transition-colors hover:border-[#33423c] hover:text-[#e7e5dd] ${collapsed ? "justify-center px-0" : "justify-between px-2"}`}
          >
            <span className="flex items-center gap-1.5">
              <i className="ri-command-line text-[11px]" />
              {!collapsed && "Jump to…"}
            </span>
            {!collapsed && <kbd className="mono rounded-[3px] border border-[#2c3833] px-1 text-[9px] text-[#6d7a74]">⌘K</kbd>}
          </button>
        </div>
      </div>
    </div>
  );
}