"use client";

import Link from "next/link";
import { useState } from "react";
import { useProjectErrorLogs, useProjectMetrics, useProjects } from "@/lib/api/hooks";
import { formatRelative } from "@/lib/format";
import {
  DEFAULT_MONITORING_RANGE,
  MONITORING_RANGES,
  MONITORING_REFRESH_MS,
  formatCount,
  formatLatency,
  formatRequestRate,
  formatServerErrorShare,
  formatTimeOfDay,
  telemetryStatusLabel,
} from "@/lib/monitoring";
import { ConsolePanel } from "./ConsolePanel";
import { DeployTrack, TargetStatusStrip, TimeSeriesChart } from "./MonitoringCharts";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const ERROR_LINES_LIMIT = 50;

const TONE_TEXT = { good: "text-[#0f5f4f]", bad: "text-[#b23d19]", muted: "text-[#6d756f]" };
const TONE_DOT = { good: "bg-[#0f5f4f]", bad: "bg-[#c1441d]", muted: "bg-[#b8bdb6]" };

/** Chart definitions. Each value is an API field, so the chart shows exactly what the server computed. */
const CHARTS = [
  { key: "requestRate", title: "request rate", color: "#0f5f4f", format: formatRequestRate, source: "prometheus" },
  { key: "serverErrorShare", title: "5xx share", color: "#c1441d", format: formatServerErrorShare, source: "prometheus" },
  { key: "p95Ms", title: "p95 latency", color: "#2f5d8a", format: formatLatency, source: "prometheus" },
  { key: "errorLogs", title: "error log lines per step", color: "#8b5333", format: formatCount, source: "loki" },
];

function SourceStatus({ name, source }) {
  const state = telemetryStatusLabel(source);
  return (
    <div className="min-w-0 rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 flex-none rounded-full ${TONE_DOT[state.tone]}`} />
        <span className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#8a918b]">{name}</span>
        <span className={`mono ml-auto text-[10px] ${TONE_TEXT[state.tone]}`}>{state.label}</span>
      </div>
      {source?.message && <p className="mt-1.5 text-[11.5px] leading-[1.5] text-[#4c544f]">{source.message}</p>}
    </div>
  );
}

function ErrorLogPanel({ query }) {
  let body;
  if (query.isPending) {
    body = <LoadingState label="Loading error lines…" />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={() => query.refetch()} title="Could not load error logs." />;
  } else if (!query.data || query.data.status !== "ok") {
    body = (
      <p className="px-4 py-6 text-[12px] text-[#5d6660]">
        {query.data?.message ?? "No error lines in the last hour."}
      </p>
    );
  } else {
    body = (
      <>
        <p className="mono px-4 pt-3 text-[9.5px] text-[#8a918b]">
          {query.data.linesRead} lines in the last hour, grouped by fingerprint
        </p>
        <ol className="divide-y divide-[var(--line)]">
          {query.data.groups.map((group) => (
            <li key={group.fingerprint} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mono rounded-[2px] bg-[#f6e3da] px-1.5 text-[10px] text-[#b23d19]">{group.count}×</span>
                <span className="mono text-[9px] text-[#a8ada7]">{group.fingerprint.slice(0, 12)}</span>
                <span className="mono ml-auto text-[9px] text-[#8a918b]">last {formatRelative(group.lastSeen)}</span>
              </div>
              <p className="mt-1.5 break-words text-[12px] leading-[1.5] text-[#28312b]">{group.message}</p>
              <details className="mt-1.5">
                <summary className="cursor-pointer text-[10.5px] text-[#4c544f]">Sample line</summary>
                <pre className="mono mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] p-2 text-[10px] leading-[1.5] text-[#28312b]">
                  {group.sample}
                </pre>
              </details>
            </li>
          ))}
        </ol>
      </>
    );
  }

  return (
    <ConsolePanel label="error logs" aside={<span className="mono text-[9px] text-[#a8ada7]">Loki · last hour</span>}>
      {body}
    </ConsolePanel>
  );
}

function ProjectBody({ activeId, range, errorLogs }) {
  const metrics = useProjectMetrics(activeId, range);

  if (metrics.isPending) return <LoadingState label="Loading metrics…" />;
  if (metrics.isError) {
    return (
      <ErrorState error={metrics.error} onRetry={() => metrics.refetch()} title="Could not load metrics for this repository." />
    );
  }

  const data = metrics.data;
  const points = data?.points ?? [];
  if (points.length < 2) {
    return <EmptyState title="No time grid returned." description="The server did not return points for this range." />;
  }

  const times = points.map((p) => Date.parse(p.t));
  const markers = (data.deployMarkers ?? [])
    .map((marker) => ({ key: marker.id, t: Date.parse(marker.at) }))
    .filter((marker) => Number.isFinite(marker.t));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <SourceStatus name="prometheus" source={data.prometheus} />
        <SourceStatus name="loki" source={data.loki} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {CHARTS.map((chart) => {
          const source = data[chart.source];
          return (
            <TimeSeriesChart
              key={chart.key}
              title={chart.title}
              values={points.map((p) => p[chart.key])}
              times={times}
              format={chart.format}
              color={chart.color}
              markers={markers}
              emptyMessage={source?.message ?? "No data in this range."}
            />
          );
        })}
      </div>

      <TargetStatusStrip times={times} values={points.map((p) => p.targetUp)} />
      <DeployTrack projectId={activeId} markers={data.deployMarkers ?? []} times={times} />
      <ErrorLogPanel query={errorLogs} />
    </div>
  );
}

export default function MonitoringView() {
  const projectsQuery = useProjects({ page: 1, perPage: 100 });
  const projects = projectsQuery.data?.items ?? [];
  const [selectedId, setSelectedId] = useState("");
  // Falls back to the first repository when the chosen one is no longer listed.
  const activeId = projects.some((p) => p.id === selectedId) ? selectedId : projects[0]?.id || "";
  const [range, setRange] = useState(DEFAULT_MONITORING_RANGE);
  const errorLogs = useProjectErrorLogs(activeId, ERROR_LINES_LIMIT);
  const metrics = useProjectMetrics(activeId, range);

  const updatedAt = metrics.dataUpdatedAt ? formatTimeOfDay(metrics.dataUpdatedAt) : null;

  let body;
  if (projectsQuery.isPending) {
    body = <LoadingState label="Loading repositories…" />;
  } else if (projectsQuery.isError) {
    body = (
      <ErrorState error={projectsQuery.error} onRetry={() => projectsQuery.refetch()} title="Could not load repositories." />
    );
  } else if (projects.length === 0) {
    body = (
      <EmptyState
        title="No repositories connected."
        description="Monitoring is shown per repository. Connect one to see its requests, errors and deploys."
        action={
          <Link href="/repositories" className="mono cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#f4f2ec] hover:bg-[#0f5f4f]">
            Connect a repository
          </Link>
        }
      />
    );
  } else {
    body = <ProjectBody activeId={activeId} range={range} errorLogs={errorLogs} />;
  }

  return (
    <>
      <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">monitoring</span>
              {updatedAt && <span className="mono text-[9px] text-[#a8ada7]">updated {updatedAt}</span>}
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Traffic, errors and latency for each repository.
            </h1>
            <p className="mt-2 max-w-[66ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Request rate, server errors and latency come from Prometheus. Error lines come from Loki. Deploys are
              marked on each chart. The page refreshes every {MONITORING_REFRESH_MS / 1000} seconds.
            </p>
          </div>
          {projects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select repository"
                value={activeId}
                onChange={(event) => setSelectedId(event.target.value)}
                className="field-input h-8 rounded-[4px] px-2.5 text-[12px]"
              >
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.githubRepoFullName}
                  </option>
                ))}
              </select>
              <div className="tb-seg w-fit" role="group" aria-label="Time range">
                {MONITORING_RANGES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={range === option.value}
                    data-on={range === option.value}
                    onClick={() => setRange(option.value)}
                    className="cursor-pointer whitespace-nowrap"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="px-4 py-5 lg:px-8 lg:py-6">{body}</div>
    </>
  );
}
