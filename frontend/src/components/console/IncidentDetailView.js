"use client";

import Link from "next/link";
import { useState } from "react";
import { useIncident, useUpdateIncidentStateMutation } from "@/lib/api/hooks";
import { useRealtimeEvents } from "@/lib/socket/realtime";
import { updateIncidentStateSchema, validateWithSchema } from "@/lib/validation/schemas";
import {
  EMPTY_VALUE,
  formatDateTime,
  formatRelative,
  humanize,
  shortSha,
} from "@/lib/format";
import { EmptyState, ErrorState, LoadingState, NoDataYet } from "./QueryStates";
import { RecommendedActionPanel } from "./remediationUi";
import { ConsolePanel } from "./ConsolePanel";
import { FixAttemptPanel } from "./FixAttemptPanel";
import { ProbableCausePanel } from "./ProbableCausePanel";

// Mirrors VALID_INCIDENT_TRANSITIONS in backend/src/incidents/state-machine.
// The server rejects anything else, so the buttons only offer allowed moves.
const ACTIONS = [
  {
    state: "RESOLVED",
    label: "Mark resolved",
    icon: "ri-checkbox-circle-line",
    confirm: "Mark this incident resolved. You can reopen it later.",
    primary: true,
  },
  {
    state: "DISMISSED",
    label: "Dismiss",
    icon: "ri-close-circle-line",
    confirm: "Dismiss this incident as not actionable.",
    primary: false,
  },
];

const ALLOWED_FROM = {
  DETECTED: ["RESOLVED", "DISMISSED"],
  ANALYZING: ["RESOLVED", "DISMISSED"],
  SUSPECT_FOUND: ["RESOLVED", "DISMISSED"],
  NOTIFIED: ["RESOLVED", "DISMISSED"],
  RESOLVED: [],
  DISMISSED: [],
};

function formatRatio(value) {
  return typeof value === "number" ? `${value.toFixed(2)}x` : EMPTY_VALUE;
}

function formatPercent(value, digits = 1) {
  return typeof value === "number" ? `${(value * 100).toFixed(digits)}%` : EMPTY_VALUE;
}

function SignalCell({ label, value, note }) {
  return (
    <div className="stat-cell">
      <p className="mono text-[9px] uppercase tracking-[0.12em] text-[#8a918b]">{label}</p>
      <p className="mt-1.5 text-[18px] font-medium leading-none text-[#0c1210]">
        {value ?? <NoDataYet />}
      </p>
      {note && <p className="mono mt-2 text-[9px] text-[#a8ada7]">{note}</p>}
    </div>
  );
}

function ActionForm({ action, incidentId, onDone }) {
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState("");
  const update = useUpdateIncidentStateMutation();

  async function submit() {
    setFormError("");
    const parsed = validateWithSchema(updateIncidentStateSchema, {
      state: action.state,
      reason: reason || undefined,
    });
    if (!parsed.success) {
      setFormError(parsed.firstError);
      return;
    }
    try {
      await update.mutateAsync({ id: incidentId, ...parsed.data });
      onDone();
    } catch {
      // The mutation shows the API message as a toast.
    }
  }

  return (
    <div className="space-y-2 rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] p-3">
      <p className="text-[11.5px] leading-[1.5] text-[#4c544f]">{action.confirm}</p>
      <label className="block">
        <span className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">Reason (optional)</span>
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          className="field-input mt-1 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
        />
      </label>
      {formError && (
        <p role="alert" className="text-[11px] text-[#c1441d]">
          {formError}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={update.isPending}
          className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0f5f4f] disabled:opacity-50"
        >
          {update.isPending ? "Saving…" : `Confirm: ${action.label.toLowerCase()}`}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={update.isPending}
          className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11.5px] text-[#4c544f] hover:bg-white disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function IncidentDetailView({ incidentId }) {
  const incidentQuery = useIncident(incidentId);
  useRealtimeEvents({ enabled: Boolean(incidentId), incidentId: incidentId || null });
  const [pendingAction, setPendingAction] = useState(null);

  if (incidentQuery.isPending) {
    return <LoadingState label="Loading incident…" />;
  }
  if (incidentQuery.isError) {
    return (
      <ErrorState
        error={incidentQuery.error}
        onRetry={() => incidentQuery.refetch()}
        title="Could not load this incident."
      />
    );
  }

  const incident = incidentQuery.data;
  const suspects = incident.suspects ?? [];
  const errorGroups = incident.errorGroups ?? [];
  const timeline = incident.timeline ?? [];
  const signals = incident.evidence?.signals;
  const confidence = incident.evidence?.confidence;
  const pValue = incident.evidence?.pValue;
  const allowedActions = ACTIONS.filter((action) =>
    (ALLOWED_FROM[incident.state] ?? []).includes(action.state)
  );
  const environment = incident.release?.environment || EMPTY_VALUE;

  const summary =
    incident.evidence?.reason || errorGroups[0]?.message || null;

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/incidents" className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">
              incidents
            </Link>
            <span className="text-[#c4c8c2]">/</span>
            <span className="mono text-[9.5px] text-[#5d6660]">{shortSha(incident.id)}</span>
            <span className="text-[#c4c8c2]">/</span>
            <span className="mono text-[9.5px] uppercase text-[#8a918b]">{environment}</span>
          </div>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`sev sev--${incident.severity}`}>SEV-{incident.severity}</span>
                <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#5d6660]">
                  {humanize(incident.state)}
                </span>
                <span className="mono text-[9.5px] text-[#8a918b]">
                  detected {formatRelative(incident.detectedAt)}
                </span>
              </div>
              <h1 className="display mt-2.5 text-[25px] leading-[1.12] tracking-[-0.02em] text-[#0c1210] lg:text-[29px]">
                {incident.title}
              </h1>
              {summary && (
                <p className="mt-2 max-w-[75ch] text-[12px] leading-[1.6] text-[#5d6660]">{summary}</p>
              )}
            </div>
            {allowedActions.length > 0 && (
              <div className="flex flex-none flex-wrap items-center gap-2">
                {allowedActions.map((action) => (
                  <button
                    key={action.state}
                    type="button"
                    onClick={() => setPendingAction(action)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] px-3 py-1.5 text-[12px] transition-colors ${action.primary
                      ? "bg-[#0c1210] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f]"
                      : "border border-[var(--line-strong)] text-[#0c1210] hover:bg-white"
                      }`}
                  >
                    <i className={`${action.icon} text-[13px]`} />
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {pendingAction && (
            <ActionForm
              action={pendingAction}
              incidentId={incident.id}
              onDone={() => setPendingAction(null)}
            />
          )}
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)]">
          <div className="min-w-0 space-y-4">
            <section className="stat-strip grid grid-cols-2 xl:grid-cols-4">
              <SignalCell
                label="error logs ratio"
                value={signals?.errorLogs ? formatRatio(signals.errorLogs.ratio) : null}
                note={
                  signals?.errorLogs
                    ? `baseline ${signals.errorLogs.baselineCount} → post-deploy ${signals.errorLogs.postDeployCount}`
                    : null
                }
              />
              <SignalCell
                label="5xx rate"
                value={signals?.metrics5xx ? formatPercent(signals.metrics5xx.postDeployRate, 2) : null}
                note={signals?.metrics5xx ? `traffic ${signals.metrics5xx.totalTraffic}` : null}
              />
              <SignalCell
                label="confidence"
                value={typeof confidence === "number" ? formatPercent(confidence, 0) : null}
              />
              <SignalCell
                label="p-value"
                value={typeof pValue === "number" ? pValue.toFixed(4) : null}
              />
            </section>

            <ProbableCausePanel explanation={incident.explanation} />

            <ConsolePanel label="error groups">
              {errorGroups.length === 0 ? (
                <p className="px-4 py-6 text-[12px] text-[#5d6660]">No error groups recorded for this incident.</p>
              ) : (
                <ol className="divide-y divide-[var(--line)]">
                  {errorGroups.map((group) => (
                    <li key={group.fingerprint} className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mono text-[9.5px] text-[#0c1210]">{group.count}×</span>
                        {group.isNew && (
                          <span className="mono rounded-[2px] bg-[#f6e3da] px-1 text-[8.5px] uppercase tracking-[0.08em] text-[#b23d19]">
                            new
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[12px] leading-[1.5] text-[#28312b]">{group.message}</p>
                      {group.sampleStackTrace && (
                        <pre className="code-pane mt-2 overflow-x-auto text-[10px]">
                          <code>{group.sampleStackTrace}</code>
                        </pre>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </ConsolePanel>

            <ConsolePanel label="timeline">
              {timeline.length === 0 ? (
                <p className="px-4 py-6 text-[12px] text-[#5d6660]">No state changes recorded yet.</p>
              ) : (
                <ol className="divide-y divide-[var(--line)]">
                  {timeline.map((event) => (
                    <li key={event.id ?? `${event.createdAt}-${event.toState}`} className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 px-4 py-2.5">
                      <span className="mono text-[9.5px] text-[#8a918b]">{formatDateTime(event.createdAt)}</span>
                      <div>
                        <p className="text-[11.5px] font-medium text-[#28312b]">
                          {event.fromState ? `${humanize(event.fromState)} → ` : ""}
                          {humanize(event.toState)}
                        </p>
                        <p className="mono mt-0.5 text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
                          {event.actor || EMPTY_VALUE}
                        </p>
                        {event.reason && <p className="mt-0.5 text-[10.5px] text-[#6d756f]">{event.reason}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </ConsolePanel>
          </div>

          <aside className="min-w-0 space-y-4">
            <RecommendedActionPanel
              incidentId={incident.id}
              projectId={incident.projectId}
              projectName={incident.project?.githubRepoFullName || incident.project?.name || null}
              incidentState={incident.state}
              hasSuspect={suspects.length > 0}
              fixPrEnabled={incident.project?.fixPrEnabled ?? null}
            />
            <FixAttemptPanel
              incidentId={incident.id}
              projectId={incident.projectId}
              projectFixPrEnabled={incident.project?.fixPrEnabled ?? null}
              hasSuspect={suspects.length > 0}
            />
            <ConsolePanel label="suspect commits" aside={<span className="mono text-[9px] text-[#a8ada7]">{suspects.length} ranked</span>}>
              {suspects.length === 0 ? (
                <p className="px-4 py-6 text-[12px] text-[#5d6660]">No suspect commits ranked yet.</p>
              ) : (
                <ol className="divide-y divide-[var(--line)]">
                  {suspects.map((suspect, index) => (
                    <li key={suspect.sha} className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="mono text-[8.5px] text-[#a8ada7]">{String(index + 1).padStart(2, "0")}</span>
                        <span className="mono text-[10px] text-[#0c1210]">{shortSha(suspect.sha)}</span>
                        <span className="mono ml-auto text-[9px] text-[#0f5f4f]">
                          {formatPercent(suspect.score, 0)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-[1.45] text-[#28312b]">{suspect.message}</p>
                      <p className="mono mt-1 text-[8.5px] text-[#a8ada7]">
                        {suspect.author || "unknown author"}
                      </p>
                      {suspect.reason && <p className="mt-1.5 text-[10.5px] text-[#5d6660]">{suspect.reason}</p>}
                      {suspect.matchedFiles?.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5">
                          {suspect.matchedFiles.map((file) => (
                            <li key={file} className="mono truncate text-[9px] text-[#8a918b]">{file}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </ConsolePanel>

            <ConsolePanel label="incident facts">
              <dl className="divide-y divide-[var(--line)] px-4">
                {[
                  ["Incident", incident.id],
                  ["Project", incident.project?.githubRepoFullName || incident.project?.name || EMPTY_VALUE],
                  ["Environment", environment],
                  ["Release", incident.release?.sha ? shortSha(incident.release.sha) : EMPTY_VALUE],
                  ["Detected", formatDateTime(incident.detectedAt)],
                  ["Resolved", formatDateTime(incident.resolvedAt)],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-4 py-2">
                    <dt className="mono text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">{label}</dt>
                    <dd className="max-w-[65%] break-all text-right text-[10px] leading-[1.45] text-[#4c544f]">{value}</dd>
                  </div>
                ))}
              </dl>
            </ConsolePanel>

            {!incident.evidence && (
              <EmptyState
                title="No detection evidence stored."
                description="The detector did not record signals for this incident."
              />
            )}
          </aside>
        </div>
      </div>
    </>
  );
}
