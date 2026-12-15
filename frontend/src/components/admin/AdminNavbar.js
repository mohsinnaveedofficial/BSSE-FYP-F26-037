"use client";

import Link from "next/link";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ROLE_LABELS, useAdminAudit, useLogoutMutation, useMe } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatRelative, humanize } from "@/lib/format";
import { initialsOf } from "@/components/console/nav";
import { PreviewBadge } from "@/components/console/QueryStates";

function Mono({ children, className = "" }) {
  return <span className={`font-mono text-[10px] uppercase tracking-[.14em] ${className}`}>{children}</span>;
}

export default function AdminNavbar({ breadcrumb, expanded, onToggleSidebar, onOpenMobile, onOpenSearch, previewPage = false }) {
  const { data: me } = useMe();
  const [environment, setEnvironment] = useState("production");
  const [menu, setMenu] = useState("");
  const logout = useLogoutMutation();
  const router = useRouter();

  async function signOut() {
    setMenu("");
    try {
      await logout.mutateAsync();
    } finally {
      router.push("/auth/login");
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-[56px] items-center justify-between gap-2 border-b border-[#dfddd5] bg-[#fbfaf6]/95 px-3 backdrop-blur sm:px-8">
      <div className="flex min-w-0 items-center gap-3 sm:gap-5">
        <button onClick={onToggleSidebar} aria-label={expanded ? "Collapse navigation" : "Expand navigation"} title={expanded ? "Collapse navigation" : "Expand navigation"} className="hidden h-8 w-7 shrink-0 items-center justify-center rounded-md text-[#4a514c] transition-colors hover:bg-[#eeece5] md:flex"><i className={`ri-sidebar-${expanded ? "fold" : "unfold"}-line text-[15px]`} /></button>
        <button onClick={onOpenMobile} aria-label="Open navigation" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#4a514c] transition-colors hover:bg-[#eeece5] md:hidden"><i className="ri-menu-line text-[17px]" /></button>
        <div className="hidden min-w-[88px] sm:block"><Mono className="block leading-[1.5] text-[#91958f]">Whole platform</Mono></div>
        <span className="hidden h-4 w-px bg-[#ddd9d0] sm:block" />
        <div className="flex min-w-0 items-center gap-1.5 text-[#8d918b]"><i className="ri-arrow-right-s-line text-[13px]" /><Link href="/admin" className="font-mono text-[9px] uppercase tracking-[.14em] text-[#747c75] transition-colors hover:text-[#176454]">Platform overview</Link>{breadcrumb !== "Platform overview" && <><i className="ri-arrow-right-s-line text-[13px]" /><Mono className="truncate text-[9px] text-[#252c28]">{breadcrumb}</Mono></>}{previewPage && <PreviewBadge />}</div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="flex items-center rounded-md border border-[#e3e0d8] bg-[#f3f1eb] p-[3px]" role="group" aria-label="Environment">
          {["production", "staging", "preview"].map((item) => <button key={item} onClick={() => setEnvironment(item)} aria-pressed={environment === item} className={`rounded-[4px] px-2 py-1.5 font-mono text-[9px] capitalize transition-colors sm:px-3 ${environment === item ? "bg-[#101713] text-[#f7f6f1] shadow-sm" : "text-[#848982] hover:text-[#26302a]"}`}>{item}</button>)}
        </div>
        <button onClick={onOpenSearch} aria-label="Search workspace" className="hidden h-8 min-w-[150px] items-center gap-2 rounded-md border border-[#e1ded6] bg-[#faf9f5] px-2.5 text-[#8a9089] transition-colors hover:bg-white sm:flex lg:min-w-[176px]"><i className="ri-search-line text-[13px]" /><span className="flex-1 text-left text-[10px]">Search workspace</span><kbd className="rounded border border-[#e7e4dc] px-1 font-mono text-[8px]">⌘K</kbd></button>
        <button onClick={onOpenSearch} aria-label="Search workspace" className="flex h-8 w-8 items-center justify-center rounded-md border border-[#e1ded6] bg-[#faf9f5] text-[#5d645e] sm:hidden"><i className="ri-search-line text-[14px]" /></button>
        <span className="hidden h-5 w-px bg-[#e1ded6] xl:block" />
        <span className="hidden h-[27px] items-center gap-1.5 rounded-[4px] bg-[#111713] px-2 font-mono text-[8px] uppercase tracking-[.08em] text-[#f8f7f2] xl:inline-flex"><i className="ri-shield-star-line text-[10px]" />{ROLE_LABELS[me?.role] ?? "Member"}</span>
        <span className="hidden h-[27px] items-center rounded-[4px] border border-[#e1ded6] bg-[#faf9f5] px-2 font-mono text-[8px] uppercase tracking-[.08em] text-[#6f776f] xl:inline-flex">Platform scope</span>
        <span className="hidden h-5 w-px bg-[#e1ded6] sm:block" />
        <div className="relative">
          <button onClick={() => setMenu(menu === "notifications" ? "" : "notifications")} aria-label="Notifications" aria-expanded={menu === "notifications"} className="relative flex h-8 w-8 items-center justify-center rounded-full text-[#59615a] hover:bg-[#eeece5]"><i className="ri-notification-3-line text-[16px]" /></button>
          {menu === "notifications" && <div className="absolute right-0 top-10 z-50 w-[270px] rounded-lg border border-[#dedbd3] bg-[#fbfaf6] p-4 shadow-xl"><div className="flex items-center justify-between"><strong className="text-sm font-medium">Recent activity</strong><Link href="/admin/audit" className="font-mono text-[9px] uppercase text-[#176454] hover:underline">View all</Link></div><RecentActivity /></div>}
        </div>
        <div className="relative">
          <button onClick={() => setMenu(menu === "account" ? "" : "account")} aria-label="Account menu" aria-expanded={menu === "account"} className="flex h-8 items-center gap-1.5 rounded-full pl-1 text-[#313933] hover:bg-[#eeece5]"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111713] font-mono text-[9px] text-white">{initialsOf(me?.name || me?.email)}</span><i className="ri-arrow-down-s-line hidden text-[12px] sm:block" /></button>
          {menu === "account" && <div className="absolute right-0 top-10 z-50 w-52 rounded-lg border border-[#dedbd3] bg-[#fbfaf6] p-2 shadow-xl"><div className="border-b border-[#e8e5dd] px-3 py-2"><p className="text-xs font-medium">{me?.name || me?.email}</p><Mono className="text-[8px] text-[#858c84]">{ROLE_LABELS[me?.role] ?? "Member"}</Mono></div>{["Sign out"].map((item) => <button onClick={() => (item === "Sign out" ? signOut() : setMenu(""))} disabled={item === "Sign out" && logout.isPending} key={item} className="block w-full rounded px-3 py-2 text-left text-xs text-[#59615a] hover:bg-[#f0eee8]">{item}</button>)}</div>}
        </div>
      </div>
    </header>
  );
}

/** The five newest audit entries. Loaded only when the popover is open. */
function RecentActivity() {
  const audit = useAdminAudit({ page: 1, perPage: 5 });
  if (audit.isPending) return <p className="mt-3 text-xs text-[#555d56]">Loading…</p>;
  if (audit.isError) return <p className="mt-3 text-xs text-[#8e371d]">Could not load activity.</p>;
  if (audit.data.items.length === 0) return <p className="mt-3 text-xs text-[#555d56]">No activity recorded yet.</p>;
  return (
    <ul className="mt-3 divide-y divide-[#e8e5dd]">
      {audit.data.items.map((entry) => (
        <li key={entry.id} className="py-2">
          <p className="text-xs text-[#252c28]">{humanize(entry.action)}</p>
          <p className="font-mono text-[10px] text-[#858c84]">
            {entry.actorEmail ?? (entry.actorType === "system" ? "System" : EMPTY_VALUE)} · {formatRelative(entry.createdAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}
