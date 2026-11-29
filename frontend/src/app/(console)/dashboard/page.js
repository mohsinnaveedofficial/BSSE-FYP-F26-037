import Link from "next/link";
import Seg from "../../../components/console/Seg";

export const metadata = { title: "Overview · OpsIntel console · OpsIntel" };

const stats = [
  { label: "deploy success", value: "96.4%", color: "#0f5f4f", note: "+0.6 pts", cy: 15.84, points: "0.0,15.3 3.8,18.2 7.5,18.5 11.3,16.5 15.1,13.6 18.8,11.5 22.6,10.7 26.4,10.4 30.1,9.4 33.9,7.1 37.6,4.0 41.4,1.6 45.2,1.5 48.9,4.1 52.7,8.6 56.5,12.9 60.2,15.4 64.0,15.8" },
  { label: "change failure", value: "4.1%", color: "#c1441d", note: "above 3% target", cy: 12.88, points: "0.0,6.4 3.8,10.7 7.5,15.3 11.3,18.2 15.1,18.5 18.8,16.5 22.6,13.6 26.4,11.5 30.1,10.7 33.9,10.4 37.6,9.4 41.4,7.1 45.2,4.0 48.9,1.6 52.7,1.5 56.5,4.2 60.2,8.6 64.0,12.9" },
  { label: "open incidents", value: "2", color: "#96680f", note: "1 awaiting approval", cy: 15.9, points: "0.0,18.5 3.8,15.3 7.5,12.9 11.3,11.9 15.1,11.5 18.8,10.4 22.6,7.8 26.4,4.3 30.1,1.6 33.9,1.5 37.6,4.5 41.4,9.5 45.2,14.4 48.9,17.3 52.7,17.7 56.5,16.7 60.2,15.8 64.0,15.9" },
  { label: "median restore", value: "18m", color: "#4c544f", noteColor: "#0f5f4f", note: "−4m vs prior", cy: 15.46, points: "0.0,10.7 3.8,15.3 7.5,18.2 11.3,18.5 15.1,16.5 18.8,13.6 22.6,11.5 26.4,10.6 30.1,10.4 33.9,9.4 37.6,7.1 41.4,4.0 45.2,1.6 48.9,1.5 52.7,4.1 56.5,8.6 60.2,12.9 64.0,15.5" },
];

const metrics = [
  ["capture p95", "2.41s", "+608%", "#e08a6c"],
  ["error rate", "0.02%", "flat", "#9aa49e"],
  ["db seq scans", "1,284/min", "+2,140%", "#e08a6c"],
];

const liveLog = [
  ["09:42", "#c1441d", "SLO burn alert", " — capture p95 above 2s for 5 consecutive minutes"],
  ["09:44", "#63b39c", "Investigation opened", " — OpsIntel assembled trace, log and deploy context"],
  ["09:51", "#63b39c", "Attribution narrowed", " — commit 8f31c2a ranked first with 82% confidence"],
];

const reviews = [
  { href: "/remediation", icon: "ri-git-pull-request-line", tone: "bg-[#dfeae4] text-[#0f5f4f]", title: "#418 checkout-api", meta: "INC-2481 · awaiting review" },
  { href: "/remediation", icon: "ri-git-pull-request-line", tone: "bg-[#dfeae4] text-[#0f5f4f]", title: "#416 payments-worker", meta: "INC-2477 · changes requested" },
  { href: "/incidents/INC-2477", icon: "ri-alert-line", tone: "bg-[#f6e3da] text-[#c1441d]", title: "INC-2477 still open", meta: "payments-worker · 3h 18m" },
];

const health = [
  ["checkout-api", "burn 4.1×", 91, "#c1441d", "#0f5f4f"],
  ["storefront-web", "burn 0.2×", 99, "#0f5f4f", "#0f5f4f"],
  ["payments-worker", "burn 2.8×", 72, "#c1441d", "#c1441d"],
  ["search-indexer", "burn 0.4×", 96, "#0f5f4f", "#0f5f4f"],
  ["notify-gateway", "burn 0.1×", 98, "#0f5f4f", "#0f5f4f"],
];

const deploys = [
  ["checkout-api", "dpl-8841", "v2.14.3", "production", "in progress", true, "—", "12 min ago"],
  ["payments-worker", "dpl-8839", "v1.9.0", "production", "succeeded", false, "4m 12s", "38 min ago"],
  ["storefront-web", "dpl-8836", "v5.2.1", "production", "succeeded", false, "2m 41s", "2 hours ago"],
  ["checkout-api", "dpl-8833", "v2.14.3-rc1", "staging", "succeeded", false, "3m 08s", "3 hours ago"],
  ["search-indexer", "dpl-8829", "v0.8.4", "production", "succeeded", false, "6m 20s", "6 hours ago"],
];

const activity = [
  ["10:17", "#0f5f4f", "PR #418 opened for INC-2481", "opsintel"],
  ["10:04", "#0f5f4f", "Sandbox validation completed · 312 tests", "opsintel"],
  ["09:51", "#0f5f4f", "Commit 8f31c2a ranked first (82%)", "opsintel"],
  ["09:44", "#c4bfb2", "Investigation opened by r.okafor", "r.okafor"],
  ["09:42", "#c1441d", "SLO burn alert fired", "prometheus"],
  ["09:40", "#c4bfb2", "dpl-8841 started canary at 25%", "github"],
];

const quick = [
  ["/inbox", "ri-inbox-line", "My approvals"],
  ["/repositories", "ri-git-repository-line", "Repositories"],
  ["/incidents", "ri-alert-line", "Incidents"],
];

const quickCls =
  "mono inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9px] uppercase tracking-[0.08em] text-[#4c544f] transition-colors hover:border-[#0c1210] hover:text-[#0c1210]";

function PanelHead({ label, right }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
      <span className="mono-label text-[#8a918b]">{label}</span>
      {right}
    </div>
  );
}

export default function OverviewPage() {
  return (
    <>
      {/* Page header */}
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">workspace overview</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">as of 10:20 utc</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Operations, in one frame.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Delivery, telemetry and open investigations for northwind-labs. You can read every record and evidence set; approvals stay with admins.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <Seg label="Time range" options={["24h", "7d", "30d"]} />
            <span className="mono inline-flex items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[var(--line-strong)] px-2 py-1 text-[9px] uppercase tracking-[0.1em] text-[#5d6660]">
              <i className="ri-eye-line text-[10px]" />
              review access
            </span>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {/* Role notice */}
        <section
          className="flex flex-wrap items-start gap-x-4 gap-y-3 border-b border-[var(--line)] pb-3"
          style={{ borderLeft: "2px solid #8a918b", paddingLeft: 12 }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mono text-[9px] uppercase tracking-[0.14em] text-[#8a918b]">Member · northwind-labs</span>
              <span className="mono rounded-[2px] border border-[var(--line-strong)] px-1 text-[8px] uppercase tracking-[0.08em] text-[#a8ada7]">
                read and investigate
              </span>
            </div>
            <p className="mt-1.5 max-w-[86ch] text-[12px] leading-[1.65] text-[#3c443f]">
              <span className="font-medium text-[#0c1210]">You are a member of this workspace.</span> You can read projects, deployments, logs, metrics and full AI investigations. Approvals, rollbacks, member changes and settings stay with admins — you can request their review instead.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {quick.map(([href, icon, label]) => (
              <Link key={label} href={href} className={quickCls}>
                <i className={`${icon} text-[11px]`} />
                {label}
              </Link>
            ))}
          </div>
        </section>

        {/* Stat strip */}
        <div className="stat-strip grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="stat-cell">
              <p className="mono text-[9px] uppercase tracking-[0.15em] text-[#8a918b]">{s.label}</p>
              <div className="mt-1.5 flex items-end justify-between gap-2">
                <span className="text-[21px] font-medium leading-none tracking-[-0.02em] text-[#0c1210]">{s.value}</span>
                <span className="hidden sm:block">
                  <svg width="64" height="20" viewBox="0 0 64 20" aria-hidden="true" className="overflow-visible">
                    <polyline points={s.points} fill="none" stroke={s.color} strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" opacity="0.85" />
                    <circle cx="64" cy={s.cy} r="1.8" fill={s.color} />
                  </svg>
                </span>
              </div>
              <p className="mono mt-2 text-[9.5px] tracking-[0.03em]" style={{ color: s.noteColor || s.color }}>{s.note}</p>
            </div>
          ))}
        </div>

        {/* Live incident + side panels */}
        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <section className="console-panel--ink relative overflow-hidden">
              <div className="ink-grid grid-drift absolute inset-0 opacity-40" aria-hidden="true" />
              <div className="relative p-4 lg:p-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="mono flex items-center gap-2 text-[9.5px] uppercase tracking-[0.16em] text-[#8fc9b6]">
                    <span className="dotm bg-[#63b39c] pulse-dot" />
                    live incident
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="mono rounded-[3px] border border-[#c1441d]/45 bg-[#c1441d]/12 px-1.5 py-[2px] text-[9.5px] tracking-[0.08em] text-[#e08a6c]">SEV-2</span>
                    <span className="mono text-[9.5px] text-[#7d8a84]">48m</span>
                  </span>
                </div>

                <Link href="/incidents/INC-2481" className="group mt-3 block cursor-pointer">
                  <h3 className="text-[16.5px] font-medium leading-snug tracking-[-0.01em] text-[#f4f2ec] transition-colors group-hover:text-white">
                    Checkout capture latency above SLO after idempotency change
                  </h3>
                  <p className="mono mt-1.5 text-[10px] uppercase tracking-[0.1em] text-[#7d8a84]">INC-2481 · checkout-api · production</p>
                </Link>

                <div className="mt-4 grid grid-cols-3 divide-x divide-[#243029] border-y border-[#243029]">
                  {metrics.map(([label, value, delta, color]) => (
                    <div key={label} className="px-3 py-2.5 first:pl-0">
                      <p className="mono text-[8.5px] uppercase tracking-[0.14em] text-[#66736d]">{label}</p>
                      <p className="mono mt-1 text-[14px] text-[#e7e5dd]">{value}</p>
                      <p className="mono mt-0.5 text-[9px] tracking-[0.04em]" style={{ color }}>{delta}</p>
                    </div>
                  ))}
                </div>

                <ul className="mt-3.5 space-y-2">
                  {liveLog.map(([time, dot, strong, rest]) => (
                    <li key={time} className="flex gap-3">
                      <span className="mono w-[38px] flex-none pt-[2px] text-[9.5px] text-[#66736d]">{time}</span>
                      <span className="relative flex-none pt-[5px]">
                        <span className="block h-[5px] w-[5px] rounded-full" style={{ backgroundColor: dot }} />
                      </span>
                      <span className="min-w-0 text-[11.5px] leading-[1.5] text-[#a8b3ad]">
                        <span className="text-[#e7e5dd]">{strong}</span>
                        <span className="text-[#66736d]">{rest}</span>
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link href="/incidents/INC-2481" className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#f4f2ec] px-3 py-1.5 text-[12px] font-medium text-[#0c1210] transition-colors hover:bg-white">
                    Open investigation<i className="ri-arrow-right-line text-[12px]" />
                  </Link>
                  <Link href="/remediation" className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#33423c] px-3 py-1.5 text-[12px] text-[#c3cec8] transition-colors hover:border-[#4a5b53] hover:text-[#f4f2ec]">
                    Review PR #418
                  </Link>
                  <span className="mono ml-auto hidden text-[9px] uppercase tracking-[0.12em] text-[#58645e] sm:block">no action taken</span>
                </div>
              </div>
            </section>
          </div>

          <div className="flex flex-col gap-5">
            <section className="console-panel">
              <PanelHead label="open reviews" right={<span className="mono text-[10px] text-[#c1441d]">awaiting an admin</span>} />
              <div>
                {reviews.map((r) => (
                  <Link key={r.title} href={r.href} className="group flex cursor-pointer items-start gap-2.5 border-b border-[var(--line)] px-4 py-2.5 transition-colors last:border-0 hover:bg-white">
                    <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-[3px] ${r.tone}`}>
                      <i className={`${r.icon} text-[11px]`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-[#0c1210]">{r.title}</span>
                      <span className="mono mt-0.5 block truncate text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">{r.meta}</span>
                    </span>
                    <i className="ri-arrow-right-up-line mt-1 text-[12px] text-[#b3b8b2] transition-colors group-hover:text-[#0c1210]" />
                  </Link>
                ))}
              </div>
            </section>

            <section className="console-panel">
              <PanelHead
                label="service health"
                right={<Link href="/monitoring" className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">monitor</Link>}
              />
              <ul>
                {health.map(([name, burn, pct, dot, bar]) => (
                  <li key={name} className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-2 last:border-0">
                    <span className="dotm" style={{ backgroundColor: dot }} />
                    <span className="mono min-w-0 flex-1 truncate text-[11.5px] text-[#0c1210]">{name}</span>
                    <span className="mono text-[9.5px] text-[#8a918b]">{burn}</span>
                    <span className="inline-flex items-center gap-2">
                      <span className="bar-track" style={{ width: 40 }}>
                        <span className="bar-fill" style={{ width: `${pct}%`, backgroundColor: bar }} />
                      </span>
                      <span className="mono text-[11px] text-[#5d6660]">{pct}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        {/* Delivery + activity */}
        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          <section className="console-panel overflow-hidden lg:col-span-2">
            <PanelHead
              label="delivery stream"
              right={<Link href="/deployments" className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline">all deployments</Link>}
            />
            <div className="overflow-x-auto">
              <table className="data-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Version</th>
                    <th>Env</th>
                    <th>Status</th>
                    <th className="text-right">Duration</th>
                    <th className="text-right">Started</th>
                  </tr>
                </thead>
                <tbody>
                  {deploys.map(([svc, id, ver, env, status, live, dur, started]) => (
                    <tr key={id} data-click="true">
                      <td>
                        <span className="mono text-[12px] text-[#0c1210]">{svc}</span>
                        <span className="mono ml-2 text-[9.5px] text-[#a8ada7]">{id}</span>
                      </td>
                      <td className="mono text-[11.5px] text-[#5d6660]">{ver}</td>
                      <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#8a918b]">{env}</td>
                      <td>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#4c544f]">
                          <span className={`dotm ${live ? "pulse-dot" : ""}`} style={{ backgroundColor: "#0f5f4f" }} />
                          {status}
                        </span>
                      </td>
                      <td className="mono text-right text-[11.5px] text-[#5d6660]">{dur}</td>
                      <td className="mono text-right text-[11px] text-[#8a918b]">{started}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="console-panel">
            <PanelHead label="investigation activity" right={<span className="mono text-[9.5px] text-[#a8ada7]">live</span>} />
            <ul className="px-4 py-3.5">
              {activity.map(([time, dot, text, src]) => (
                <li key={time + text} className="flex gap-3 pb-3 last:pb-0">
                  <span className="mono w-[32px] flex-none pt-[3px] text-[9.5px] text-[#a8ada7]">{time}</span>
                  <span className="relative mt-[6px] flex-none">
                    <span className="block h-[5px] w-[5px] rounded-full" style={{ backgroundColor: dot }} />
                    <span className="absolute left-[2px] top-[7px] h-[calc(100%+6px)] w-px bg-[var(--line)] last:hidden" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 text-[11.5px] leading-[1.55] text-[#4c544f]">
                    {text}
                    <span className="mono ml-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#a8ada7]">{src}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}