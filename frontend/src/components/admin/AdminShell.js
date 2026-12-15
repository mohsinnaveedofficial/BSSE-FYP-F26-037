"use client";

import Link from "next/link";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AdminNavbar from "./AdminNavbar";
import AdminSidebar from "./AdminSidebar";
import { isPreviewRoute } from "@/components/console/nav";

const pageTitles = { admin: "Platform overview", workspaces: "Workspaces", users: "Accounts & roles", billing: "Plans & billing", monitoring: "Monitoring", "platform-health": "Platform health", repositories: "Repositories", deployments: "Delivery", incidents: "Incidents", notifications: "Notifications", remediation: "Remediation", rollbacks: "Rollbacks", inbox: "Inbox", members: "Members", webhooks: "Webhook deliveries", evaluation: "Evaluation", integrations: "Global integrations", audit: "Activity logs", settings: "System settings" };

function AdminCommandMenu({ onClose }) {
  const [query, setQuery] = useState("");
  const links = [["Platform overview", "/admin"], ["Workspace records", "/admin/workspaces"], ["Accounts & roles", "/admin/users"], ["Audit log", "/admin/audit"]];
  return <div className="fixed inset-0 z-[70] flex items-start justify-center bg-[#0d1310]/45 px-4 pt-[15vh]" onClick={onClose}><div onClick={(event) => event.stopPropagation()} className="w-full max-w-lg overflow-hidden rounded-xl border border-[#ddd9d0] bg-[#fbfaf6] shadow-2xl"><div className="flex items-center gap-3 border-b border-[#e8e5dd] px-4"><i className="ri-search-line text-[#7c847d]" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search workspaces, accounts, audit…" className="h-14 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#9a9f99]" /><button onClick={onClose} className="font-mono text-[9px] text-[#858c84]">ESC</button></div><div className="p-3"><span className="px-2 font-mono text-[8px] uppercase tracking-[.14em] text-[#8c928b]">{query ? "Search results" : "Quick jump"}</span>{links.filter(([label]) => label.toLowerCase().includes(query.toLowerCase())).map(([label, href]) => <Link href={href} onClick={onClose} key={href} className="mt-1 flex items-center gap-3 rounded-md px-2 py-2.5 text-xs text-[#414941] hover:bg-[#f0eee8]"><i className="ri-arrow-right-line text-[#176454]" />{label}</Link>)}</div></div></div>;
}

export default function AdminShell({ children }) {
  const pathname = usePathname() || "/admin";
  const [expanded, setExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // The section is the segment after /admin, so detail pages show their section name, not the record id.
  const segment = pathname.split("/").filter(Boolean)[1] || "admin";
  const breadcrumb = pageTitles[segment] || segment.replaceAll("-", " ");
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setSearchOpen(true); }
      if (event.key === "Escape") { setSearchOpen(false); setMobileOpen(false); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const rail = expanded ? "md:w-[236px]" : "md:w-[64px]";
  const offset = expanded ? "md:ml-[236px]" : "md:ml-[64px]";
  return <div className="min-h-screen bg-[#f4f2ec] text-[#121813] selection:bg-[#c5dfd4]">
    <AdminSidebar expanded={expanded} pathname={pathname} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} className={rail} />
    <div className={`${offset} min-h-screen transition-[margin] duration-200`}>
      <AdminNavbar breadcrumb={breadcrumb} expanded={expanded} onToggleSidebar={() => setExpanded((value) => !value)} onOpenMobile={() => setMobileOpen(true)} onOpenSearch={() => setSearchOpen(true)} previewPage={isPreviewRoute(pathname)} />
      {children}
    </div>
    {searchOpen && <AdminCommandMenu onClose={() => setSearchOpen(false)} />}
  </div>;
}
