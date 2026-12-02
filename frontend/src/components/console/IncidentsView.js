"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  useProjectIncidents,
  useProjects,
  useUpdateIncidentStateMutation,
} from "@/lib/api/hooks";
import { useRealtimeEvents } from "@/lib/socket/realtime";
import {
  updateIncidentStateSchema,
  validateWithSchema,
} from "@/lib/validation/schemas";

const STATE_TABS = [
  { label: "All", state: undefined },
  { label: "Detected", state: "DETECTED" },
  { label: "Analyzing", state: "ANALYZING" },
  { label: "Suspect found", state: "SUSPECT_FOUND" },
  { label: "Notified", state: "NOTIFIED" },
  { label: "Resolved", state: "RESOLVED" },
  { label: "Dismissed", state: "DISMISSED" },
];

const SEVERITY_BADGE = {
  CRITICAL: "sev--1",
  HIGH: "sev--2",
  MEDIUM: "sev--3",
  LOW: "sev--4",
};

const STATE_COLOR = {
  DETECTED: "#c1441d",
  ANALYZING: "#96680f",
  SUSPECT_FOUND: "#96680f",
  NOTIFIED: "#0f5f4f",
  RESOLVED: "#0f5f4f",
  DISMISSED: "#8a918b",
};

export default function IncidentsView() {
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [tab, setTab] = useState("All");
  const [query, setQuery] = useState("");

  const { data: projectsData, isLoading: projectsLoading } = useProjects({
    page: 1,
    perPage: 50,
  });
  const projects = projectsData?.items ?? [];
  const activeProjectId = selectedProjectId || projects[0]?.id || "";
  const activeProject = projects.find((p) => p.id === activeProjectId);

  const activeState = STATE_TABS.find((t) => t.label === tab)?.state;
  const { data: incidentsData, isLoading: incidentsLoading } =
    useProjectIncidents(activeProjectId, {
      page: 1,
      perPage: 30,
      ...(activeState ? { state: activeState } : {}),
    });

  useRealtimeEvents({
    enabled: Boolean(activeProjectId),
    projectId: activeProjectId || null,
  });

  const updateStateMutation = useUpdateIncidentStateMutation();

  const incidents = incidentsData?.items ?? [];
  const openCount = incidents.filter(
    (i) => i.state !== "RESOLVED" && i.state !== "DISMISSED"
  ).length;
  const suspectCount = incidents.filter(
    (i) => i.state === "SUSPECT_FOUND" || i.state === "NOTIFIED"
  ).length;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return incidents.filter((i) => {
      if (!q) return true;
      return `${i.id} ${i.title} ${i.severity} ${i.state}`
        .toLowerCase()
        .includes(q);
    });
  }, [incidents, query]);

  async function handleQuickTransition(e, incidentId, nextState) {
    e.preventDefault();
    e.stopPropagation();
    const parsed = validateWithSchema(updateIncidentStateSchema, {
      state: nextState,
      reason: `Marked ${nextState.toLowerCase()} from console`,
    });
    if (!parsed.success) return;
    await updateStateMutation.mutateAsync({ id: incidentId, ...parsed.data });
  }

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">incidents</span>
              {activeProject && (
                <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                  {activeProject.githubRepoFullName}
                </span>
              )}
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Every alert has a paper trail.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              An incident holds its telemetry, the commits that could explain it, and the remediation it produced. Nothing is executed on your behalf.
            </p>
          </div>

          <div className="flex flex-none flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <select
                aria-label="Select project"
                value={activeProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="field-input h-8 rounded-[4px] px-2.5 text-[12px]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.githubRepoFullName}
                  </option>
                ))}
              </select>
            )}
            <Link
              href="/monitoring"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-pulse-line text-[13px]" />
              Open monitoring
            </Link>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="mb-5 flex flex-col gap-3 border-b border-[var(--line)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">open</span>
              <span className="mono text-[13px]" style={{ color: "#c1441d" }}>{openCount}</span>
            </span>
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">suspects / notified</span>
              <span className="mono text-[13px]" style={{ color: "#96680f" }}>{suspectCount}</span>
            </span>
            <span className="flex items-baseline gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">total</span>
              <span className="mono text-[13px] text-[#0c1210]">{incidentsData?.total ?? 0}</span>
            </span>
          </div>

          <div className="relative w-full sm:w-[248px]">
            <i className="ri-search-line pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[#a0a6a0]" />
            <input
              placeholder="Search id, title or severity"
              aria-label="Search incidents"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="field-input h-8 w-full rounded-[4px] pl-8 pr-2.5 text-[12px]"
            />
          </div>
        </div>

        <div className="no-scrollbar -mt-1 mb-1 flex gap-4 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Filter incidents by status">
          {STATE_TABS.map((t) => (
            <button
              key={t.label}
              role="tab"
              aria-selected={tab === t.label}
              type="button"
              onClick={() => setTab(t.label)}
              className={`mono cursor-pointer whitespace-nowrap pb-2 text-[9.5px] uppercase tracking-[0.13em] transition-colors border-b-2 ${
                tab === t.label
                  ? "border-[#0f5f4f] text-[#0c1210]"
                  : "border-transparent text-[#8a918b] hover:text-[#0c1210]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <ul aria-live="polite">
          {(projectsLoading || incidentsLoading) && (
            <li className="border-b border-[var(--line)] py-8 text-center text-[13px] text-[#5d6660]">
              Loading incidents…
            </li>
          )}

          {!projectsLoading && !activeProjectId && (
            <li className="flex flex-col items-center gap-2 border-b border-[var(--line)] py-10 text-center">
              <p className="text-[13px] text-[#5d6660]">Connect a repository first to monitor incidents.</p>
              <Link href="/repositories" className="mono text-[10px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">
                Go to repositories →
              </Link>
            </li>
          )}

          {rows.map((i) => (
            <li key={i.id} className="border-b border-[var(--line)]">
              <Link
                href={`/incidents/${i.id}`}
                className="group grid cursor-pointer grid-cols-1 gap-2 py-3.5 transition-colors hover:bg-white sm:grid-cols-[92px_minmax(0,1fr)_140px_130px_120px] sm:items-center sm:gap-4 sm:px-2"
              >
                <div className="flex items-center gap-2 sm:block">
                  <span className={`sev ${SEVERITY_BADGE[i.severity] || "sev--3"}`}>{i.severity}</span>
                  <span className="mono ml-2 text-[10px] text-[#a8ada7] sm:ml-0 sm:mt-1 sm:block">
                    {i.id.slice(0, 8)}
                  </span>
                </div>

                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium tracking-[-0.005em] text-[#0c1210] transition-colors group-hover:text-[#0f5f4f]">
                    {i.title}
                  </p>
                  <p className="mono mt-1 truncate text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                    {activeProject?.name || "service"} · {i.fingerprints?.length ?? 0} fingerprint(s)
                  </p>
                </div>

                <div className="sm:text-right">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
                    <span className="dotm" style={{ backgroundColor: STATE_COLOR[i.state] || "#8a918b" }} />
                    {i.state}
                  </span>
                </div>

                <div className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#a8ada7] sm:text-right">
                  {i.suspects?.length ?? 0} suspect{(i.suspects?.length ?? 0) === 1 ? "" : "s"}
                </div>

                <div className="flex items-center justify-between sm:justify-end sm:gap-2">
                  {i.state !== "RESOLVED" && i.state !== "DISMISSED" && (
                    <button
                      type="button"
                      onClick={(e) => handleQuickTransition(e, i.id, "RESOLVED")}
                      disabled={updateStateMutation.isPending}
                      className="mono cursor-pointer rounded border border-[var(--line-strong)] px-2 py-0.5 text-[9.5px] uppercase text-[#0f5f4f] hover:bg-[#edf6f2]"
                    >
                      Resolve
                    </button>
                  )}
                  <i className="ri-arrow-right-up-line text-[13px] text-[#c4c8c2] transition-colors group-hover:text-[#0f5f4f]" />
                </div>
              </Link>
            </li>
          ))}

          {!projectsLoading && !incidentsLoading && activeProjectId && rows.length === 0 && (
            <li className="flex flex-col items-center gap-2 border-b border-[var(--line)] py-10 text-center">
              <p className="text-[13px] text-[#5d6660]">No incidents match these filters.</p>
              <button
                type="button"
                onClick={() => {
                  setTab("All");
                  setQuery("");
                }}
                className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline"
              >
                Reset filters
              </button>
            </li>
          )}
        </ul>
      </div>
    </>
  );
}