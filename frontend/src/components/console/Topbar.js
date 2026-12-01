"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Popover from "./popover";
import Seg from "./Seg";
import RoleChip from "./RoleChip";
import { workspace, user, titleFor } from "./nav";
import { useNotificationUnreadCount } from "./notificationReadState";
import { useLogoutMutation, useMe } from "@/lib/api/hooks";

const notifications = [
  ["ri-alert-line", "bg-[#f6e3da] text-[#c1441d]", "SLO burn alert — checkout-api", "INC-2481 · 09:42"],
  ["ri-git-pull-request-line", "bg-[#dfeae4] text-[#0f5f4f]", "PR #418 awaiting review", "INC-2481 · 10:17"],
  ["ri-git-pull-request-line", "bg-[#dfeae4] text-[#0f5f4f]", "PR #416 changes requested", "INC-2477"],
  ["ri-alert-line", "bg-[#f6e3da] text-[#c1441d]", "INC-2477 still open", "payments-worker · 3h 18m"],
];

export default function Topbar({ collapsed, onToggleCollapse, onOpenMobile, onOpenPalette }) {
  const pathname = usePathname();
  const router = useRouter();
  const unreadCount = useNotificationUnreadCount();
  const { data: me } = useMe();
  const logoutMutation = useLogoutMutation();

  const displayName = me?.name || me?.email || user.name;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || user.initials;

  return (
    <header className="sticky top-0 z-30 flex h-[56px] flex-none items-center justify-between gap-4 border-b border-[var(--line)] bg-[#fbf9f4]/95 px-4 backdrop-blur-md lg:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          aria-label="Open navigation"
          onClick={onOpenMobile}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] text-[#4c544f] transition-colors hover:bg-[#0c1210]/[0.05] lg:hidden"
        >
          <i className="ri-menu-line text-[17px]" />
        </button>
        <button
          type="button"
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          onClick={onToggleCollapse}
          className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] text-[#6d756f] transition-colors hover:bg-[#0c1210]/[0.05] hover:text-[#0c1210] lg:flex"
        >
          <i className={`${collapsed ? "ri-expand-right-line" : "ri-contract-left-line"} text-[15px]`} />
        </button>
        <nav aria-label="Breadcrumb" className="mono flex min-w-0 items-center gap-1.5 text-[10.5px] uppercase tracking-[0.13em]">
          <span className="hidden text-[#a0a6a0] sm:inline">{workspace.slug}</span>
          <i className="ri-arrow-right-s-line hidden text-[11px] text-[#c4c8c2] sm:inline" aria-hidden="true" />
          <span className="truncate text-[#0c1210]">{titleFor(pathname)}</span>
        </nav>
      </div>

      <div className="flex flex-none items-center gap-2">
        <Seg className="hidden md:flex" label="Environment" options={["production", "staging", "preview"]} nowrap />

        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden cursor-pointer items-center gap-2 rounded-[5px] border border-[var(--line)] bg-white px-2.5 py-[5px] text-[12px] text-[#8a918b] transition-colors hover:border-[var(--line-strong)] hover:text-[#0c1210] sm:flex"
        >
          <i className="ri-search-line text-[13px]" />
          <span className="hidden lg:inline">Search workspace</span>
          <kbd className="mono hidden rounded-[3px] border border-[var(--line)] px-1 text-[9px] lg:inline">⌘K</kbd>
        </button>

        <span className="hidden md:inline-flex"><RoleChip /></span>

        <span className="mono hidden rounded-[3px] border border-[var(--line-strong)] bg-[#f4f2ec] px-1.5 py-[3px] text-[9px] uppercase tracking-[0.12em] text-[#8a918b] xl:inline">
          demo data
        </span>
        <span className="mx-0.5 hidden h-4 w-px bg-[var(--line)] sm:block" aria-hidden="true" />

        <Popover
          width="w-[320px]"
          trigger={({ open, toggle }) => (
            <button
              type="button"
              aria-expanded={open}
              aria-label="Notifications"
              onClick={toggle}
              className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] text-[#4c544f] transition-colors hover:bg-[#0c1210]/[0.05] hover:text-[#0c1210]"
            >
              <i className="ri-notification-3-line text-[16px]" />
              {unreadCount > 0 && (
                <span className="absolute right-1 top-1 flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-[#c1441d] px-[3px] text-[8.5px] font-medium leading-none text-white">
                  {unreadCount}
                </span>
              )}
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">notifications</span>
                <span className="mono text-[10px] text-[#c1441d]">
                  {unreadCount === 0 ? "all caught up" : `${unreadCount} unread`}
                </span>
              </div>
              {notifications.map(([icon, tone, title, meta]) => (
                <Link
                  key={title}
                  href="/notifications"
                  onClick={close}
                  className="flex cursor-pointer items-start gap-2.5 border-b border-[var(--line)] px-4 py-2.5 transition-colors hover:bg-white"
                >
                  <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-[3px] ${tone}`}>
                    <i className={`${icon} text-[11px]`} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-medium text-[#0c1210]">{title}</span>
                    <span className="mono mt-0.5 block truncate text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">{meta}</span>
                  </span>
                </Link>
              ))}
              <Link href="/notifications" onClick={close} className="mono block cursor-pointer px-4 py-2.5 text-center text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">
                view all
              </Link>
            </div>
          )}
        </Popover>

        <Popover
          width="w-[220px]"
          trigger={({ open, toggle }) => (
            <button
              type="button"
              aria-expanded={open}
              aria-label="Account menu"
              onClick={toggle}
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] py-0.5 pl-0.5 pr-1 transition-colors hover:bg-[#0c1210]/[0.05]"
            >
              <span className="mono flex h-6 w-6 items-center justify-center rounded-full bg-[#0c1210] text-[9.5px] font-medium text-[#f4f2ec]">
                {initials}
              </span>
              <i className="ri-arrow-down-s-line text-[13px] text-[#6d756f]" />
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="border-b border-[var(--line)] px-4 py-3">
                <p className="text-[12.5px] font-medium text-[#0c1210]">{displayName}</p>
                {me?.email && (
                  <p className="mono mt-0.5 truncate text-[10px] text-[#8a918b]">{me.email}</p>
                )}
                <div className="mt-1.5"><RoleChip /></div>
              </div>
              <button
                type="button"
                disabled={logoutMutation.isPending}
                onClick={async () => {
                  close();
                  try {
                    await logoutMutation.mutateAsync();
                  } finally {
                    router.push("/auth/login");
                  }
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-[12.5px] text-[#0c1210] transition-colors hover:bg-white disabled:opacity-60"
              >
                <i className="ri-logout-box-r-line text-[14px] text-[#6d756f]" />
                {logoutMutation.isPending ? "Signing out…" : "Sign out"}
              </button>
            </div>
          )}
        </Popover>
      </div>
    </header>
  );
}