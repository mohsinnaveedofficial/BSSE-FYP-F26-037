"use client";

import { useState } from "react";

const ENDPOINTS = [
  { name: "hooks.northwind.dev/ops", status: "healthy", success: "98.4%", deliveries: "1,842 deliveries · 2 failing" },
  { name: "events.atlas-commerce.io/ci", status: "healthy", success: "99.7%", deliveries: "612 deliveries · 0 failing" },
  { name: "compliance.meridian.io/audit", status: "healthy", success: "100%", deliveries: "96 deliveries · 0 failing" },
];

export default function WebhooksView() {
  const [retryQueued, setRetryQueued] = useState(false);

  return (
    <>
      <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <p className="mono-label text-[#8a918b]">workspace administration · delivery</p>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Webhook deliveries, retried in the open.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Every event OpsIntel sends to your systems, including retries and the exact upstream error.
            Failed deliveries never block an incident from opening.
          </p>
        </div>
      </header>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["delivery success", "98.6%", "last 24 hours"],
            ["failed", "2", "retries exhausted"],
            ["retrying", "1", "backoff in progress"],
            ["p95 latency", "184ms", "across 3 endpoints"],
          ].map(([label, value, detail]) => (
            <section key={label} className="console-panel px-4 py-3">
              <p className="mono-label text-[#8a918b]">{label}</p>
              <p className="display mt-2 text-[24px] leading-none text-[#0c1210]">{value}</p>
              <p className="mt-1.5 text-[10.5px] text-[#7b837d]">{detail}</p>
            </section>
          ))}
        </div>

        <section className="console-panel mt-4 overflow-hidden" aria-labelledby="webhook-delivery-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
            <div>
              <h2 id="webhook-delivery-heading" className="mono-label text-[#8a918b]">recent deliveries</h2>
              <p className="mt-1 text-[12px] font-medium text-[#0c1210]">incident.detected → hooks.northwind.dev/ops</p>
            </div>
            <span className="mono rounded-[3px] border border-[#e6d4a9] bg-[#f7f0dc] px-2 py-1 text-[8.5px] uppercase tracking-[0.1em] text-[#86621a]">
              {retryQueued ? "retry queued" : "retrying · attempt 2 of 5"}
            </span>
          </div>
          <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11.5px] leading-relaxed text-[#5d6660]">
              {retryQueued
                ? "Retry request queued in this demo; no live webhook was sent."
                : "The last delivery failed and will be retried using the workspace backoff policy."}
            </p>
            <button
              type="button"
              onClick={() => setRetryQueued(true)}
              disabled={retryQueued}
              className="inline-flex flex-none cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-[var(--line-strong)] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#0c1210] transition-colors hover:border-[#0f5f4f]/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <i className="ri-refresh-line text-[13px]" />
              Retry now
            </button>
          </div>
        </section>

        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
          <section className="console-panel overflow-hidden" aria-labelledby="webhook-endpoints-heading">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <h2 id="webhook-endpoints-heading" className="mono-label text-[#8a918b]">endpoints</h2>
            </div>
            <ul className="divide-y divide-[var(--line)]">
              {ENDPOINTS.map((endpoint) => (
                <li key={endpoint.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="mono block truncate text-[10.5px] text-[#0c1210]">{endpoint.name}</span>
                    <span className="mt-1 block text-[10px] text-[#7b837d]">{endpoint.deliveries}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="mono text-[10px] text-[#0f5f4f]">{endpoint.success}</span>
                    <span className="mono rounded-[3px] border border-[#cfe0d8] bg-[#e8f0eb] px-1.5 py-0.5 text-[8px] uppercase tracking-[0.08em] text-[#0f5f4f]">
                      {endpoint.status}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="border-t border-[var(--line)] px-4 py-3 text-[10px] leading-relaxed text-[#7b837d]">
              Retry policy · 5 attempts · exponential backoff starting at 30s · simulated in this demo
            </p>
          </section>

          <section className="console-panel overflow-hidden" aria-labelledby="webhook-signing-heading">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <h2 id="webhook-signing-heading" className="mono-label text-[#8a918b]">signing secret</h2>
            </div>
            <div className="px-4 py-3">
              <p className="mono text-[11px] text-[#0c1210]">whsec_••••••••••••4f21 <span className="ml-1 text-[8px] uppercase text-[#8a918b]">read only</span></p>
              <p className="mt-2 text-[10.5px] leading-relaxed text-[#7b837d]">
                Payloads are signed with HMAC SHA-256. Secrets are never rendered in full inside this console.
                Rotating a secret requires a super admin.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
