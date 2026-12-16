"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  isAdminRole,
  useDeleteProjectMutation,
  useMe,
  useProject,
  useProjectAuditLog,
  useProjectCommits,
  useProjectDetectionChecks,
  useProjectIncidents,
  useProjectReleases,
  useTriggerManualCheckMutation,
  useUpdateProjectMutation,
} from "@/lib/api/hooks";
import { onboardingPollInterval, ONBOARDING_STATE_LABELS } from "@/lib/onboarding";
import {
  EMPTY_VALUE,
  firstLine,
  formatDateTime,
  formatRelative,
  humanize,
  shortSha,
} from "@/lib/format";
import NotificationPreferencesView from "./NotificationPreferencesView";
import OwnerAccountPanel from "./OwnerAccountPanel";
import RepositoryOnboarding from "./RepositoryOnboarding";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const TABS = [
  "Overview",
  "Onboarding",
  "Commits",
  "Deployments",
  "Detection checks",
  "Incidents",
  "Audit log",
  "Notifications",
  "Settings",
];

/** `?tab=onboarding` opens that tab (used right after connecting a repository). */
function tabFromQuery(value) {
  if (!value) return "Overview";
  return TABS.find((t) => t.toLowerCase() === value.toLowerCase()) ?? "Overview";
}

/**
 * The stored detection from the last preview: stack, reason and the settings
 * the generated files use. Read-only.
 */
function DetectionPanel({ detection }) {
  if (!detection) {
    return (
      <Panel label="stored detection">
        <p className="px-4 py-3 text-[12px] text-[#5d6660]">No stack detection stored yet. Run the onboarding preview.</p>
      </Panel>
    );
  }
  const settings = detection.settings;
  const rows = [
    ["Stack", detection.stack === "NESTJS" ? "NestJS" : detection.stack === "FASTAPI" ? "FastAPI" : detection.stack],
    ["Reason", detection.reason || "No reason recorded"],
    ["Detected at", formatDateTime(detection.detectedAt)],
    ...(settings
      ? [
        ["Framework", settings.framework],
        ["Runtime", `${settings.runtimeVersion} (${settings.runtimeVersionSource})`],
        ["Package manager", settings.packageManager],
        ["Install", settings.installCommand],
        ["Build", settings.buildCommand || EMPTY_VALUE],
        ["Test", settings.testCommand || EMPTY_VALUE],
        ["Start", settings.startCommand || EMPTY_VALUE],
        ["Port", `${settings.port} (${settings.portSource})`],
        ["Entry file", settings.entryFile || EMPTY_VALUE],
      ]
      : []),
  ];
  return (
    <Panel label="stored detection">
      <dl>
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5 last:border-0">
            <dt className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#a8ada7]">{label}</dt>
            <dd className="mono max-w-[65%] break-words text-right text-[11px] text-[#0c1210]">{String(value)}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
const PAGE_SIZE = 30;

const STATUS_COLOR = {
  success: "#0f5f4f",
  failure: "#c1441d",
  error: "#c1441d",
};

function ListFooter({ shown, total }) {
  if (total == null || total <= shown) return null;
  return (
    <p className="mono border-t border-[var(--line)] px-4 py-2 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
      showing {shown} of {total}
    </p>
  );
}

function Panel({ label, right = null, children }) {
  return (
    <section className="console-panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
        <span className="mono-label text-[#8a918b]">{label}</span>
        {right}
      </div>
      {children}
    </section>
  );
}

function CommitsTab({ query }) {
  if (query.isPending) return <LoadingState label="Loading commits…" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} title="Could not load commits." />;
  const items = query.data?.items ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        title="No commits yet."
        description="Commits appear here after the GitHub push webhook reaches OpsIntel."
      />
    );
  }
  return (
    <Panel label="commits">
      <ul>
        {items.map((commit) => (
          <li key={commit.id} className="border-b border-[var(--line)] px-4 py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              {commit.htmlUrl ? (
                <a
                  href={commit.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mono rounded-[2px] bg-[#f4f2ec] px-1 py-px text-[9.5px] text-[#5d6660] hover:underline"
                >
                  {shortSha(commit.sha)}
                </a>
              ) : (
                <span className="mono rounded-[2px] bg-[#f4f2ec] px-1 py-px text-[9.5px] text-[#5d6660]">
                  {shortSha(commit.sha)}
                </span>
              )}
              <span className="mono ml-auto text-[9.5px] text-[#a8ada7]">
                {formatRelative(commit.authoredAt)}
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-snug text-[#0c1210]">{firstLine(commit.message)}</p>
            <p className="mono mt-0.5 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
              {commit.authorName || EMPTY_VALUE}
            </p>
          </li>
        ))}
      </ul>
      <ListFooter shown={items.length} total={query.data?.total} />
    </Panel>
  );
}

function DeploymentsTab({ query }) {
  const triggerCheck = useTriggerManualCheckMutation();
  const [checkingId, setCheckingId] = useState(null);

  if (query.isPending) return <LoadingState label="Loading deployments…" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} title="Could not load deployments." />;
  const items = query.data?.items ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        title="No deployments yet."
        description="GitHub deployment status events will appear here once this repository deploys."
      />
    );
  }
  return (
    <Panel label="deployments">
      <div className="overflow-x-auto">
        <table className="data-table min-w-[640px]">
          <thead>
            <tr>
              <th>Commit</th>
              <th>Environment</th>
              <th>Status</th>
              <th>Migration</th>
              <th>Updated</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((release) => {
              const isChecking = triggerCheck.isPending && checkingId === release.id;
              return (
                <tr key={release.id}>
                  <td className="mono text-[11px] text-[#0c1210]">{shortSha(release.sha)}</td>
                  <td className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                    {release.environment || EMPTY_VALUE}
                  </td>
                  <td>
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[#4c544f]">
                      <span className="dotm" style={{ backgroundColor: STATUS_COLOR[release.status] || "#96680f" }} />
                      {humanize(release.status)}
                    </span>
                  </td>
                  <td className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#5d6660]">
                    {release.hasMigration ? "yes" : "no"}
                  </td>
                  <td className="mono text-[10px] text-[#8a918b]">
                    {formatRelative(release.statusOccurredAt)}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      disabled={isChecking || triggerCheck.isPending}
                      onClick={() => {
                        setCheckingId(release.id);
                        triggerCheck.mutate(release.id, {
                          onSettled: () => setCheckingId(null),
                        });
                      }}
                      className="mono cursor-pointer rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9.5px] uppercase tracking-[0.08em] text-[#0c1210] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isChecking ? "Checking…" : "Run check"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ListFooter shown={items.length} total={query.data?.total} />
    </Panel>
  );
}

const CHECK_STATUS_COLOR = {
  SUCCESS: "#0f5f4f",
  ERROR: "#c1441d",
  SKIPPED: "#8a918b",
  PENDING: "#96680f",
};

function DetectionChecksTab({ projectId }) {
  const checks = useProjectDetectionChecks(projectId, { perPage: 30 });
  if (checks.isPending) return <LoadingState label="Loading detection checks…" />;
  if (checks.isError) {
    return <ErrorState error={checks.error} onRetry={() => checks.refetch()} title="Could not load detection checks." />;
  }
  const items = Array.isArray(checks.data) ? checks.data : checks.data?.items ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        title="No detection checks yet."
        description="Post-deploy and manual detection checks (including skipped or non-firing checks) appear here."
      />
    );
  }
  return (
    <Panel label="detection checks">
      <div className="overflow-x-auto">
        <table className="data-table min-w-[720px]">
          <thead>
            <tr>
              <th>Time</th>
              <th>Status</th>
              <th>Window</th>
              <th>Incident</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {items.map((check) => {
              const summaryReason =
                check.errorMessage ||
                check.summary?.reason ||
                check.summary?.causeVerdict ||
                check.summary?.verdict ||
                EMPTY_VALUE;
              return (
                <tr key={check.id}>
                  <td className="mono text-[10px] text-[#8a918b]" title={formatDateTime(check.createdAt)}>
                    {formatRelative(check.createdAt)}
                  </td>
                  <td>
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[#4c544f]">
                      <span
                        className="dotm"
                        style={{ backgroundColor: CHECK_STATUS_COLOR[check.status] || "#8a918b" }}
                      />
                      {humanize(check.status)}
                    </span>
                  </td>
                  <td className="mono text-[10px] text-[#5d6660]">{check.windowMinutes}m</td>
                  <td className="mono text-[10px]">
                    {check.incidentId ? (
                      <Link href={`/incidents/${check.incidentId}`} className="text-[#0f5f4f] hover:underline">
                        {check.incidentCreated ? "Created" : "Updated"} ({check.incidentId.slice(0, 8)})
                      </Link>
                    ) : (
                      <span className="text-[#a8ada7]">none</span>
                    )}
                  </td>
                  <td className="max-w-[340px] truncate text-[11px] text-[#4c544f]" title={String(summaryReason)}>
                    {String(summaryReason)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function IncidentsTab({ query }) {
  if (query.isPending) return <LoadingState label="Loading incidents…" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} title="Could not load incidents." />;
  const items = query.data?.items ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        title="No incidents for this repository."
        description="Incidents appear when post-deploy checks detect a regression."
      />
    );
  }
  return (
    <Panel label="incidents">
      <ul>
        {items.map((incident) => (
          <li key={incident.id} className="border-b border-[var(--line)] px-4 py-3 last:border-0">
            <Link href={`/incidents/${incident.id}`} className="group block">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`sev sev--${incident.severity}`}>SEV-{incident.severity}</span>
                <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#5d6660]">
                  {humanize(incident.state)}
                </span>
                <span className="mono ml-auto text-[9.5px] text-[#a8ada7]">
                  {formatDateTime(incident.detectedAt)}
                </span>
              </div>
              <p className="mt-1 text-[12.5px] text-[#0c1210] group-hover:underline">{incident.title}</p>
            </Link>
          </li>
        ))}
      </ul>
      <ListFooter shown={items.length} total={query.data?.total} />
    </Panel>
  );
}

/** Compact "key: value" text for one side of an audit change. */
function describeChange(values) {
  if (!values || typeof values !== "object") return EMPTY_VALUE;
  const parts = Object.entries(values).map(([key, value]) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return `${key}: ${text.length > 60 ? `${text.slice(0, 57)}…` : text}`;
  });
  return parts.length ? parts.join(" · ") : EMPTY_VALUE;
}

function AuditLogTab({ projectId }) {
  const audit = useProjectAuditLog(projectId, { page: 1, perPage: 30 });
  if (audit.isPending) return <LoadingState label="Loading audit log…" />;
  if (audit.isError) {
    return <ErrorState error={audit.error} onRetry={() => audit.refetch()} title="Could not load the audit log." />;
  }
  const items = audit.data?.items ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        title="No audit entries yet."
        description="Recommendations, requests, approvals, rollbacks and incident resolutions are recorded here."
      />
    );
  }
  return (
    <Panel label="audit log">
      <div className="overflow-x-auto">
        <table className="data-table min-w-[760px]">
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Actor</th>
              <th>Entity</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {items.map((entry) => (
              <tr key={entry.id}>
                <td className="mono text-[10px] text-[#8a918b]" title={formatDateTime(entry.createdAt)}>
                  {formatRelative(entry.createdAt)}
                </td>
                <td className="mono text-[10.5px] text-[#0c1210]">{entry.action}</td>
                <td className="text-[11px] text-[#5d6660]">
                  {entry.actorType === "system" ? "OpsIntel" : entry.actorId ? `user ${entry.actorId.slice(0, 8)}` : EMPTY_VALUE}
                  {entry.ip && <span className="mono block text-[9px] text-[#a8ada7]">{entry.ip}</span>}
                </td>
                <td className="mono text-[10px] text-[#5d6660]">
                  {entry.entityType} {entry.entityId ? entry.entityId.slice(0, 8) : ""}
                </td>
                <td className="max-w-[340px] text-[10.5px] leading-[1.45] text-[#4c544f]">
                  {describeChange(entry.before) !== EMPTY_VALUE && <span className="text-[#8a918b]">{describeChange(entry.before)} → </span>}
                  {describeChange(entry.after)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {audit.data?.total > items.length && (
        <p className="mono border-t border-[var(--line)] px-4 py-2 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
          showing {items.length} of {audit.data.total}
        </p>
      )}
    </Panel>
  );
}

/**
 * Project switch for fix pull requests. The toggle is shown to admins only.
 * The server does not check the role on this request, so the UI check is the
 * only one. Non-admins see the current state.
 */
function FixPrSettingsPanel({ project }) {
  const me = useMe();
  const canEdit = isAdminRole(me.data?.role);
  const update = useUpdateProjectMutation();
  const stateKnown = typeof project.fixPrEnabled === "boolean";
  const enabled = project.fixPrEnabled === true;

  return (
    <Panel label="fix pull requests">
      <div className="space-y-3 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-[60ch]">
            <p id="fix-pr-switch-label" className="text-[12.5px] font-medium text-[#0c1210]">
              Allow fix pull requests for this repository
            </p>
            <p className="mt-1 text-[11.5px] leading-[1.55] text-[#5d6660]">
              When on, an approved request runs this repository&apos;s own tests in an isolated sandbox with no
              network access. Installing dependencies is the only step that uses the network. If the tests pass,
              a pull request is opened on a new branch. Nothing is merged automatically.
            </p>
            <p className="mt-1.5 text-[11.5px] leading-[1.55] text-[#5d6660]">
              The AI model receives redacted evidence: the incident and its error and stack trace, the earlier
              explanation, the suspect commit&apos;s diff, and the current source of the files the fix may change.
            </p>
            <p className="mt-1.5 text-[11px] leading-[1.5] text-[#8a918b]">
              The server also needs FIXPR_ENABLED turned on. The console cannot read that flag, so this switch
              does not show whether the server allows fix pull requests.
            </p>
          </div>
          {stateKnown ? (
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-labelledby="fix-pr-switch-label"
              disabled={!canEdit || update.isPending}
              onClick={() => update.mutate({ id: project.id, fixPrEnabled: !enabled })}
              className={"relative inline-flex h-6 w-11 flex-none cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 " + (enabled ? "bg-[#0f5f4f]" : "bg-[#c4c8c2]")}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : "translate-x-0.5"}`}
              />
            </button>
          ) : (
            <p className="text-[11.5px] text-[#8a918b]">The server did not return this setting.</p>
          )}
        </div>
        <p className="text-[11px] text-[#5d6660]">
          {!stateKnown
            ? "Reload the page to try again."
            : enabled
              ? "Fix pull requests are on for this project."
              : "Fix pull requests are off for this project. Requests for a fix PR are refused until this is on."}
          {stateKnown && !canEdit && " Only admins can change this setting."}
        </p>
      </div>
    </Panel>
  );
}

function RepositorySettingsTab({ project }) {
  const router = useRouter();
  const updateProject = useUpdateProjectMutation();
  const deleteProject = useDeleteProjectMutation();

  const [name, setName] = useState(project.name || "");
  const [stack, setStack] = useState(project.stack || "UNKNOWN");
  const [deployTargetType, setDeployTargetType] = useState(project.deployTargetType || "");
  const [rollbackWorkflowFile, setRollbackWorkflowFile] = useState(project.rollbackWorkflowFile || "");
  const [healthUrl, setHealthUrl] = useState(project.healthUrl || "");
  const [prometheusJob, setPrometheusJob] = useState(project.prometheusJob || "");
  const [lokiLabelsText, setLokiLabelsText] = useState(
    project.lokiLabels ? JSON.stringify(project.lokiLabels) : ""
  );
  const [lokiError, setLokiError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = (event) => {
    event.preventDefault();
    setLokiError("");

    let parsedLokiLabels = null;
    const trimmedLoki = lokiLabelsText.trim();
    if (trimmedLoki) {
      try {
        const parsed = JSON.parse(trimmedLoki);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setLokiError('Loki labels must be a JSON object, e.g. {"app":"orders-api"}.');
          return;
        }
        parsedLokiLabels = parsed;
      } catch {
        setLokiError('Invalid JSON for Loki labels, e.g. {"app":"orders-api"}.');
        return;
      }
    }

    updateProject.mutate({
      id: project.id,
      name: name.trim() || project.name,
      stack,
      deployTargetType: deployTargetType || null,
      rollbackWorkflowFile: rollbackWorkflowFile.trim() || null,
      healthUrl: healthUrl.trim() || null,
      prometheusJob: prometheusJob.trim() || null,
      lokiLabels: parsedLokiLabels,
    });
  };

  const handleDelete = () => {
    deleteProject.mutate(project.id, {
      onSuccess: () => {
        router.push("/repositories");
      },
    });
  };

  return (
    <div className="space-y-5">
      <Panel label="repository configuration">
        <form onSubmit={handleSave} className="space-y-4 p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Display name
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              />
            </label>
            <label className="block">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Stack
              </span>
              <select
                value={stack}
                onChange={(e) => setStack(e.target.value)}
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              >
                <option value="NESTJS">NestJS</option>
                <option value="FASTAPI">FastAPI</option>
                <option value="UNKNOWN">Unknown</option>
              </select>
            </label>
            <label className="block">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Deploy target (for rollback)
              </span>
              <select
                value={deployTargetType}
                onChange={(e) => setDeployTargetType(e.target.value)}
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              >
                <option value="">Not configured</option>
                <option value="GITHUB_WORKFLOW">GitHub Workflow (workflow_dispatch)</option>
                <option value="LOCAL_COMPOSE">Local Compose (demo/bench)</option>
              </select>
            </label>
            <label className="block">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Rollback workflow file
              </span>
              <input
                type="text"
                placeholder="rollback.yml"
                value={rollbackWorkflowFile}
                onChange={(e) => setRollbackWorkflowFile(e.target.value)}
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Health check URL
              </span>
              <input
                type="url"
                placeholder="https://service.example.com/health"
                value={healthUrl}
                onChange={(e) => setHealthUrl(e.target.value)}
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              />
            </label>
            <label className="block">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Prometheus job
              </span>
              <input
                type="text"
                placeholder="orders-api"
                value={prometheusJob}
                onChange={(e) => setPrometheusJob(e.target.value)}
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              />
            </label>
            <label className="block">
              <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">
                Loki labels (JSON)
              </span>
              <input
                type="text"
                placeholder='{"app":"orders-api"}'
                value={lokiLabelsText}
                onChange={(e) => setLokiLabelsText(e.target.value)}
                className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
              />
              {lokiError && <span className="mt-1 block text-[11px] text-[#c1441d]">{lokiError}</span>}
            </label>
          </div>
          <div className="flex items-center justify-end border-t border-[var(--line)] pt-3">
            <button
              type="submit"
              disabled={updateProject.isPending}
              className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3.5 py-1.5 text-[12px] text-white transition-colors hover:bg-[#1c2622] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updateProject.isPending ? "Saving…" : "Save settings"}
            </button>
          </div>
        </form>
      </Panel>

      <OwnerAccountPanel project={project} />

      <FixPrSettingsPanel project={project} />

      <Panel label="danger zone">
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[12.5px] font-medium text-[#0c1210]">Disconnect repository</p>
            <p className="mt-0.5 text-[11.5px] text-[#5d6660]">
              Removes this project and its stored releases, incidents, and audit history from OpsIntel.
            </p>
          </div>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="cursor-pointer whitespace-nowrap rounded-[4px] border border-[#e4b5a5] px-3 py-1.5 text-[12px] text-[#c1441d] transition-colors hover:bg-[#f7e7e1]"
            >
              Disconnect
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#5d6660] hover:bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteProject.isPending}
                onClick={handleDelete}
                className="cursor-pointer rounded-[4px] bg-[#c1441d] px-3 py-1.5 text-[12px] text-white hover:bg-[#a63714] disabled:opacity-50"
              >
                {deleteProject.isPending ? "Disconnecting…" : "Confirm disconnect"}
              </button>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

export default function RepositoryDetailView({ projectId }) {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState(() => tabFromQuery(searchParams.get("tab")));

  // Polls every 10 seconds while onboarding waits for checks, then stops.
  const project = useProject(projectId, {
    refetchInterval: (query) => onboardingPollInterval(query.state.data),
  });
  const commits = useProjectCommits(
    projectId,
    { page: 1, perPage: PAGE_SIZE },
    { enabled: Boolean(projectId) && tab === "Commits" }
  );
  const releases = useProjectReleases(
    projectId,
    { page: 1, perPage: PAGE_SIZE },
    { enabled: Boolean(projectId) && tab === "Deployments" }
  );
  const incidents = useProjectIncidents(
    projectId,
    { page: 1, perPage: PAGE_SIZE },
    { enabled: Boolean(projectId) && tab === "Incidents" }
  );

  if (project.isPending) {
    return <LoadingState label="Loading repository…" />;
  }
  if (project.isError) {
    return (
      <ErrorState
        error={project.error}
        onRetry={() => project.refetch()}
        title="Could not load this repository."
      />
    );
  }

  const repo = project.data;
  const [owner, repoName] = (repo.githubRepoFullName || "").split("/");
  const stackLabel = repo.stack && repo.stack !== "UNKNOWN" ? repo.stack : "Not detected";
  const telemetry = repo.lokiLabels || repo.prometheusJob ? "Configured" : "Not configured";

  const facts = [
    ["Repository", repo.githubRepoFullName],
    ["Default branch", repo.defaultBranch || EMPTY_VALUE],
    ["Visibility", repo.isPrivate ? "private" : "public"],
    ["Detected stack", stackLabel],
    ["Onboarding", ONBOARDING_STATE_LABELS[repo.onboardingState] ?? humanize(repo.onboardingState)],
    ["Telemetry", telemetry],
    ["Connected", formatDateTime(repo.createdAt)],
  ];

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">
                {owner} / {repoName}
              </span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">branch {repo.defaultBranch}</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              {repo.name || repoName}
            </h1>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <Link
              href="/deployments"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-rocket-2-line text-[13px]" />
              All deployments
            </Link>
          </div>
        </div>
      </div>
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="flex gap-5 overflow-x-auto border-b border-[var(--line)]" role="tablist">
          {TABS.map((t) => {
            const on = t === tab;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls="repository-tab-panel"
                id={`repository-tab-${t.toLowerCase()}`}
                onClick={() => setTab(t)}
                className={`mono cursor-pointer whitespace-nowrap border-b-2 pb-2 text-[10px] uppercase tracking-[0.13em] transition-colors ${on ? "border-[#0f5f4f] text-[#0c1210]" : "border-transparent text-[#8a918b] hover:text-[#0c1210]"
                  }`}
              >
                {t}
              </button>
            );
          })}
        </div>
        <div
          key={tab}
          id="repository-tab-panel"
          role="tabpanel"
          aria-labelledby={`repository-tab-${tab.toLowerCase()}`}
          className="console-in pt-5"
        >
          {tab === "Overview" && (
            <Panel label="repository facts">
              <dl>
                {facts.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5 last:border-0"
                  >
                    <dt className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#a8ada7]">{label}</dt>
                    <dd className="mono truncate text-[11.5px] text-[#0c1210]">{value}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          )}
          {tab === "Overview" && <DetectionPanel detection={repo.stackDetection} />}
          {tab === "Onboarding" && <RepositoryOnboarding project={repo} />}
          {tab === "Commits" && <CommitsTab query={commits} />}
          {tab === "Deployments" && <DeploymentsTab query={releases} />}
          {tab === "Detection checks" && <DetectionChecksTab projectId={projectId} />}
          {tab === "Incidents" && <IncidentsTab query={incidents} />}
          {tab === "Audit log" && <AuditLogTab projectId={projectId} />}
          {tab === "Notifications" && <NotificationPreferencesView projectId={projectId} />}
          {tab === "Settings" && <RepositorySettingsTab project={repo} />}
        </div>
      </div>
    </>
  );
}
