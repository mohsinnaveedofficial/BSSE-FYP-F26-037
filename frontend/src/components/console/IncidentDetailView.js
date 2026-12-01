"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  useIncident,
  useUpdateIncidentStateMutation,
} from "@/lib/api/hooks";
import { useRealtimeEvents } from "@/lib/socket/realtime";
import {
  updateIncidentStateSchema,
  validateWithSchema,
} from "@/lib/validation/schemas";

function mapBackendIncidentToDetail(apiIncident) {
  if (!apiIncident) return null;
  const suspects = apiIncident.suspects ?? [];
  const topSuspect = suspects[0];
  const errorGroup = apiIncident.errorGroups?.[0];
  const timeline = apiIncident.timeline ?? [];

  return {
    id: apiIncident.id,
    title: apiIncident.title,
    service: apiIncident.project?.name || apiIncident.project?.githubRepoFullName || "service",
    environment: apiIncident.release?.environment || "production",
    status: apiIncident.state,
    severity: apiIncident.severity,
    detected: apiIncident.detectedAt
      ? new Date(apiIncident.detectedAt).toLocaleString()
      : "recently",
    summary:
      apiIncident.evidence?.reason ||
      errorGroup?.message ||
      "Statistical anomaly detected after deployment.",
    pullRequest: "—",
    rollbackVersion: apiIncident.release?.previousReleaseId
      ? `release ${apiIncident.release.previousReleaseId.slice(0, 8)}`
      : "previous digest",
    deployment: apiIncident.release?.sha?.slice(0, 7) || "—",
    metrics: [
      {
        label: "Error logs ratio",
        value: `${apiIncident.evidence?.signals?.errorLogs?.ratio ?? 0}x`,
        note: `baseline ${apiIncident.evidence?.signals?.errorLogs?.baselineCount ?? 0} → post ${apiIncident.evidence?.signals?.errorLogs?.postDeployCount ?? 0}`,
      },
      {
        label: "5xx rate",
        value: `${((apiIncident.evidence?.signals?.metrics5xx?.postDeployRate ?? 0) * 100).toFixed(2)}%`,
        note: `total traffic ${apiIncident.evidence?.signals?.metrics5xx?.totalTraffic ?? 0}`,
      },
      {
        label: "Confidence",
        value: apiIncident.evidence?.confidence != null
          ? `${Math.round(apiIncident.evidence.confidence * 100)}%`
          : "—",
        note: topSuspect ? `top suspect ${topSuspect.sha.slice(0, 7)}` : "no suspect yet",
      },
    ],
    chart: {
      title: "Error signal",
      unit: "count",
      domain: [0, Math.max(10, apiIncident.evidence?.signals?.errorLogs?.postDeployCount ?? 10)],
      ticks: [0, 5, 10],
      values: [
        apiIncident.evidence?.signals?.errorLogs?.baselineCount ?? 0,
        apiIncident.evidence?.signals?.errorLogs?.baselineCount ?? 0,
        apiIncident.evidence?.signals?.errorLogs?.postDeployCount ?? 0,
        apiIncident.evidence?.signals?.errorLogs?.postDeployCount ?? 0,
      ],
      labels: ["baseline", "deploy", "post", "now"],
    },
    candidates: suspects.map((s) => ({
      commit: s.sha.slice(0, 7),
      author: s.author || "unknown",
      score: Math.round(s.score * 100),
      message: s.message,
      reason: s.reason,
      files: s.matchedFiles ?? [],
      diff: [],
    })),
    timeline: timeline.map((ev) => ({
      time: new Date(ev.createdAt).toLocaleTimeString(),
      actor: ev.actor,
      event: `${ev.fromState ? `${ev.fromState} → ` : ""}${ev.toState}${ev.reason ? `: ${ev.reason}` : ""}`,
    })),
    checks: [],
    stackTrace: errorGroup?.sampleStackTrace || "",
  };
}

const responseOptions = [
  {
    id: "pr",
    icon: "ri-git-pull-request-line",
    title: "Propose a pull request",
    description: "Stages a sandbox-validated fix for human review. Reviewers stay in control; it cannot merge.",
    label: "recommended",
  },
  {
    id: "rollback",
    icon: "ri-arrow-go-back-line",
    title: "Rollback",
    description: "Queues a rollback request for human approval. It is not executed instantly.",
    label: "reversible",
  },
  {
    id: "notify",
    icon: "ri-notification-3-line",
    title: "Notify the developer",
    description: "Prepares an investigation summary without changing production.",
    label: "no change",
  },
];

function IncidentChart({ chart, incidentId }) {
  const width = 560;
  const height = 150;
  const left = 44;
  const right = 12;
  const top = 8;
  const bottom = 25;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const [min, max] = chart.domain;
  const points = chart.values.map((value, index) => ({
    x: left + (index * plotWidth) / (chart.values.length - 1),
    y: top + ((max - value) / (max - min)) * plotHeight,
  }));
  const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");

  return (
    <div className="px-2 py-2">
      <svg
        role="img"
        aria-label={`${chart.title} chart for ${incidentId}`}
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
      >
        {chart.ticks.map((tick) => {
          const y = top + ((max - tick) / (max - min)) * plotHeight;
          return (
            <g key={tick}>
              <line x1={left} x2={width - right} y1={y} y2={y} stroke="#e6e2d8" strokeDasharray="2 4" />
              <text x={left - 7} y={y + 3} textAnchor="end" fontSize="9" fill="#a0a6a0">
                {tick}
              </text>
            </g>
          );
        })}
        <path d={`${path} L${points[points.length - 1].x},${height - bottom} L${points[0].x},${height - bottom} Z`} fill="#0f5f4f" fillOpacity="0.08" />
        <path d={path} fill="none" stroke="#0f5f4f" strokeWidth="1.5" />
        {["onset", "−30m", "−15m", "now"].map((label, index) => (
          <text key={label} x={left + (index * plotWidth) / 3} y={height - 5} textAnchor="middle" fontSize="9" fill="#a0a6a0">
            {label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function DecisionDialog({ kind, incident, response, onClose, onApprove, onReject }) {
  const [reviewed, setReviewed] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {kind === "approve" ? (
        <div role="dialog" aria-modal="true" aria-labelledby="approval-title" className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]">
          <div className="border-b border-[var(--line)] px-5 py-4">
            <p className="mono-label text-[#8a918b]">approval · demo action</p>
            <h2 id="approval-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">
              {response.title === "Rollback" ? `Roll back to ${incident.rollbackVersion}` : response.title}
            </h2>
          </div>
          <div className="space-y-3 px-5 py-4">
            <ul className="space-y-2 text-[11px] leading-[1.55] text-[#5d6660]">
              <li className="flex gap-2"><i className="ri-check-line text-[#0f5f4f]" />The selected response is queued, not executed instantly.</li>
              <li className="flex gap-2"><i className="ri-check-line text-[#0f5f4f]" />A human still merges any pull request that is created.</li>
              <li className="flex gap-2"><i className="ri-check-line text-[#0f5f4f]" />No production changes or external messages are sent from this preview.</li>
            </ul>
            <label className="flex cursor-pointer items-start gap-2 border-t border-[var(--line)] pt-3 text-[11px] leading-[1.5] text-[#4c544f]">
              <input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} className="mt-0.5 accent-[#0f5f4f]" />
              I reviewed the proposed response and evidence for {incident.id}.
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
            <button type="button" onClick={onClose} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">Cancel</button>
            <button type="button" disabled={!reviewed} onClick={onApprove} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40">Confirm approval</button>
          </div>
        </div>
      ) : (
        <form
          role="dialog"
          aria-modal="true"
          aria-labelledby="rejection-title"
          onSubmit={(event) => {
            event.preventDefault();
            onReject(reason.trim());
          }}
          className="w-full max-w-[500px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
        >
          <div className="border-b border-[var(--line)] px-5 py-4">
            <p className="mono-label text-[#8a918b]">rejection · demo action</p>
            <h2 id="rejection-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">Reject remediation for {incident.id}</h2>
          </div>
          <div className="px-5 py-4">
            <label htmlFor="rejection-reason" className="mb-1.5 block text-[11px] text-[#4c544f]">Reason (shown to the team)</label>
            <textarea
              id="rejection-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              placeholder="e.g. holding until the maintenance window closes"
              className="field-input min-h-[96px] w-full resize-y rounded-[4px] px-2.5 py-2 text-[12px]"
            />
            <div className="mt-1 flex justify-between text-[9px] text-[#8a918b]">
              <span>Incident stays open</span>
              <span>{reason.length}/500</span>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--line)] px-5 py-3">
            <button type="button" onClick={onClose} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">Cancel</button>
            <button type="submit" disabled={!reason.trim()} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40">Confirm rejection</button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function IncidentDetailView({ incidentId, fallbackIncident, incident: propIncident }) {
  const { data: liveIncident, isLoading } = useIncident(incidentId, {
    enabled: Boolean(incidentId) && !fallbackIncident,
  });
  useRealtimeEvents({
    enabled: Boolean(incidentId) && !fallbackIncident,
    incidentId: incidentId || null,
  });
  const updateStateMutation = useUpdateIncidentStateMutation();

  const incident = useMemo(() => {
    if (liveIncident) return mapBackendIncidentToDetail(liveIncident);
    return propIncident || fallbackIncident;
  }, [liveIncident, propIncident, fallbackIncident]);

  const [acknowledged, setAcknowledged] = useState(false);
  const [notice, setNotice] = useState("");
  const [selectedResponse, setSelectedResponse] = useState("pr");
  const [dialog, setDialog] = useState(null);
  const [decision, setDecision] = useState(null);
  const [expandedCandidate, setExpandedCandidate] = useState(
    incident?.candidates?.[0]?.commit || null
  );

  if (!incident) {
    return (
      <div className="px-4 py-10 text-center text-[13px] text-[#5d6660]">
        {isLoading ? "Loading incident details…" : "Incident not found."}
      </div>
    );
  }

  const selected = responseOptions.find((option) => option.id === selectedResponse) || responseOptions[0];
  const actionLabel = {
    pr: "Approve & open PR",
    rollback: "Approve rollback",
    notify: "Approve & notify",
  }[selected.id];

  const responseCopy = useMemo(() => {
    if (!decision) return null;
    if (decision.kind === "rejected") {
      return {
        heading: `rejected · ${decision.time} · you`,
        detail: decision.reason,
      };
    }
    if (decision.response === "pr") {
      return {
        heading: `approved · ${decision.time} · you`,
        detail: `PR #${incident.pullRequest} request staged · awaiting human review`,
      };
    }
    if (decision.response === "rollback") {
      return {
        heading: `approved · ${decision.time} · you`,
        detail: `Rollback to ${incident.rollbackVersion} queued for human review`,
      };
    }
    return {
      heading: `approved · ${decision.time} · you`,
      detail: "Developer notification prepared · not sent from this preview",
    };
  }, [decision, incident.pullRequest, incident.rollbackVersion]);

  async function approveResponse() {
    if (liveIncident?.id) {
      const parsed = validateWithSchema(updateIncidentStateSchema, {
        state: "RESOLVED",
        reason: `Approved ${selected.title} in console`,
      });
      if (parsed.success) {
        await updateStateMutation.mutateAsync({ id: liveIncident.id, ...parsed.data });
      }
    }
    setDecision({ kind: "approved", response: selected.id, time: "just now" });
    setDialog(null);
  }

  async function rejectResponse(reason) {
    if (liveIncident?.id) {
      const parsed = validateWithSchema(updateIncidentStateSchema, {
        state: "DISMISSED",
        reason: reason || "Rejected in console",
      });
      if (parsed.success) {
        await updateStateMutation.mutateAsync({ id: liveIncident.id, ...parsed.data });
      }
    }
    setDecision({ kind: "rejected", reason, time: "just now" });
    setDialog(null);
  }

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/incidents" className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">incidents</Link>
            <span className="text-[#c4c8c2]">/</span>
            <span className="mono text-[9.5px] text-[#5d6660]">{incident.id}</span>
            <span className="text-[#c4c8c2]">/</span>
            <span className="mono text-[9.5px] uppercase text-[#8a918b]">{incident.environment}</span>
          </div>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`sev sev--${incident.severity}`}>SEV-{incident.severity}</span>
                <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#5d6660]">{incident.status}</span>
                <span className="mono text-[9.5px] text-[#8a918b]">open {incident.age} · owner {incident.owner}</span>
              </div>
              <h1 className="display mt-2.5 text-[25px] leading-[1.12] tracking-[-0.02em] text-[#0c1210] lg:text-[29px]">{incident.title}</h1>
              <p className="mt-2 max-w-[75ch] text-[12px] leading-[1.6] text-[#5d6660]"><span className="mono mr-1 text-[9px] uppercase text-[#a8ada7]">impact</span>{incident.impact}</p>
            </div>
            <div className="flex flex-none flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={acknowledged}
                onClick={() => {
                  setAcknowledged(true);
                  setNotice("Incident acknowledged in this preview. On-call notification isn't connected.");
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <i className={`${acknowledged ? "ri-check-line" : "ri-checkbox-circle-line"} text-[13px]`} />
                {acknowledged ? "Acknowledged" : "Acknowledge"}
              </button>
              <Link href="/monitoring" className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white">
                <i className="ri-pulse-line text-[13px]" />Telemetry
              </Link>
              <Link href="/rollbacks" className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]">
                <i className="ri-arrow-go-back-line text-[13px]" />Rollback
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {notice && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c]">
            <i className="ri-information-line mt-0.5 text-[14px]" />
            <p className="min-w-0 flex-1">{notice}</p>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="cursor-pointer text-[#52776a] hover:text-[#0c1210]"><i className="ri-close-line text-[15px]" /></button>
          </div>
        )}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)]">
          <div className="min-w-0 space-y-4">
            <section className={`stat-strip grid grid-cols-2 ${incident.metrics.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-2"}`}>
              {incident.metrics.map((metric) => (
                <div key={metric.label} className="stat-cell">
                  <p className="mono text-[9px] uppercase tracking-[0.12em] text-[#8a918b]">{metric.label}</p>
                  <p className="mt-1.5 text-[18px] font-medium leading-none text-[#0c1210]">{metric.value}</p>
                  <p
                    className="mono mt-2 text-[9px]"
                    style={{ color: metric.tone === "good" ? "#0f5f4f" : metric.tone === "neutral" ? "#8a918b" : "#c1441d" }}
                  >
                    {metric.trend}
                  </p>
                </div>
              ))}
            </section>

            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <h2 className="mono-label text-[#8a918b]">what happened</h2>
                <span className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">assembled by opsintel</span>
              </div>
              <p className="px-4 py-3.5 text-[12px] leading-[1.7] text-[#4c544f]">{incident.narrative}</p>
            </section>

            <section className="console-panel">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <h2 className="mono-label text-[#8a918b]">ai investigation · hypothesis log</h2>
                <span className="mono text-[9px] text-[#a8ada7]">{incident.hypotheses.length} {incident.hypotheses.length === 1 ? "hypothesis" : "hypotheses"} · {incident.hypotheses[0]?.confidence} leading</span>
              </div>
              <ol className="divide-y divide-[var(--line)]">
                {incident.hypotheses.map((hypothesis, index) => (
                  <li key={hypothesis.description} className="flex gap-3 px-4 py-3">
                    <span className="mono pt-0.5 text-[10px] text-[#a8ada7]">{String(index + 1).padStart(2, "0")}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11.5px] leading-[1.55] text-[#28312b]">{hypothesis.description}</p>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <span className="mono text-[8.5px] text-[#0f5f4f]">{hypothesis.confidence} confidence</span>
                        <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">{hypothesis.label}</span>
                      </div>
                      <ul className="mt-2 space-y-1">
                        {hypothesis.evidence.map((item) => (
                          <li key={item} className="flex gap-1.5 text-[10px] leading-[1.5] text-[#6d756f]">
                            <i className="ri-corner-down-right-line mt-px text-[11px] text-[#a8ada7]" />{item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="border-t border-[var(--line)] px-4 py-2 mono text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">
                findings cite their source · claims without evidence remain marked as hypotheses
              </p>
            </section>

            <section className="console-panel overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">{incident.chart.title}</span>
                <span className="mono text-[9px] text-[#8a918b]">{incident.chart.unit}</span>
              </div>
              <IncidentChart chart={incident.chart} incidentId={incident.id} />
              <div className="border-t border-[var(--line)]">
                {incident.logs.map((log, index) => (
                  <div key={`${log.time}-${index}`} className="log-row">
                    <span className="text-[#a8ada7]">{log.time}</span>
                    <span className={`lvl-${log.level} uppercase`}>{log.level}</span>
                    <span className="min-w-0 text-[#3c443f]">
                      <span className="mr-2 text-[#8a918b]">{incident.service}</span>{log.message}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="console-panel">
              <h2 className="mono-label border-b border-[var(--line)] px-4 py-2.5 text-[#8a918b]">timeline</h2>
              <ol className="divide-y divide-[var(--line)]">
                {incident.timeline.map((item) => (
                  <li key={`${item.time}-${item.title}`} className="grid grid-cols-[52px_minmax(0,1fr)] gap-3 px-4 py-2.5">
                    <span className="mono text-[9.5px] text-[#8a918b]">{item.time}</span>
                    <div>
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-[11px] font-medium text-[#28312b]">{item.title}</span>
                        <span className="mono text-[8px] uppercase tracking-[0.1em] text-[#a8ada7]">{item.actor}</span>
                      </div>
                      <p className="mt-0.5 text-[10.5px] leading-[1.5] text-[#6d756f]">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <aside className="min-w-0 space-y-4">
            <section className="console-panel overflow-hidden">
              <div className="border-b border-[var(--line)] px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="mono-label text-[#8a918b]">choose a response</h2>
                  <span className="mono text-[9px] text-[#a8ada7]">{incident.id}</span>
                </div>
              </div>
              <div className="space-y-1.5 p-3">
                {decision && responseCopy ? (
                  <div className="rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] p-3">
                    <p className="mono text-[9px] uppercase tracking-[0.08em] text-[#0f5f4f]">{responseCopy.heading}</p>
                    <p className="mt-1.5 text-[11px] leading-[1.5] text-[#4c544f]">{responseCopy.detail}</p>
                    {decision.kind === "approved" && <p className="mono mt-2 text-[8px] uppercase tracking-[0.08em] text-[#8a918b]">no production change was executed · demo action only</p>}
                    <button type="button" onClick={() => setDecision(null)} className="mono mt-3 cursor-pointer text-[8.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">revise decision</button>
                  </div>
                ) : (
                  <>
                    {responseOptions.map((option) => {
                      const on = option.id === selectedResponse;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setSelectedResponse(option.id)}
                          className={`w-full cursor-pointer rounded-[4px] border p-3 text-left transition-colors ${on ? "border-[#0f5f4f] bg-[#eef3ef]" : "border-[var(--line)] bg-[#fbf9f4] hover:bg-white"}`}
                        >
                          <span className="flex items-center gap-2">
                            <i className={`${option.icon} text-[13px] ${on ? "text-[#0f5f4f]" : "text-[#8a918b]"}`} />
                            <span className="text-[11px] font-medium text-[#0c1210]">{option.id === "rollback" ? `Roll back to ${incident.rollbackVersion}` : option.title}</span>
                            <span className="mono ml-auto text-[7.5px] uppercase tracking-[0.08em] text-[#8a918b]">{option.label}</span>
                          </span>
                          <span className="mt-1.5 block pl-5 text-[10px] leading-[1.5] text-[#6d756f]">{option.description}</span>
                        </button>
                      );
                    })}
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button type="button" onClick={() => setDialog("approve")} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f]">{actionLabel}</button>
                      <button type="button" onClick={() => setDialog("reject")} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white">Reject</button>
                      <Link href="/remediation" className="mono ml-auto cursor-pointer text-[8.5px] uppercase tracking-[0.08em] text-[#0f5f4f] hover:underline">Review diff</Link>
                    </div>
                  </>
                )}
              </div>
              <p className="border-t border-[var(--line)] px-4 py-2 mono text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">human approval required · never auto-merged</p>
            </section>

            <section className="console-panel overflow-hidden">
              <div className="border-b border-[var(--line)] px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="mono-label text-[#8a918b]">change attribution</h2>
                  <span className="mono text-[9px] text-[#a8ada7]">{incident.candidates.length} candidates</span>
                </div>
                <p className="mono mt-1.5 text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">ranked by deploy proximity · path overlap · telemetry correlation</p>
              </div>
              <ol className="divide-y divide-[var(--line)]">
                {incident.candidates.map((candidate, index) => {
                  const expanded = candidate.commit === expandedCandidate;
                  return (
                    <li key={candidate.commit}>
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpandedCandidate(expanded ? null : candidate.commit)}
                        className="w-full cursor-pointer px-4 py-3 text-left hover:bg-white"
                      >
                        <span className="flex items-center gap-2">
                          <span className="mono text-[8.5px] text-[#a8ada7]">{String(index + 1).padStart(2, "0")}</span>
                          <span className="mono text-[10px] text-[#0c1210]">{candidate.commit}</span>
                          <span className="mono ml-auto text-[9px] text-[#0f5f4f]">{candidate.confidence}</span>
                        </span>
                        <span className="mt-1 block text-[10.5px] leading-[1.45] text-[#28312b]">{candidate.title}</span>
                        <span className="mono mt-1 block text-[8px] text-[#a8ada7]">{candidate.meta}</span>
                      </button>
                      {expanded && (
                        <div className="border-t border-[var(--line)] bg-[#f4f2ec] px-4 py-3">
                          <p className="mono text-[8px] uppercase tracking-[0.1em] text-[#a8ada7]">why this commit</p>
                          <ul className="mt-2 space-y-1">
                            {candidate.reasons.map((reason) => (
                              <li key={reason} className="flex gap-1.5 text-[9.5px] leading-[1.45] text-[#5d6660]"><i className="ri-check-line text-[#0f5f4f]" />{reason}</li>
                            ))}
                          </ul>
                          <p className="mono mt-2 text-[8.5px] text-[#8a918b]">{candidate.file}</p>
                          <Link href="/remediation" className="mono mt-2 inline-block text-[8.5px] uppercase tracking-[0.08em] text-[#0f5f4f] hover:underline">inspect fix →</Link>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="console-panel">
              <h2 className="mono-label border-b border-[var(--line)] px-4 py-2.5 text-[#8a918b]">incident facts</h2>
              <dl className="divide-y divide-[var(--line)] px-4">
                {[
                  ["Incident", incident.id],
                  ["Started", incident.started],
                  ["Detected by", incident.detectedBy],
                  ["Service", incident.service],
                  ["Repository", incident.repository],
                  ["Environment", incident.environment],
                  ["Owner", incident.owner],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-4 py-2">
                    <dt className="mono text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">{label}</dt>
                    <dd className="max-w-[65%] text-right text-[10px] leading-[1.45] text-[#4c544f]">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
        </div>

        <p className="mono mt-5 border-t border-[var(--line)] pt-3 text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">
          demo incident data · approvals and notifications are not sent to external services
        </p>
      </div>

      {dialog && (
        <DecisionDialog
          kind={dialog}
          incident={incident}
          response={selected.id === "rollback" ? { ...selected, title: `Roll back to ${incident.rollbackVersion}` } : selected}
          onClose={() => setDialog(null)}
          onApprove={approveResponse}
          onReject={rejectResponse}
        />
      )}
    </>
  );
}
