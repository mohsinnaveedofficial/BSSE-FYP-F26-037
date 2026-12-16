"use client";

import { useMe, useSystemStatus } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatRelative } from "@/lib/format";
import { formatTimeOfDay, systemCheckLabel, systemCheckStateLabel } from "@/lib/monitoring";
import { ConsolePanel } from "@/components/console/ConsolePanel";
import { EmptyState, ErrorState, LoadingState } from "@/components/console/QueryStates";

const STATE_TEXT = {
  ok: "text-[#0f5f4f]",
  down: "text-[#b23d19]",
};

const STATE_DOT = {
  ok: "bg-[#0f5f4f]",
  down: "bg-[#c1441d]",
};

function queueDetail(counts) {
  if (!counts) return EMPTY_VALUE;
  return `waiting ${counts.waiting} · active ${counts.active} · failed ${counts.failed}`;
}

/** Super-admin view of OpsIntel's own dependencies. The role is checked before the status query runs. */
export default function SystemStatusView() {
  const me = useMe();

  if (me.isPending) return <LoadingState label="Checking access…" />;
  if (me.isError) {
    return <ErrorState error={me.error} onRetry={() => me.refetch()} title="Could not check your access." />;
  }
  if (me.data?.role !== "super_admin") {
    return (
      <EmptyState
        title="Super admins only."
        description="System status shows the health of OpsIntel's own dependencies. A super admin can open this page."
      />
    );
  }
  return <StatusContent />;
}

function StatusContent() {
  const query = useSystemStatus();

  let body;
  if (query.isPending) {
    body = <LoadingState label="Checking dependencies…" />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={() => query.refetch()} title="Could not load system status." />;
  } else {
    const { overall, checks = [], checkedAt } = query.data;
    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`inline-flex items-center gap-2 text-[12px] font-medium ${STATE_TEXT[overall === "ok" ? "ok" : "down"]}`}>
            <span className={`h-2 w-2 rounded-full ${STATE_DOT[overall === "ok" ? "ok" : "down"]}`} />
            {overall === "ok" ? "All dependencies reachable" : "One or more dependencies are down"}
          </span>
          <span className="mono text-[9.5px] text-[#8a918b]">
            checked {formatTimeOfDay(checkedAt)} ({formatRelative(checkedAt)})
          </span>
        </div>

        <ConsolePanel label="dependencies">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[12px]">
              <thead>
                <tr className="mono border-b border-[var(--line)] text-[9px] uppercase tracking-[0.1em] text-[#8a918b]">
                  <th className="px-4 py-2 font-normal">Dependency</th>
                  <th className="px-4 py-2 font-normal">State</th>
                  <th className="px-4 py-2 font-normal">Latency</th>
                  <th className="px-4 py-2 font-normal">Last checked</th>
                  <th className="px-4 py-2 font-normal">Detail</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((check) => (
                  <tr key={check.name} className="border-b border-[var(--line)] last:border-0">
                    <td className="px-4 py-2.5 font-medium text-[#0c1210]">{systemCheckLabel(check)}</td>
                    <td className={`px-4 py-2.5 ${STATE_TEXT[check.status === "ok" ? "ok" : "down"]}`}>
                      <span className="inline-flex items-center gap-2">
                        <span className={`h-1.5 w-1.5 rounded-full ${STATE_DOT[check.status === "ok" ? "ok" : "down"]}`} />
                        {systemCheckStateLabel(check)}
                      </span>
                    </td>
                    <td className="mono px-4 py-2.5 text-[#4c544f]">
                      {typeof check.latencyMs === "number" ? `${check.latencyMs} ms` : EMPTY_VALUE}
                    </td>
                    <td className="mono px-4 py-2.5 text-[#4c544f]">{formatTimeOfDay(check.checkedAt)}</td>
                    <td className="mono px-4 py-2.5 text-[10px] text-[#5d6660]">{queueDetail(check.queueCounts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ConsolePanel>
        <p className="text-[11px] leading-[1.5] text-[#8a918b]">
          Only status, latency and time are shown. Addresses, credentials and error text stay on the server.
        </p>
      </div>
    );
  }

  return (
    <section className="px-4 py-5 lg:px-8 lg:py-6">
      <header className="flex flex-col gap-4 pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <span className="mono text-[9px] uppercase tracking-[0.14em] text-[#68736b]">Platform administration · system status</span>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Is OpsIntel itself healthy?
          </h1>
          <p className="mt-2 max-w-[66ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Postgres, Redis, Prometheus, Loki and the job queue, checked from the API server. Each check has a two-second limit.
          </p>
        </div>
        <button
          type="button"
          onClick={() => query.refetch()}
          disabled={query.isFetching}
          className="inline-flex h-[33px] w-fit flex-none cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#111713] px-3 text-[11px] font-medium text-[#faf9f5] transition-colors hover:bg-[#176454] disabled:cursor-wait disabled:opacity-60"
        >
          <i className={`${query.isFetching ? "ri-loader-4-line animate-spin" : "ri-refresh-line"} text-[13px]`} />
          {query.isFetching ? "Checking" : "Check now"}
        </button>
      </header>
      {body}
    </section>
  );
}
