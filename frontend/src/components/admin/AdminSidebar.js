"use client";

import { useMe } from "@/lib/api/hooks";
import { initialsOf } from "@/components/console/nav";

/** Platform admins have no workspace, so the sidebar only lists platform pages. */
const links = [
  ["ri-earth-line", "Platform overview", "/admin"],
  ["ri-building-4-line", "Workspaces", "/admin/workspaces"],
  ["ri-user-settings-line", "Accounts & roles", "/admin/users"],
  ["ri-heart-pulse-line", "Platform health", "/admin/monitoring"],
  ["ri-links-line", "Global integrations", "/admin/integrations"],
  ["ri-history-line", "Audit log", "/admin/audit"],
  ["ri-shield-keyhole-line", "System settings", "/admin/settings"],
];

function isActive(pathname, href) {
  return pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
}

export default function AdminSidebar({ expanded, pathname, mobileOpen, onCloseMobile, className = "" }) {
  const { data: me } = useMe();
  const name = me?.name || me?.email || "";

  return (
    <>
      {mobileOpen && (
        <button aria-label="Close navigation" onClick={onCloseMobile} className="fixed inset-0 z-40 bg-black/40 md:hidden" />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 hidden flex-col overflow-hidden border-r border-white/[.08] bg-[#0d1310] text-[#f2f1e9] transition-[width,transform] duration-200 md:flex ${className}`}
      >
        <a
          href="/admin"
          title="Platform administration"
          className={`flex h-[56px] shrink-0 items-center border-b border-white/[.08] ${expanded ? "gap-3 px-5" : "justify-center px-0"}`}
        >
          <span className="flex items-end gap-[3px]">
            <i className="h-3 w-[3px] rounded-sm bg-[#76b9a5]" />
            <i className="h-5 w-[3px] rounded-sm bg-[#76b9a5]" />
            <i className="h-4 w-[3px] rounded-sm bg-[#76b9a5]" />
          </span>
          {expanded && (
            <span className="whitespace-nowrap text-[14px] font-semibold tracking-[-.04em]">
              OpsIntel <span className="font-mono text-[9px] uppercase tracking-[.14em] text-[#81aa9d]">Platform</span>
            </span>
          )}
        </a>

        <nav aria-label="Admin navigation" className={`no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-3 pt-4 ${expanded ? "px-3" : "px-2"}`}>
          {expanded && (
            <p className="mb-1.5 flex h-4 items-center px-2 font-mono text-[8px] tracking-[.16em] text-[#6d7971]">
              PLATFORM <i className="ri-lock-line ml-1" />
            </p>
          )}
          <div className="space-y-0.5">
            {links.map(([icon, label, href]) => {
              const active = isActive(pathname, href);
              return (
                <a
                  key={href}
                  href={href}
                  title={!expanded ? label : undefined}
                  aria-current={active ? "page" : undefined}
                  onClick={onCloseMobile}
                  className={`relative flex h-[34px] items-center rounded-md text-[11px] transition-colors ${expanded ? "gap-3 px-2.5" : "justify-center px-0"} ${active ? "bg-white/[.09] text-white" : "text-[#a0aaa2] hover:bg-white/[.06] hover:text-white"}`}
                >
                  {active && <span className="absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-r bg-[#76b9a5]" />}
                  <i className={`${icon} shrink-0 text-[15px]`} />
                  {expanded && <span className="min-w-0 flex-1 truncate">{label}</span>}
                </a>
              );
            })}
          </div>
        </nav>

        <div className={`shrink-0 border-t border-white/[.08] ${expanded ? "px-3 py-3" : "flex justify-center px-0 py-3"}`}>
          {expanded ? (
            <div className="rounded-md border border-white/[.07] bg-white/[.025] px-2.5 py-2">
              <div className="flex justify-between font-mono text-[7px] uppercase tracking-[.13em] text-[#78857c]">
                <span>Signed in</span>
                <span className="text-[#83af9f]">Whole platform</span>
              </div>
              <p className="mt-1.5 truncate text-[10px] font-medium">{name}</p>
              <span className="mt-1 inline-flex rounded bg-white/[.07] px-1.5 py-1 font-mono text-[7px] tracking-[.08em] text-[#a8cbbd]">
                <i className="ri-shield-star-line mr-1" />
                Super admin
              </span>
            </div>
          ) : (
            <span title={`${name} · Super admin`} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#23352e] font-mono text-[9px] text-[#a4d1c0]">
              {initialsOf(name)}
            </span>
          )}
        </div>
      </aside>

      {mobileOpen && (
        <aside className="fixed inset-y-0 left-0 z-50 flex w-[min(280px,88vw)] flex-col overflow-hidden border-r border-white/10 bg-[#0d1310] text-[#f2f1e9] md:hidden">
          <div className="flex h-[56px] items-center justify-between border-b border-white/10 px-5">
            <span className="font-semibold">
              OpsIntel <span className="font-mono text-[9px] uppercase text-[#81aa9d]">Platform</span>
            </span>
            <button aria-label="Close navigation" onClick={onCloseMobile}>
              <i className="ri-close-line text-lg" />
            </button>
          </div>
          <nav aria-label="Admin navigation" className="no-scrollbar flex-1 overflow-y-auto px-3 py-4">
            {links.map(([icon, label, href]) => (
              <a
                key={href}
                href={href}
                onClick={onCloseMobile}
                className={`flex h-[34px] items-center gap-3 rounded-md px-2.5 text-[11px] ${isActive(pathname, href) ? "bg-white/[.09] text-white" : "text-[#a0aaa2]"}`}
              >
                <i className={`${icon} text-[15px]`} />
                {label}
              </a>
            ))}
          </nav>
          <div className="border-t border-white/10 px-5 py-4">
            <p className="truncate text-xs">{name}</p>
            <span className="font-mono text-[8px] uppercase text-[#8bb8a8]">Super admin</span>
          </div>
        </aside>
      )}
    </>
  );
}
