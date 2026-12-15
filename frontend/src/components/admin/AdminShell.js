"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AdminNavbar from "./AdminNavbar";
import AdminSidebar from "./AdminSidebar";

const pageTitles = {
  admin: "Platform overview",
  workspaces: "Workspaces",
  users: "Accounts & roles",
  billing: "Plans & billing",
  monitoring: "Platform health",
  integrations: "Global integrations",
  audit: "Audit log",
  settings: "System settings",
};

const jumpLinks = [
  ["Platform overview", "/admin"],
  ["Workspaces", "/admin/workspaces"],
  ["Accounts & roles", "/admin/users"],
  ["Platform health", "/admin/monitoring"],
  ["Global integrations", "/admin/integrations"],
  ["Audit log", "/admin/audit"],
  ["System settings", "/admin/settings"],
];

function AdminCommandMenu({ onClose }) {
  const [query, setQuery] = useState("");
  const matches = jumpLinks.filter(([label]) => label.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-[#0d1310]/45 px-4 pt-[15vh]" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()} className="w-full max-w-lg overflow-hidden rounded-xl border border-[#ddd9d0] bg-[#fbfaf6] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#e8e5dd] px-4">
          <i className="ri-search-line text-[#7c847d]" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Jump to a platform page…"
            aria-label="Jump to a platform page"
            className="h-14 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#9a9f99]"
          />
          <button onClick={onClose} className="font-mono text-[9px] text-[#858c84]">ESC</button>
        </div>
        <div className="p-3">
          {matches.length === 0 && <p className="px-2 py-3 text-xs text-[#7a817b]">No platform page matches.</p>}
          {matches.map(([label, href]) => (
            <a href={href} onClick={onClose} key={href} className="mt-1 flex items-center gap-3 rounded-md px-2 py-2.5 text-xs text-[#414941] hover:bg-[#f0eee8]">
              <i className="ri-arrow-right-line text-[#176454]" />
              {label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function AdminShell({ children }) {
  const pathname = usePathname() || "/admin";
  const [expanded, setExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const segment = pathname.split("/").filter(Boolean).at(-1) || "admin";
  const breadcrumb = pageTitles[segment] || segment.replaceAll("-", " ");

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const rail = expanded ? "md:w-[236px]" : "md:w-[64px]";
  const offset = expanded ? "md:ml-[236px]" : "md:ml-[64px]";

  return (
    <div className="min-h-screen bg-[#f4f2ec] text-[#121813] selection:bg-[#c5dfd4]">
      <AdminSidebar
        expanded={expanded}
        pathname={pathname}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        className={rail}
      />
      <div className={`${offset} min-h-screen transition-[margin] duration-200`}>
        <AdminNavbar
          breadcrumb={breadcrumb}
          pathname={pathname}
          expanded={expanded}
          onToggleSidebar={() => setExpanded((value) => !value)}
          onOpenMobile={() => setMobileOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
        />
        {children}
      </div>
      {searchOpen && <AdminCommandMenu onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
