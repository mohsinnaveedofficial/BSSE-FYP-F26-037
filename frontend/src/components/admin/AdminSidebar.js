"use client";

import Link from "next/link";

import { useMe } from "@/lib/api/hooks";
import { initialsOf } from "@/components/console/nav";

const groups = [
  { label: "PLATFORM", links: [["ri-earth-line", "Platform overview", "/admin"], ["ri-building-4-line", "Workspaces", "/admin/workspaces"], ["ri-user-settings-line", "Accounts & roles", "/admin/users"], ["ri-bank-card-line", "Plans & billing", "/admin/billing"], ["ri-heart-pulse-line", "Platform health", "/admin/platform-health"], ["ri-flask-line", "Evaluation", "/admin/evaluation"], ["ri-links-line", "Global integrations", "/admin/integrations"], ["ri-history-line", "Activity logs", "/admin/audit"], ["ri-shield-keyhole-line", "System settings", "/admin/settings"]] },
  { label: "WORKSPACE", links: [["ri-building-4-line", "Workspaces", "/admin/workspaces"], ["ri-git-repository-line", "Repositories", "/admin/repositories"], ["ri-rocket-line", "Delivery", "/admin/deployments"]] },
  { label: "OPERATIONS", links: [["ri-pulse-line", "Monitoring", "/admin/monitoring"], ["ri-alarm-warning-line", "Incidents", "/admin/incidents"], ["ri-notification-3-line", "Notifications", "/admin/notifications"]] },
  { label: "CONTROL", links: [["ri-git-pull-request-line", "Remediation", "/admin/remediation"], ["ri-arrow-go-back-line", "Rollbacks", "/admin/rollbacks"], ["ri-inbox-2-line", "Inbox", "/admin/inbox"]] },
  { label: "WORKSPACE ADMIN", links: [["ri-plug-line", "Integrations", "/admin/integrations"], ["ri-webhook-line", "Webhook deliveries", "/admin/webhooks"], ["ri-settings-3-line", "Settings", "/admin/settings"]] },
];

export default function AdminSidebar({ expanded, pathname, mobileOpen, onCloseMobile, className = "" }) {
  const { data: me } = useMe();
  const name = me?.name || me?.email || "";
  return <>
    {mobileOpen && <button aria-label="Close navigation" onClick={onCloseMobile} className="fixed inset-0 z-40 bg-black/40 md:hidden" />}
    <aside className={`fixed inset-y-0 left-0 z-50 hidden flex-col overflow-hidden border-r border-white/[.08] bg-[#0d1310] text-[#f2f1e9] transition-[width,transform] duration-200 md:flex ${className}`}>
      <Link href="/admin" title="Platform administration" className={`flex h-[56px] shrink-0 items-center border-b border-white/[.08] ${expanded ? "gap-3 px-5" : "justify-center px-0"}`}><span className="flex items-end gap-[3px]"><i className="h-3 w-[3px] rounded-sm bg-[#76b9a5]" /><i className="h-5 w-[3px] rounded-sm bg-[#76b9a5]" /><i className="h-4 w-[3px] rounded-sm bg-[#76b9a5]" /></span>{expanded && <span className="whitespace-nowrap text-[14px] font-semibold tracking-[-.04em]">OpsIntel <span className="font-mono text-[9px] uppercase tracking-[.14em] text-[#81aa9d]">Platform</span></span>}</Link>
      <button title={expanded ? "All workspaces · whole platform" : "All workspaces"} className={`mx-2 mt-3 flex h-[46px] shrink-0 items-center rounded-lg border border-white/10 bg-white/[.04] text-left ${expanded ? "gap-2.5 px-2.5" : "justify-center px-0"}`}><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#23352e] font-mono text-[9px] text-[#a4d1c0]">ALL</span>{expanded && <><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium">All workspaces</span><span className="mt-0.5 block font-mono text-[8px] uppercase tracking-[.13em] text-[#7e8981]">Whole platform</span></span><i className="ri-arrow-down-s-line text-[#778178]" /></>}</button>
      <nav aria-label="Admin navigation" className={`no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-3 pt-4 ${expanded ? "px-3" : "px-2"}`}>
        {groups.map((group) => <div key={group.label} className={`mb-4 ${!expanded ? "border-t border-white/[.08] pt-2" : ""}`}>
          {expanded && <p className="mb-1.5 flex h-4 items-center px-2 font-mono text-[8px] tracking-[.16em] text-[#6d7971]">{group.label}{group.label === "PLATFORM" && <i className="ri-lock-line ml-1" />}</p>}
          <div className="space-y-0.5">{group.links.map(([icon, label, href, badge]) => {
            const active = pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
            return <Link key={label} href={href} title={!expanded ? label : undefined} aria-current={active ? "page" : undefined} onClick={onCloseMobile} className={`relative flex h-[34px] items-center rounded-md text-[11px] transition-colors ${expanded ? "gap-3 px-2.5" : "justify-center px-0"} ${active ? "bg-white/[.09] text-white" : "text-[#a0aaa2] hover:bg-white/[.06] hover:text-white"}`}>
              {active && <span className="absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-r bg-[#76b9a5]" />}<i className={`${icon} shrink-0 text-[15px]`} />{expanded && <><span className="min-w-0 flex-1 truncate">{label}</span>{badge && <span className="font-mono text-[8px] text-[#849188]">{badge}</span>}</>}
            </Link>;
          })}</div>
        </div>)}
      </nav>
      <div className={`shrink-0 border-t border-white/[.08] ${expanded ? "px-3 py-3" : "flex justify-center px-0 py-3"}`}>
        {expanded ? <><div className="rounded-md border border-white/[.07] bg-white/[.025] px-2.5 py-2"><div className="flex justify-between font-mono text-[7px] uppercase tracking-[.13em] text-[#78857c]"><span>Signed in</span><span className="text-[#83af9f]">Whole platform</span></div><p className="mt-1.5 truncate text-[10px] font-medium">{name}</p><span className="mt-1 inline-flex rounded bg-white/[.07] px-1.5 py-1 font-mono text-[7px] tracking-[.08em] text-[#a8cbbd]"><i className="ri-shield-star-line mr-1" />Super admin</span></div><button className="mt-2 flex h-7 w-full items-center justify-between rounded px-2 text-[9px] text-[#89958c] hover:bg-white/[.05]"><span><i className="ri-command-line mr-1.5" />Jump to…</span><kbd className="rounded border border-white/10 px-1 font-mono text-[8px]">⌘K</kbd></button></> : <span title={`${name} · Super admin`} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#23352e] font-mono text-[9px] text-[#a4d1c0]">{initialsOf(name)}</span>}
      </div>
    </aside>
    {mobileOpen && <aside className="fixed inset-y-0 left-0 z-50 flex w-[min(280px,88vw)] flex-col overflow-hidden border-r border-white/10 bg-[#0d1310] text-[#f2f1e9] md:hidden">
      <div className="flex h-[56px] items-center justify-between border-b border-white/10 px-5"><span className="font-semibold">OpsIntel <span className="font-mono text-[9px] uppercase text-[#81aa9d]">Platform</span></span><button aria-label="Close navigation" onClick={onCloseMobile}><i className="ri-close-line text-lg" /></button></div>
      <MobileLinks pathname={pathname} onClose={onCloseMobile} />
      <div className="border-t border-white/10 px-5 py-4"><p className="truncate text-xs">{name}</p><span className="font-mono text-[8px] uppercase text-[#8bb8a8]">Super admin</span></div>
    </aside>}
  </>;
}

function MobileLinks({ pathname, onClose }) {
  return <nav aria-label="Admin navigation" className="no-scrollbar flex-1 overflow-y-auto px-3 py-4">{groups.map((group) => <div key={group.label} className="mb-4"><p className="mb-2 px-2 font-mono text-[8px] tracking-[.16em] text-[#6d7971]">{group.label}</p>{group.links.map(([icon, label, href]) => <Link key={label} href={href} onClick={onClose} className={`flex h-[34px] items-center gap-3 rounded-md px-2.5 text-[11px] ${pathname === href ? "bg-white/[.09] text-white" : "text-[#a0aaa2]"}`}><i className={`${icon} text-[15px]`} />{label}</Link>)}</div>)}</nav>;
}
