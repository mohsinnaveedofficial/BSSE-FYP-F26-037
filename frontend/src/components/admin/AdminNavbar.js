"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ROLE_LABELS, useLogoutMutation, useMe } from "@/lib/api/hooks";
import { initialsOf, isPreviewRoute } from "@/components/console/nav";
import { PreviewBadge } from "@/components/console/QueryStates";

function Mono({ children, className = "" }) {
  return <span className={`font-mono text-[10px] uppercase tracking-[.14em] ${className}`}>{children}</span>;
}

export default function AdminNavbar({ breadcrumb, expanded, onToggleSidebar, onOpenMobile, onOpenSearch, pathname = "" }) {
  const { data: me } = useMe();
  const logout = useLogoutMutation();
  const router = useRouter();
  const [menu, setMenu] = useState("");
  const previewPage = isPreviewRoute(pathname);
  const displayName = me?.name || me?.email || "";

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
        <div className="flex min-w-0 items-center gap-1.5 text-[#8d918b]"><a href="/admin" className="font-mono text-[9px] uppercase tracking-[.14em] text-[#747c75] transition-colors hover:text-[#176454]">Platform overview</a>{breadcrumb !== "Platform overview" && <><i className="ri-arrow-right-s-line text-[13px]" /><Mono className="truncate text-[9px] text-[#252c28]">{breadcrumb}</Mono></>}{previewPage && <PreviewBadge />}</div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <button onClick={onOpenSearch} aria-label="Search platform pages" className="hidden h-8 min-w-[150px] items-center gap-2 rounded-md border border-[#e1ded6] bg-[#faf9f5] px-2.5 text-[#8a9089] transition-colors hover:bg-white sm:flex lg:min-w-[176px]"><i className="ri-search-line text-[13px]" /><span className="flex-1 text-left text-[10px]">Jump to a page</span><kbd className="rounded border border-[#e7e4dc] px-1 font-mono text-[8px]">⌘K</kbd></button>
        <button onClick={onOpenSearch} aria-label="Search platform pages" className="flex h-8 w-8 items-center justify-center rounded-md border border-[#e1ded6] bg-[#faf9f5] text-[#5d645e] sm:hidden"><i className="ri-search-line text-[14px]" /></button>
        <span className="hidden h-[27px] items-center gap-1.5 rounded-[4px] bg-[#111713] px-2 font-mono text-[8px] uppercase tracking-[.08em] text-[#f8f7f2] xl:inline-flex"><i className="ri-shield-star-line text-[10px]" />{ROLE_LABELS[me?.role] ?? "Super admin"}</span>
        <span className="hidden h-[27px] items-center rounded-[4px] border border-[#e1ded6] bg-[#faf9f5] px-2 font-mono text-[8px] uppercase tracking-[.08em] text-[#6f776f] xl:inline-flex">No team workspace</span>
        <span className="hidden h-5 w-px bg-[#e1ded6] sm:block" />
        <div className="relative">
          <button onClick={() => setMenu(menu === "account" ? "" : "account")} aria-label="Account menu" aria-expanded={menu === "account"} className="flex h-8 items-center gap-1.5 rounded-full pl-1 text-[#313933] hover:bg-[#eeece5]"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111713] font-mono text-[9px] text-white">{initialsOf(displayName)}</span><i className="ri-arrow-down-s-line hidden text-[12px] sm:block" /></button>
          {menu === "account" && <div className="absolute right-0 top-10 z-50 w-56 rounded-lg border border-[#dedbd3] bg-[#fbfaf6] p-2 shadow-xl"><div className="border-b border-[#e8e5dd] px-3 py-2"><p className="truncate text-xs font-medium">{displayName}</p>{me?.email && <p className="truncate font-mono text-[9px] text-[#858c84]">{me.email}</p>}</div><button onClick={signOut} disabled={logout.isPending} className="mt-1 block w-full rounded px-3 py-2 text-left text-xs text-[#59615a] hover:bg-[#f0eee8] disabled:opacity-60">{logout.isPending ? "Signing out…" : "Sign out"}</button></div>}
        </div>
      </div>
    </header>
  );
}
