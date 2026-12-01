"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Rail from "./Rail";
import Topbar from "./Topbar";
import CommandPalette from "./CommandPalette";
import { useMe } from "@/lib/api/hooks";
import { useRealtimeEvents } from "@/lib/socket/realtime";

export default function ConsoleShell({ children }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const { data: me } = useMe();
  useRealtimeEvents({ enabled: Boolean(me) });

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-h-screen w-full bg-[var(--paper)]">
      <aside
        className="sticky top-0 hidden h-screen flex-none overflow-hidden transition-[width] duration-200 ease-out lg:block"
        style={{ width: collapsed ? 64 : 236 }}
      >
        <Rail collapsed={collapsed} onOpenPalette={() => setPaletteOpen(true)} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[#0c1210]/50" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[236px] shadow-2xl">
            <Rail
              onNavigate={() => setMobileOpen(false)}
              onOpenPalette={() => {
                setMobileOpen(false);
                setPaletteOpen(true);
              }}
            />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          onOpenMobile={() => setMobileOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <main className="console-in min-w-0 flex-1">{children}</main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}