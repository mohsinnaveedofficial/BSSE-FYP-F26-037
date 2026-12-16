"use client";

import { useState } from "react";
import { isAdminRole, useMe, useRetryWebhookDeliveryMutation, useWebhookDeliveries } from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, formatRelative, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const PAGE_SIZE = 30;

const FILTERS = [
  ["", "All"],
  ["RECEIVED", "Received"],
  ["PROCESSING", "Processing"],
  ["PROCESSED", "Processed"],
  ["IGNORED", "Ignored"],
  ["FAILED", "Failed"],
];

const STATUS_CLASS = {
  PROCESSED: "text-[#0f5f4f]",
  FAILED: "text-[#8e371d]",
  IGNORED: "text-[#8a918b]",
};

export default function WebhooksView() {
  const me = useMe();
  const canView = isAdminRole(me.data?.role);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const retry = useRetryWebhookDeliveryMutation();
  const isPlatformOwner = me.data?.role === "super_admin";
  const deliveries = useWebhookDeliveries(
    { page, perPage: PAGE_SIZE, status: status || undefined },
    { enabled: canView }
  );

  const header = (
    <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <p className="mono-label text-[#8a918b]">workspace administration · delivery</p>
        <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
          GitHub webhook deliveries.
        </h1>
        <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
          Every event GitHub sent for your workspace&apos;s repositories and installations, with how OpsIntel handled it.
          Failed rows show the error that stopped them.
        </p>
      </div>
    </header>
  );

  if (me.isPending) {
    return (
      <>
        {header}
        <LoadingState label="Checking access…" />
      </>
    );
  }
  if (!canView) {
    return (
      <>
        {header}
        <EmptyState
          title="Admins only."
          description="Webhook deliveries are visible to workspace admins and owners."
        />
      </>
    );
  }

  const total = deliveries.data?.total ?? 0;
  const items = deliveries.data?.items ?? [];
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      {header}
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-1.5">
          {FILTERS.map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={status === value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={`cursor-pointer rounded-[4px] border px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] ${status === value
                ? "border-[#0c1210] bg-[#0c1210] text-[#f4f2ec]"
                : "border-[var(--line)] bg-white text-[#5d6660] hover:border-[var(--line-strong)]"
                }`}
            >
              {label}
            </button>
          ))}
        </div>

        <section className="console-panel overflow-hidden" aria-labelledby="deliveries-heading">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
            <h2 id="deliveries-heading" className="mono-label text-[#8a918b]">
              {status ? humanize(status) : "all"} deliveries · {total}
            </h2>
          </div>
          {deliveries.isPending ? (
            <LoadingState label="Loading deliveries…" />
          ) : deliveries.isError ? (
            <ErrorState
              error={deliveries.error}
              onRetry={() => deliveries.refetch()}
              title="Could not load deliveries."
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="No deliveries here."
              description="Deliveries appear after GitHub sends an event for a connected repository or an installation of the OpsIntel app."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[820px]">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Status</th>
                    <th>Delivery</th>
                    <th>Repository ID</th>
                    <th>Attempts</th>
                    <th>Error</th>
                    <th className="text-right">Received</th>
                    {isPlatformOwner && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((delivery) => (
                    <tr key={delivery.id}>
                      <td className="mono text-[11px] text-[#0c1210]">
                        {delivery.event}
                        {delivery.action && (
                          <span className="ml-1 text-[#8a918b]">· {humanize(delivery.action)}</span>
                        )}
                      </td>
                      <td className={`mono text-[10.5px] uppercase ${STATUS_CLASS[delivery.status] ?? "text-[#5d6660]"}`}>
                        {humanize(delivery.status)}
                      </td>
                      <td className="mono text-[10px] text-[#5d6660]">{delivery.deliveryId}</td>
                      <td className="mono text-[10px] text-[#5d6660]">{delivery.githubRepoId || EMPTY_VALUE}</td>
                      <td className="mono text-[11px] text-[#5d6660]">{delivery.attempts}</td>
                      <td className="max-w-[320px] text-[11.5px] leading-[1.5] text-[#8e371d]">
                        {delivery.errorMessage || EMPTY_VALUE}
                      </td>
                      <td className="mono text-right text-[10.5px] text-[#8a918b]" title={formatDateTime(delivery.createdAt)}>
                        {formatRelative(delivery.createdAt)}
                      </td>
                      {isPlatformOwner && (
                        <td>
                          {delivery.status === "FAILED" && (
                            <button
                              type="button"
                              onClick={() => retry.mutate(delivery.id)}
                              disabled={retry.isPending}
                              className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1 text-[11.5px] text-[#0c1210] hover:bg-white disabled:opacity-50"
                            >
                              Retry
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-3">
              <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                page {page} of {pages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                  className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1 text-[11.5px] text-[#0c1210] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= pages}
                  onClick={() => setPage((value) => value + 1)}
                  className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1 text-[11.5px] text-[#0c1210] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
