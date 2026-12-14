"use client";

import {
  isAdminRole,
  useFailedWebhookDeliveries,
  useMe,
} from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime, formatRelative, humanize } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState, NoDataYet } from "./QueryStates";

const PAGE_SIZE = 30;

export default function WebhooksView() {
  const me = useMe();
  const canView = isAdminRole(me.data?.role);
  const deliveries = useFailedWebhookDeliveries(
    { page: 1, perPage: PAGE_SIZE },
    { enabled: canView }
  );

  const header = (
    <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <p className="mono-label text-[#8a918b]">workspace administration · delivery</p>
        <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
          Failed GitHub webhook deliveries.
        </h1>
        <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
          Events from GitHub that OpsIntel could not process. Each row shows the error that stopped it.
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
          description="Webhook delivery failures are visible to workspace admins and owners."
        />
      </>
    );
  }

  const total = deliveries.data?.total;
  const items = deliveries.data?.items ?? [];

  return (
    <>
      {header}
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <section className="console-panel px-4 py-3">
            <p className="mono-label text-[#8a918b]">failed deliveries</p>
            <p className="display mt-2 text-[24px] leading-none text-[#0c1210]">
              {deliveries.isPending ? "…" : total ?? <NoDataYet />}
            </p>
            <p className="mt-1.5 text-[10.5px] text-[#7b837d]">recorded in OpsIntel</p>
          </section>
          {["delivery success", "retrying", "p95 latency"].map((label) => (
            <section key={label} className="console-panel px-4 py-3">
              <p className="mono-label text-[#8a918b]">{label}</p>
              <p className="display mt-2 text-[24px] leading-none text-[#0c1210]">
                <NoDataYet />
              </p>
              <p className="mt-1.5 text-[10.5px] text-[#7b837d]">no delivery metrics endpoint yet</p>
            </section>
          ))}
        </div>

        <section className="console-panel mt-4 overflow-hidden" aria-labelledby="failed-deliveries-heading">
          <div className="border-b border-[var(--line)] px-4 py-3">
            <h2 id="failed-deliveries-heading" className="mono-label text-[#8a918b]">
              recent failures
            </h2>
          </div>
          {deliveries.isPending ? (
            <LoadingState label="Loading failed deliveries…" />
          ) : deliveries.isError ? (
            <ErrorState
              error={deliveries.error}
              onRetry={() => deliveries.refetch()}
              title="Could not load failed deliveries."
            />
          ) : items.length === 0 ? (
            <EmptyState title="No failed deliveries." description="Every recorded GitHub event was processed." />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[720px]">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Delivery</th>
                    <th>Repository ID</th>
                    <th>Attempts</th>
                    <th>Error</th>
                    <th className="text-right">Received</th>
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
                      <td className="mono text-[10px] text-[#5d6660]">{delivery.deliveryId}</td>
                      <td className="mono text-[10px] text-[#5d6660]">{delivery.githubRepoId || EMPTY_VALUE}</td>
                      <td className="mono text-[11px] text-[#5d6660]">{delivery.attempts}</td>
                      <td className="max-w-[360px] text-[11.5px] leading-[1.5] text-[#8e371d]">
                        {delivery.errorMessage || EMPTY_VALUE}
                      </td>
                      <td className="mono text-right text-[10.5px] text-[#8a918b]" title={formatDateTime(delivery.createdAt)}>
                        {formatRelative(delivery.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
