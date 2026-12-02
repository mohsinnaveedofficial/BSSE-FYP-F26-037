"use client";

import { useState } from "react";
import Link from "next/link";
import Logo from "../landing/Logo";
import { saveWorkspace, workspaceSlugExists } from "./workspaceStore";

const teamSizes = ["Just me", "2–10", "11–50", "51–200", "200+"];

function toSlug(value) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

function WorkspaceBenefits() {
  return (
    <aside className="border-t border-[var(--line)] bg-[#f4f2ec] p-6 lg:border-l lg:border-t-0 lg:p-9">
      <p className="mono-label text-[#8a918b]">what you get</p>
      <ul className="mt-5 space-y-4">
        {[
          "One workspace can hold every repository your team owns.",
          "Members hold one role per account: Team Member, Admin, Super Admin.",
          "Approval rules are configured per repository, not per person.",
        ].map((item) => (
          <li key={item} className="flex items-start gap-2.5 text-[12px] leading-[1.65] text-[#505952]">
            <i className="ri-check-line mt-0.5 text-[14px] text-[#0f5f4f]" />
            {item}
          </li>
        ))}
      </ul>
      <p className="mono mt-8 border-t border-[var(--line)] pt-4 text-[9px] uppercase leading-[1.7] tracking-[0.1em] text-[#8a918b]">
        you become the first admin · a super admin can add more later
      </p>
    </aside>
  );
}

export default function WorkspaceNewView() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [teamSize, setTeamSize] = useState("2–10");
  const [error, setError] = useState("");
  const [createdWorkspace, setCreatedWorkspace] = useState(null);
  const [creating, setCreating] = useState(false);

  function createWorkspace(workspaceName, workspaceSlug = toSlug(workspaceName), isDemo = false) {
    const cleanName = workspaceName.trim();
    const cleanSlug = toSlug(workspaceSlug);
    if (cleanName.length < 2) {
      setError("Give the workspace a name of at least two characters. The URL slug follows automatically.");
      return;
    }
    if (!cleanSlug || cleanSlug.length < 2) {
      setError("Enter a workspace URL slug with at least two letters or numbers.");
      return;
    }
    if (!isDemo) {
      try {
        if (workspaceSlugExists(cleanSlug)) {
          setError("That workspace URL is already in use. Choose a different slug.");
          return;
        }
      } catch {
        setError("The saved workspace list couldn't be read. Check site storage and try again.");
        return;
      }
    }

    setError("");
    setCreating(true);
    const workspace = {
      name: cleanName,
      slug: cleanSlug,
      initials: cleanName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
      role: "Admin",
      plan: teamSize === "Just me" ? "Free" : teamSize === "200+" ? "Enterprise" : "Team",
      repositories: 0,
      members: 1,
      incidents: 0,
      teamSize,
    };

    if (isDemo) {
      Object.assign(workspace, {
        role: "Super admin",
        plan: "Scale",
        repositories: 6,
        members: 8,
        incidents: 2,
      });
    }

    try {
      saveWorkspace(workspace);
      setCreatedWorkspace({ ...workspace, isDemo });
    } catch {
      setError("The workspace couldn't be saved in this browser. Check site storage and try again.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <header className="flex h-[64px] items-center justify-between border-b border-[var(--line)] px-6 lg:px-12">
        <Logo />
        <div className="flex items-center gap-5">
          <span className="mono hidden text-[9px] uppercase tracking-[0.12em] text-[#8a918b] sm:inline">new workspace</span>
          <Link href="/auth/login" className="mono-label cursor-pointer text-[#8a918b] hover:text-[#0c1210]">Sign out</Link>
        </div>
      </header>

      <main className="mx-auto grid min-h-[calc(100vh-64px)] max-w-[1120px] lg:grid-cols-[1.25fr_0.75fr]">
        <section className="px-6 py-10 lg:px-12 lg:py-14">
          {createdWorkspace ? (
            <>
              <p className="mono-label text-[#0f5f4f]">workspace ready</p>
              <h1 className="display mt-3 text-[clamp(2rem,4vw,2.7rem)] leading-tight text-[#0c1210]">
                {createdWorkspace.name} is connected.
              </h1>
              <p className="mt-3 max-w-[560px] text-[13px] leading-[1.7] text-[#5d6660]">
                The workspace exists with {createdWorkspace.teamSize} people expected. Next: connect a repository so OpsIntel has something to watch, or invite the people who will approve production changes.
              </p>

              <div className="mt-7 space-y-2.5">
                <Link href="/github-handoff" className="group flex items-center gap-3 rounded-[5px] border border-[var(--line)] bg-white p-3.5 transition-colors hover:border-[var(--line-strong)]">
                  <i className="ri-git-repository-line text-[17px] text-[#0f5f4f]" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-[#0c1210]">Connect repository</span>
                    <span className="mono mt-0.5 block text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">detect stack + pipeline</span>
                  </span>
                  <i className="ri-arrow-right-line text-[14px] text-[#8a918b] group-hover:text-[#0c1210]" />
                </Link>
                <Link href="/settings/members" className="group flex items-center gap-3 rounded-[5px] border border-[var(--line)] bg-white p-3.5 transition-colors hover:border-[var(--line-strong)]">
                  <i className="ri-user-add-line text-[17px] text-[#0f5f4f]" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-[#0c1210]">Invite a teammate</span>
                    <span className="mono mt-0.5 block text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">approvals need two admins</span>
                  </span>
                  <i className="ri-arrow-right-line text-[14px] text-[#8a918b] group-hover:text-[#0c1210]" />
                </Link>
                <Link href="/dashboard" className="group flex items-center gap-3 rounded-[5px] border border-[var(--line)] bg-white p-3.5 transition-colors hover:border-[var(--line-strong)]">
                  <i className="ri-dashboard-3-line text-[17px] text-[#0f5f4f]" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-[#0c1210]">Open dashboard</span>
                    <span className="mono mt-0.5 block text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">empty until a repo is added</span>
                  </span>
                  <i className="ri-arrow-right-line text-[14px] text-[#8a918b] group-hover:text-[#0c1210]" />
                </Link>
              </div>
              <p className="mono mt-6 text-[9px] uppercase tracking-[0.08em] text-[#9aa19b]">
                {createdWorkspace.isDemo ? "demo workspace" : "workspace"} · created locally, nothing was written to a server
              </p>
            </>
          ) : (
            <>
              <p className="mono-label text-[#8a918b]">workspace setup</p>
              <h1 className="display mt-3 text-[clamp(2rem,4vw,2.7rem)] leading-tight text-[#0c1210]">Create a workspace.</h1>
              <p className="mt-3 max-w-[560px] text-[13px] leading-[1.7] text-[#5d6660]">
                A workspace holds repositories, incidents and the people who approve changes. Most teams need exactly one.
              </p>

              <form
                className="mt-7 space-y-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  createWorkspace(name, slug);
                }}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-[11px] font-medium text-[#414a44]">
                    workspace name
                    <input
                      name="workspace-name"
                      autoComplete="organization"
                      value={name}
                      onChange={(event) => {
                        const nextName = event.target.value;
                        setName(nextName);
                        if (!slugEdited) setSlug(toSlug(nextName));
                        setError("");
                      }}
                      placeholder="Northwind Labs"
                      className="field-input mt-1.5 h-11 w-full rounded-[4px] px-3 text-[13px]"
                    />
                  </label>
                  <label className="block text-[11px] font-medium text-[#414a44]">
                    url slug
                    <span className="mt-1.5 flex h-11 items-center rounded-[4px] border border-[var(--line-strong)] bg-white px-3">
                      <span className="mono text-[10px] text-[#8a918b]">opsintel.app/</span>
                      <input
                        name="workspace-slug"
                        autoComplete="off"
                        value={slug}
                        onChange={(event) => {
                          setSlug(toSlug(event.target.value));
                          setSlugEdited(true);
                          setError("");
                        }}
                        placeholder="northwind-labs"
                        className="mono min-w-0 flex-1 border-0 bg-transparent pl-1 text-[11px] text-[#0c1210] outline-none"
                      />
                    </span>
                  </label>
                </div>

                <fieldset>
                  <legend className="text-[11px] font-medium text-[#414a44]">team size</legend>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {teamSizes.map((size) => (
                      <button
                        key={size}
                        type="button"
                        aria-pressed={teamSize === size}
                        onClick={() => setTeamSize(size)}
                        className={`cursor-pointer rounded-[4px] border px-3 py-1.5 text-[11px] transition-colors ${teamSize === size ? "border-[#0c1210] bg-[#0c1210] text-white" : "border-[var(--line-strong)] bg-white text-[#4c544f] hover:border-[#0c1210]"}`}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                  <p className="mono mt-2 text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">used to suggest a plan · nothing is charged</p>
                </fieldset>

                {error && <p role="alert" className="text-[11.5px] leading-relaxed text-[#b23f20]">{error}</p>}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#0c1210] px-4 py-2.5 text-[12px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-wait disabled:opacity-60"
                  >
                    {creating ? "Creating…" : "Create workspace"}
                    {!creating && <i className="ri-arrow-right-line text-[13px]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setName("Northwind Labs");
                      setSlug("northwind-labs");
                      setSlugEdited(true);
                      createWorkspace("Northwind Labs", "northwind-labs", true);
                    }}
                    className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-2.5 text-[11px] text-[#4c544f] hover:bg-white"
                  >
                    use demo workspace
                  </button>
                  <Link href="/select-workspace" className="cursor-pointer px-1 py-2.5 text-[11px] text-[#0f5f4f] underline-offset-4 hover:underline">
                    I already have one
                  </Link>
                </div>
              </form>

              {error && <p className="sr-only" aria-live="polite">{error}</p>}
              <Link href="/select-workspace" className="mono mt-8 inline-flex cursor-pointer text-[9px] uppercase tracking-[0.08em] text-[#7b837d] hover:text-[#0c1210]">
                ← back to workspace list
              </Link>
            </>
          )}
        </section>
        <WorkspaceBenefits />
      </main>
    </div>
  );
}
