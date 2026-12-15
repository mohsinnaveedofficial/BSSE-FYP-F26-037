"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Logo from "../landing/Logo";
import {
  DEFAULT_WORKSPACES,
  getSelectedWorkspaceSnapshot,
  getServerSelectedWorkspaceSnapshot,
  getWorkspaceSnapshot,
  readWorkspaces,
  saveSelectedWorkspace,
  subscribeToSelectedWorkspace,
  subscribeToWorkspaces,
} from "./workspaceStore";

export default function WorkspaceSelectView() {
  const router = useRouter();
  const workspaceSnapshot = useSyncExternalStore(
    subscribeToWorkspaces,
    getWorkspaceSnapshot,
    () => "[]",
  );
  const selectedSnapshot = useSyncExternalStore(
    subscribeToSelectedWorkspace,
    getSelectedWorkspaceSnapshot,
    getServerSelectedWorkspaceSnapshot,
  );
  const workspaceResult = useMemo(() => {
    try {
      return { workspaces: readWorkspaces(workspaceSnapshot), error: "" };
    } catch {
      return {
        workspaces: DEFAULT_WORKSPACES,
        error: "The saved workspace list couldn't be read. Check site storage or clear the corrupted preview data.",
      };
    }
  }, [workspaceSnapshot]);
  const workspaces = workspaceResult.workspaces;
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const selected = workspaces.find(({ slug }) => slug === selectedSnapshot) ?? workspaces[0];

  function chooseWorkspace(workspace) {
    setError("");
    setOpening(false);
    try {
      saveSelectedWorkspace(workspace.slug);
    } catch {
      setError("The selection couldn't be saved in this browser. Check site storage and try again.");
    }
  }

  function openWorkspace() {
    if (!selected) return;
    if (selected.suspended) {
      setError("This workspace is suspended. Ask a workspace admin to restore access before opening it.");
      return;
    }

    setError("");
    setOpening(true);
    window.setTimeout(() => router.push("/dashboard"), 250);
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <header className="flex h-[64px] items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
        <Logo />
        <div className="flex items-center gap-5">
          <span className="mono hidden text-[9px] uppercase tracking-[0.12em] text-[#8a918b] sm:inline">select workspace</span>
          <Link href="/auth/login" className="mono-label cursor-pointer text-[#8a918b] hover:text-[#0c1210]">Sign out</Link>
        </div>
      </header>

      <main className="mx-auto grid min-h-[calc(100vh-64px)] max-w-[1180px] lg:grid-cols-[1.25fr_0.75fr]">
        <section className="px-6 py-9 lg:px-12 lg:py-12">
          <p className="mono-label text-[#8a918b]">membership</p>
          <h1 className="display mt-3 text-[clamp(2rem,4vw,2.7rem)] leading-tight text-[#0c1210]">Choose where to work.</h1>
          <p className="mt-3 max-w-[620px] text-[13px] leading-[1.7] text-[#5d6660]">
            You belong to {workspaces.length} workspaces. The role shown is the one you hold there — the sidebar adapts once you open it.
          </p>

          <ul className="mt-6 space-y-2" aria-label="Your workspaces">
            {workspaces.map((workspace) => {
              const isSelected = selected?.slug === workspace.slug;
              return (
                <li key={workspace.slug}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => chooseWorkspace(workspace)}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-[5px] border p-3 text-left transition-colors ${isSelected ? "border-[#8bb7a5] bg-[#edf4ef]" : "border-[var(--line)] bg-white hover:border-[var(--line-strong)]"}`}
                  >
                    <span className="mono flex h-9 w-9 flex-none items-center justify-center rounded-[4px] bg-[#e6f0eb] text-[10px] font-medium text-[#0f5f4f]">{workspace.initials}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[12.5px] font-medium text-[#0c1210]">{workspace.name}</span>
                        <span className={`mono inline-flex items-center gap-1 text-[9px] ${workspace.role === "Member" ? "text-[#647169]" : "text-[#8b6820]"}`}>
                          <i className={workspace.role === "Member" ? "ri-user-line" : "ri-shield-star-line"} />
                          {workspace.role}
                        </span>
                        {workspace.suspended && <span className="mono rounded-[2px] bg-[#fbeee8] px-1 text-[8px] uppercase text-[#a44222]">suspended</span>}
                      </span>
                      <span className="mono mt-1 block truncate text-[9px] text-[#8a918b]">
                        {workspace.slug} · {workspace.plan} · {workspace.repositories} repositories · {workspace.members} members
                      </span>
                    </span>
                    <span className="flex flex-none flex-col items-end gap-1">
                      <span className={`mono rounded-[3px] px-1.5 py-0.5 text-[8px] ${workspace.incidents ? "bg-[#fbeee8] text-[#a44222]" : "bg-[#e6f0eb] text-[#306b56]"}`}>
                        {workspace.incidents ? `${workspace.incidents} open` : "healthy"}
                      </span>
                      <span className="mono text-[8px] uppercase tracking-[0.08em] text-[#8a918b]">{isSelected ? "selected" : "select"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {(error || workspaceResult.error) && (
            <p role="alert" className="mt-3 text-[11.5px] leading-relaxed text-[#b23f20]">
              {error || workspaceResult.error}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openWorkspace}
              disabled={opening || selected?.suspended}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#0c1210] px-4 py-2.5 text-[12px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {opening ? "Opening…" : "Open workspace"}
              {!opening && <i className="ri-arrow-right-line text-[13px]" />}
            </button>
            <span className="text-[11px] text-[#7b837d]">{selected ? `opening ${selected.name}` : "Choose a workspace to continue"}</span>
          </div>
        </section>

        <aside className="flex flex-col justify-between border-t border-[var(--line)] bg-[#f4f2ec] p-6 lg:border-l lg:border-t-0 lg:p-9">
          <div className="rounded-[5px] border border-[var(--line)] bg-[#fbf9f4] p-4">
            <p className="mono-label text-[#8a918b]">signed in</p>
            <div className="mt-3 flex items-center gap-3">
              <span className="mono flex h-9 w-9 items-center justify-center rounded-full bg-[#e6f0eb] text-[10px] text-[#0f5f4f]">RO</span>
              <span>
                <span className="block text-[12px] font-medium text-[#0c1210]">Ruth Okafor</span>
                <span className="mono block text-[9px] text-[#8a918b]">r.okafor@opsintel.dev</span>
              </span>
            </div>
            <p className="mt-3 text-[11px] leading-[1.6] text-[#737b75]">one role per account · each workspace may grant a different one</p>
          </div>

          <Link href="/workspaces/new" className="mt-4 flex items-center gap-3 rounded-[5px] border border-[var(--line)] bg-white p-3.5 transition-colors hover:border-[var(--line-strong)]">
            <span className="flex h-8 w-8 items-center justify-center rounded-[4px] bg-[#e6f0eb] text-[#0f5f4f]">
              <i className="ri-add-line text-[16px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] font-medium text-[#0c1210]">Create a workspace</span>
              <span className="block text-[11px] text-[#7b837d]">for a new team or client</span>
            </span>
            <i className="ri-arrow-right-line text-[14px] text-[#8a918b]" />
          </Link>
        </aside>
      </main>
    </div>
  );
}
