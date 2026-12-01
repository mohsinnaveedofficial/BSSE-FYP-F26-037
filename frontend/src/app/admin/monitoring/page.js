"use client";

import { useEffect, useState } from "react";

const regions = [
  {
    region: "eu-west-1",
    city: "Ireland",
    state: "Operational",
    p95: "42ms",
    workers: "6/6",
    queue: 0,
    load: 32,
  },
  {
    region: "us-east-1",
    city: "N. Virginia",
    state: "Operational",
    p95: "38ms",
    workers: "6/6",
    queue: 0,
    load: 32,
  },
  {
    region: "ap-south-1",
    city: "Mumbai",
    state: "Operational",
    p95: "71ms",
    workers: "3/4",
    queue: 12,
    load: 32,
  },
  {
    region: "eu-central-1",
    city: "Frankfurt",
    state: "Operational",
    p95: "46ms",
    workers: "6/6",
    queue: 0,
    load: 32,
  },
  {
    region: "us-west-2",
    city: "Oregon",
    state: "Degraded",
    p95: "88ms",
    workers: "4/6",
    queue: 41,
    load: 86,
  },
];

const services = [
  {
    name: "control-plane",
    detail: "API, websocket, scheduler",
    uptime: "99.99%",
    p95: "42ms",
    state: "Operational",
  },
  {
    name: "investigation workers",
    detail: "18 workers · queue 0",
    uptime: "99.97%",
    p95: "1.2s",
    state: "Operational",
  },
  {
    name: "attribution index",
    detail: "rebuild every 15 min",
    uptime: "99.95%",
    p95: "640ms",
    state: "Operational",
  },
  {
    name: "sandbox fleet",
    detail: "us-east-1 pool at 86%",
    uptime: "99.71%",
    p95: "8.4s",
    state: "Degraded",
  },
  {
    name: "webhook delivery",
    detail: "retry backoff 30s",
    uptime: "99.98%",
    p95: "180ms",
    state: "Operational",
  },
  {
    name: "audit pipeline",
    detail: "append-only, 3 replicas",
    uptime: "100%",
    p95: "24ms",
    state: "Operational",
  },
];

const incidents = [
  {
    id: "PIN-118",
    status: "Monitoring",
    title: "Sandbox pool saturation in us-west-2",
    time: "Today 09:12 · 1h 08m",
  },
  {
    id: "PIN-117",
    status: "Resolved",
    title: "Delayed attribution rebuild in ap-south-1",
    time: "Yesterday 22:41 · 36m",
  },
  {
    id: "PIN-116",
    status: "Resolved",
    title: "Webhook retries elevated for 41 tenants",
    time: "2026-11-21 18:02 · 52m",
  },
];

function Mono({ children, className = "" }) {
  return (
    <span
      className={`font-mono text-[9px] uppercase tracking-[.14em] ${className}`}
    >
      {children}
    </span>
  );
}

function PanelHeading({ children, trailing }) {
  return (
    <div className="flex h-[38px] items-center justify-between gap-3 border-b border-[#e3dfd5] px-4 py-2.5">
      <Mono className="text-[#899089]">{children}</Mono>
      {trailing}
    </div>
  );
}

function SummaryStrip() {
  const metrics = [
    ["Control plane", "100%", "30-day uptime"],
    ["Regions", "4 / 5", "1 degraded"],
    ["Worker queue", "53", "Jobs waiting"],
    ["Platform incidents", "1", "Open now"],
  ];
  return (
    <section
      aria-label="Platform health summary"
      className="grid grid-cols-2 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#dedbd3] lg:grid-cols-4"
    >
      {metrics.map(([label, value, note], index) => (
        <div
          key={label}
          className={`min-h-[89px] bg-[#fbfaf6] px-4 py-3.5 ${index < 3 ? "border-r" : ""} ${index < 2 ? "border-b lg:border-b-0" : ""} border-[#e5e2da]`}
        >
          <p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#8a918b]">
            {label}
          </p>
          <p className="mt-1.5 text-[21px] font-medium leading-none tracking-[-.02em] text-[#0c1210]">
            {value}
          </p>
          <p className="mt-2 font-mono text-[9px] uppercase tracking-[.06em] text-[#a8ada7]">
            {note}
          </p>
        </div>
      ))}
    </section>
  );
}

export default function MonitoringPage() {
  const [checking, setChecking] = useState(false);
  const [lastCheck, setLastCheck] = useState("10:20");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!checking) return undefined;
    const timer = window.setTimeout(() => {
      setChecking(false);
      setLastCheck(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "UTC",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date()),
      );
      setNotice(
        "Health check completed across 5 regions. One degraded pool in us-west-2 remains; no platform-wide impact.",
      );
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [checking]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration · Health
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                Last check {lastCheck} UTC
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              The platform watching itself.
            </h1>
            <p className="mt-2 max-w-[72ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Control plane, investigation workers, sandbox capacity and audit
              delivery across every region. This is operational state for
              OpsIntel itself, not customer telemetry.
            </p>
          </div>
          <button
            onClick={() => {
              setNotice("");
              setChecking(true);
            }}
            disabled={checking}
            className="inline-flex h-[33px] w-fit flex-none items-center gap-1.5 rounded-[4px] bg-[#111713] px-3 text-[11px] font-medium text-[#faf9f5] transition-colors hover:bg-[#176454] disabled:cursor-wait disabled:bg-[#72aa98]"
          >
            <i
              className={`${checking ? "ri-loader-4-line animate-spin" : "ri-refresh-line"} text-[13px]`}
            />
            {checking ? "Checking" : "Re-run health check"}
          </button>
        </div>
      </section>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <SummaryStrip />
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-5">
            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading
                trailing={
                  <Mono className="text-[8px] text-[#a1a59e]">
                    Control plane per region
                  </Mono>
                }
              >
                Regions
              </PanelHeading>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[670px] border-collapse text-left">
                  <thead>
                    <tr className="h-[30px] border-b border-[#dcd9d1]">
                      {[
                        "Region",
                        "Control",
                        "p95",
                        "Workers",
                        "Queue",
                        "Load",
                      ].map((label) => (
                        <th
                          key={label}
                          className="px-3.5 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8c928c]"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {regions.map((region) => {
                      const degraded = region.state === "Degraded";
                      return (
                        <tr
                          key={region.region}
                          className="h-[53px] border-b border-[#e5e2da] last:border-0 transition-colors hover:bg-white"
                        >
                          <td className="whitespace-nowrap px-3.5">
                            <span className="block font-mono text-[11px] text-[#0c1210]">
                              {region.region}
                            </span>
                            <span className="mt-0.5 block font-mono text-[9px] text-[#a8ada7]">
                              {region.city}
                            </span>
                          </td>
                          <td className="px-3.5">
                            <span
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-[9px] uppercase tracking-[.08em] ${degraded ? "text-[#96680f]" : "text-[#0f5f4f]"}`}
                            >
                              <i
                                className={`h-1.5 w-1.5 rounded-full ${degraded ? "bg-[#96680f]" : "bg-[#0f5f4f]"}`}
                              />
                              {region.state}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3.5 font-mono text-[9px] tabular-nums text-[#606860]">
                            {region.p95}
                          </td>
                          <td className="px-3.5 font-mono text-[9px] tabular-nums text-[#606860]">
                            {region.workers}
                          </td>
                          <td
                            className={`px-3.5 font-mono text-[9px] tabular-nums ${region.queue > 0 ? (degraded ? "text-[#96680f]" : "text-[#8b5333]") : "text-[#606860]"}`}
                          >
                            {region.queue}
                          </td>
                          <td className="px-3.5">
                            <span className="inline-flex w-[90px] items-center overflow-hidden rounded-full bg-[#e7e4dc]">
                              <span
                                className={`h-[3px] rounded-full ${degraded ? "bg-[#96680f]" : "bg-[#0f5f4f]"}`}
                                style={{ width: `${region.load}%` }}
                              />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading
                trailing={
                  <Mono className="text-[8px] text-[#176454]">Operational</Mono>
                }
              >
                Services
              </PanelHeading>
              <ul>
                {services.map((service) => (
                  <li
                    key={service.name}
                    className="flex min-h-[51px] items-center justify-between gap-3 border-b border-[#e5e2da] px-4 py-2.5 last:border-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <i
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${service.state === "Degraded" ? "bg-[#96680f]" : "bg-[#0f5f4f]"}`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-medium text-[#202721]">
                          {service.name}
                        </p>
                        <Mono className="mt-0.5 block truncate text-[8px] tracking-[.09em] text-[#a1a69f]">
                          {service.detail}
                        </Mono>
                      </div>
                    </div>
                    <div className="flex flex-none items-center gap-2.5 font-mono text-[8px] tabular-nums text-[#92978f]">
                      <span>
                        uptime{" "}
                        <span className="text-[#69716b]">{service.uptime}</span>
                      </span>
                      <span>
                        p95{" "}
                        <span className="text-[#69716b]">{service.p95}</span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="flex min-w-0 flex-col gap-5">
            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading>Platform incidents</PanelHeading>
              <ul>
                {incidents.map((incident) => (
                  <li
                    key={incident.id}
                    className="min-h-[69px] border-b border-[#e5e2da] px-4 py-2.5 last:border-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Mono className="text-[8px] text-[#a1a69f]">
                        {incident.id}
                      </Mono>
                      <Mono
                        className={`text-[7px] tracking-[.09em] ${incident.status === "Monitoring" ? "text-[#96680f]" : "text-[#92978f]"}`}
                      >
                        {incident.status}
                      </Mono>
                    </div>
                    <p className="mt-1 text-[10px] leading-[1.45] text-[#343d36]">
                      {incident.title}
                    </p>
                    <Mono className="mt-1 block text-[7px] tracking-[.09em] text-[#a1a69f]">
                      {incident.time}
                    </Mono>
                  </li>
                ))}
              </ul>
            </section>

            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading>Reviewing as platform</PanelHeading>
              <div className="px-4 py-3">
                <p className="text-[10px] leading-[1.65] text-[#646c65]">
                  Health data is read-only. Capacity changes and incident
                  declarations belong to the on-call rotation, not to this
                  console.
                </p>
                <Mono className="mt-3 block text-[7px] leading-[1.7] tracking-[.1em] text-[#a1a69f]">
                  Simulated telemetry · not connected to a live control plane
                </Mono>
              </div>
            </section>
          </aside>
        </div>
      </div>
      {notice && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[100] flex max-w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-center gap-2 rounded-[5px] border border-[#d8d6cd] bg-[#fbfaf6] px-4 py-3 text-[10px] text-[#4d5a51] shadow-xl"
        >
          <i className="ri-checkbox-circle-line text-[#176454]" />
          {notice}
          <button
            onClick={() => setNotice("")}
            aria-label="Dismiss"
            className="ml-1 text-[#858c84] hover:text-[#111713]"
          >
            <i className="ri-close-line" />
          </button>
        </div>
      )}
    </main>
  );
}
