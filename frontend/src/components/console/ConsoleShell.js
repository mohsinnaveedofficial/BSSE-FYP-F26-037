"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Rail from "./Rail";
import Topbar from "./Topbar";
import CommandPalette from "./CommandPalette";
import BrandLoader from "@/components/brand/BrandLoader";
import { useMe } from "@/lib/api/hooks";
import { needsWorkspaceOnboarding } from "@/lib/routing";
import { useIncidentPolling, useRealtimeEvents } from "@/lib/socket/realtime";

export default function ConsoleShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { data: me, isPending, isError, error } = useMe();
  const status = error?.response?.status;
  const signedOut = isError && (status === 401 || status === 403);
  // Team onboarding is for workspace owners. A super admin never gets it.
  const onboarding = needsWorkspaceOnboarding(me);
  // A platform owner has no workspace. The console is never shown to them, only /admin.
  const platformOwner = me?.role === "super_admin";

  const { connected: realtimeConnected } = useRealtimeEvents({ enabled: Boolean(me) && !platformOwner });
  useIncidentPolling({ enabled: Boolean(me) && !platformOwner && !realtimeConnected });

  useEffect(() => {
    if (signedOut) {
      router.replace(`/auth/login?next=${encodeURIComponent(pathname)}`);
    } else if (platformOwner) {
      router.replace("/admin");
    } else if (onboarding) {
      router.replace("/onboarding");
    }
  }, [signedOut, platformOwner, onboarding, pathname, router]);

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

  // Never render the console until we know who is signed in. This replaces
  // the old behaviour of briefly showing placeholder user data on reload.
  if (isPending || signedOut || onboarding || platformOwner) {
    return (
      <BrandLoader
        label={
          signedOut ? "Redirecting to sign in" : platformOwner ? "Opening platform admin" : "Loading your workspace"
        }
      />
    );
  }

  if (isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--paper)] px-6 text-center">
        <p className="mono-label text-[#8a918b]">connection problem</p>
        <p className="max-w-sm text-[13.5px] leading-[1.65] text-[#5d6660]">
          We couldn&apos;t reach the OpsIntel API to load your workspace. Check that the backend is running, then try again.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-2 cursor-pointer rounded-md bg-[#0c1210] px-4 py-2 text-[12.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f]"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-[var(--paper)]">
      <aside
        className="sticky top-0 hidden h-screen flex-none overflow-hidden transition-[width] duration-200 ease-out lg:block"
        style={{ width: collapsed ? 64 : 236 }}
      >
        <Rail me={me} collapsed={collapsed} onOpenPalette={() => setPaletteOpen(true)} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[#0c1210]/50" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[236px] shadow-2xl">
            <Rail
              me={me}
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
          me={me}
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
