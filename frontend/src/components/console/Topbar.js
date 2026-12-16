"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Popover from "./popover";
import Seg from "./Seg";
import RoleChip from "./RoleChip";
import { initialsOf, isPreviewRoute, slugOf, titleFor } from "./nav";
import { PreviewBadge } from "./QueryStates";
import { useLogoutMutation } from "@/lib/api/hooks";


export default function Topbar({ me, collapsed, onToggleCollapse, onOpenMobile, onOpenPalette }) {
  const pathname = usePathname();
  const router = useRouter();
  const logoutMutation = useLogoutMutation();

  const displayName = me?.name || me?.email || "";
  const initials = initialsOf(displayName);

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
          <span className="hidden text-[#a0a6a0] sm:inline">{me?.role === "super_admin" ? "whole platform" : slugOf(me?.team?.name)}</span>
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

        <span className="hidden md:inline-flex"><RoleChip role={me?.role} /></span>

        {isPreviewRoute(pathname) && <PreviewBadge />}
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
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">notifications</span>
              </div>
              <p className="px-4 py-4 text-[11.5px] leading-[1.6] text-[#7b837d]">
                Alerts are recorded per repository. Open the notifications page to see recent deliveries.
              </p>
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
                <div className="mt-1.5"><RoleChip role={me?.role} /></div>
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
