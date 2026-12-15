"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";
import RepositoryTable from "./RepositoryTable";
import {
  isGithubNotConnectedError,
  useConnectGithubMutation,
  useCreateProjectMutation,
  useGithubRepos,
  useMe,
  useProjects,
} from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import { createProjectSchema, validateWithSchema } from "@/lib/validation/schemas";

function mapProjectToRow(project) {
  const stackLabel =
    project.stack && project.stack !== "UNKNOWN" ? project.stack : "Detected pending";
  const hasTelemetry = Boolean(project.lokiLabels || project.prometheusJob);

  return {
    id: project.id,
    name: project.name || project.githubRepoFullName,
    status: project.stack === "UNKNOWN" ? "analysing" : "ready",
    attention: false,
    desc: project.githubRepoFullName,
    stack: [stackLabel, project.defaultBranch || "main"],
    more: project.isPrivate ? "private" : "public",
    meta: `${project.defaultBranch} · ${project.prometheusJob || "no prom job"}`,
    steps: [true, project.stack !== "UNKNOWN", hasTelemetry],
    done: hasTelemetry ? "3/3" : project.stack !== "UNKNOWN" ? "2/3" : "1/3",
    coverage: "—",
    health: project.stack !== "UNKNOWN" ? 95 : 80,
    healthColor: project.stack !== "UNKNOWN" ? "#0f5f4f" : "#96680f",
    last: project.updatedAt
      ? new Date(project.updatedAt).toLocaleDateString()
      : "recently",
  };
}

export default function RepositoryManager() {
  const router = useRouter();
  // Platform owners see every connected repository but do not connect repositories.
  const platformOwner = useMe().data?.role === "super_admin";
  const [connectOpen, setConnectOpen] = useState(false);
  const [manualRepo, setManualRepo] = useState("");
  const [selectedRepos, setSelectedRepos] = useState([]);
  const [formError, setFormError] = useState("");

  const {
    data: projectsData,
    isLoading: projectsLoading,
    refetch: refetchProjects,
    isFetching: projectsFetching,
  } = useProjects({ page: 1, perPage: 50 });

  const {
    data: githubReposData,
    isLoading: githubLoading,
    refetch: refetchGithub,
    error: githubError,
  } = useGithubRepos(
    { page: 1, perPage: 50 },
    { enabled: connectOpen }
  );
  const githubNotConnected = isGithubNotConnectedError(githubError);
  const connectGithub = useConnectGithubMutation();

  const createProject = useCreateProjectMutation();

  const projects = projectsData?.items ?? [];
  const repositories = projects.map(mapProjectToRow);
  // The API returns GitHub's snake_case fields.
  const availableToConnect = (githubReposData?.items ?? [])
    .filter((repo) => !repo.connected)
    .map((repo) => ({
      ...repo,
      fullName: repo.fullName ?? repo.full_name,
      defaultBranch: repo.defaultBranch ?? repo.default_branch,
    }));

  useEffect(() => {
    if (!connectOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setConnectOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [connectOpen]);

  function toggleSelection(fullName) {
    setSelectedRepos((current) =>
      current.includes(fullName)
        ? current.filter((item) => item !== fullName)
        : [...current, fullName]
    );
  }

  async function connectSelected() {
    setFormError("");
    const targets = [...selectedRepos];
    if (manualRepo.trim()) {
      const parsed = validateWithSchema(createProjectSchema, {
        githubRepoFullName: manualRepo.trim(),
      });
      if (!parsed.success) {
        setFormError(parsed.firstError);
        return;
      }
      targets.push(parsed.data.githubRepoFullName);
    }

    const uniqueTargets = [...new Set(targets)];
    if (uniqueTargets.length === 0) {
      setFormError("Select a repository or enter owner/repo.");
      return;
    }

    const created = [];
    for (const fullName of uniqueTargets) {
      const parsed = validateWithSchema(createProjectSchema, {
        githubRepoFullName: fullName,
      });
      if (!parsed.success) {
        setFormError(parsed.firstError);
        return;
      }
      created.push(await createProject.mutateAsync(parsed.data));
    }

    setSelectedRepos([]);
    setManualRepo("");
    setConnectOpen(false);
    // One repository connected: go straight to its onboarding preview.
    if (created.length === 1 && created[0]?.id) {
      router.push(`/repositories/${created[0].id}?tab=onboarding`);
    }
  }

  async function requestResync() {
    await refetchProjects();
    if (connectOpen) await refetchGithub();
    toast.add({ title: "Repositories synced with backend.", type: "success" });
  }

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">repositories</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                {projectsLoading ? "loading…" : `${repositories.length} connected`}
              </span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              What OpsIntel is watching.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Each repository is analysed on connection. Generated manifests, pipelines and
              telemetry wiring stay proposals until you approve them.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={requestResync}
              disabled={projectsFetching}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white disabled:cursor-wait disabled:opacity-60"
            >
              <i className={`ri-refresh-line text-[13px] ${projectsFetching ? "animate-spin" : ""}`} />
              {projectsFetching ? "Syncing…" : "Re-sync"}
            </button>
            {!platformOwner && (
              <button
                type="button"
                onClick={() => {
                  setSelectedRepos([]);
                  setManualRepo("");
                  setFormError("");
                  setConnectOpen(true);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
              >
                <i className="ri-add-line text-[13px]" />
                Connect repository
              </button>
            )}
          </div>
        </div>
      </div>

      <RepositoryTable repositories={repositories} />

      {connectOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConnectOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="connect-repository-title"
            className="max-h-[min(640px,90vh)] w-full max-w-[560px] overflow-y-auto rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
              <div>
                <p className="mono-label text-[#8a918b]">GitHub · Repositories</p>
                <h2
                  id="connect-repository-title"
                  className="mt-1 text-[18px] font-medium tracking-[-0.02em] text-[#0c1210]"
                >
                  Connect a repository
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConnectOpen(false)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-[#8a918b] hover:bg-[#efede6] hover:text-[#0c1210]"
                aria-label="Close dialog"
              >
                <i className="ri-close-line text-[17px]" />
              </button>
            </div>

            <div className="border-b border-[var(--line)] px-5 py-3">
              <label htmlFor="manual-repo" className="mono block text-[9.5px] uppercase tracking-[0.12em] text-[#8a918b]">
                Connect by full name (owner/repo)
              </label>
              <input
                id="manual-repo"
                type="text"
                placeholder="acme/checkout-api"
                value={manualRepo}
                onChange={(e) => {
                  setManualRepo(e.target.value);
                  if (formError) setFormError("");
                }}
                className="field-input mt-1.5 h-9 w-full rounded-[4px] px-3 text-[12.5px]"
              />
              {formError && (
                <p role="alert" className="mt-1.5 text-[11.5px] text-[#c1441d]">
                  {formError}
                </p>
              )}
            </div>

            <p className="mono px-5 py-3 text-[9px] uppercase tracking-[0.1em] text-[#8a918b]">
              Or pick from your GitHub repositories
            </p>

            <div className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {githubLoading && (
                <p className="px-5 py-6 text-center text-[12.5px] text-[#7a817b]">
                  Loading GitHub repositories…
                </p>
              )}
              {githubNotConnected && (
                <div className="flex flex-col items-center gap-3 px-5 py-6 text-center">
                  <i className="ri-github-fill text-[26px] text-[#0c1210]" />
                  <p className="max-w-[40ch] text-[12.5px] leading-[1.6] text-[#5d6660]">
                    {normalizeApiError(githubError).message}
                  </p>
                  <button
                    type="button"
                    onClick={() => connectGithub.mutate({ returnTo: "/repositories" })}
                    disabled={connectGithub.isPending}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#0c1210] px-3.5 py-1.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:opacity-60"
                  >
                    <i className="ri-github-fill text-[13px]" />
                    {connectGithub.isPending ? "Opening GitHub…" : "Connect GitHub"}
                  </button>
                </div>
              )}
              {githubError && !githubNotConnected && (
                <p className="px-5 py-6 text-center text-[12.5px] text-[#c1441d]">
                  {normalizeApiError(githubError).message}
                </p>
              )}
              {!githubLoading && !githubError && availableToConnect.length === 0 && (
                <p className="px-5 py-6 text-center text-[12.5px] text-[#7a817b]">
                  No additional GitHub repositories found. Enter owner/repo above to connect directly.
                </p>
              )}
              {availableToConnect.map((repo) => {
                const checked = selectedRepos.includes(repo.fullName);
                return (
                  <label
                    key={repo.id}
                    className="flex cursor-pointer items-start gap-3 px-5 py-3.5 transition-colors hover:bg-white"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelection(repo.fullName)}
                      className="mt-1 h-4 w-4 cursor-pointer accent-[#0f5f4f]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="mono text-[13px] font-medium text-[#0c1210]">
                          {repo.fullName}
                        </span>
                        <span className="mono rounded-[3px] border border-[var(--line)] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-[#7a817b]">
                          {repo.private ? "private" : "public"}
                        </span>
                      </span>
                      <span className="mt-1 block text-[11.5px] text-[#7a817b]">
                        Default branch: {repo.defaultBranch}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-4">
              <button
                type="button"
                onClick={() => setConnectOpen(false)}
                className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#4c544f] hover:bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={connectSelected}
                disabled={createProject.isPending}
                className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3.5 py-1.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {createProject.isPending ? "Connecting…" : "Connect"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
