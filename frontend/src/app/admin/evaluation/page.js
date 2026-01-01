"use client";

import { useState } from "react";

const months = [
  {
    name: "November 2026",
    range: "1–24 Nov 2026",
    incidents: 184,
    repos: 42,
    recall: "94.2%",
    alarms: "0.7",
    median: "48s",
    top1: "81%",
    top3: "94%",
    rank: "1.28",
    ece: "0.041",
    rollback: "97.1%",
    recovery: "3m 12s",
    pr: "74%",
    pipeline: "92%",
  },
  {
    name: "October 2026",
    range: "1–31 Oct 2026",
    incidents: 211,
    repos: 40,
    recall: "92.8%",
    alarms: "0.9",
    median: "56s",
    top1: "78%",
    top3: "92%",
    rank: "1.34",
    ece: "0.048",
    rollback: "96.4%",
    recovery: "3m 41s",
    pr: "71%",
    pipeline: "90%",
  },
  {
    name: "September 2026",
    range: "1–30 Sep 2026",
    incidents: 196,
    repos: 38,
    recall: "90.6%",
    alarms: "1.3",
    median: "1m 04s",
    top1: "74%",
    top3: "89%",
    rank: "1.42",
    ece: "0.062",
    rollback: "95.2%",
    recovery: "4m 02s",
    pr: "66%",
    pipeline: "87%",
  },
];

const methods = [
  ["OpsIntel attribution", "1.28", 81, 94],
  ["File overlap with stack trace", "1.94", 58, 74],
  ["Most recent deploy only", "2.41", 46, 61],
  ["Git log prior", "2.87", 39, 55],
];
const rollbackRows = [
  [
    "Latency regression, no migration",
    "checkout-api · rb-401",
    "v2.13.9 → v2.13.8",
    "Recovered",
    "41s",
  ],
  [
    "Routing key collision",
    "payments-worker · rb-398",
    "v1.8.6 → v1.8.5",
    "Recovered",
    "1m 08s",
  ],
  [
    "Bundle budget failure",
    "storefront-web · rb-394",
    "v5.2.1 → v5.2.0",
    "Recovered",
    "28s",
  ],
  [
    "Release with database migration",
    "checkout-api · rb-390",
    "v2.14.0 → v2.13.9",
    "Blocked",
    "—",
  ],
  [
    "Consumer rebalance stall",
    "search-indexer · rb-386",
    "v0.8.4 → v0.8.3",
    "Recovered",
    "52s",
  ],
];
const pullRequests = [
  [
    "Null property access in orders service",
    "checkout-api · 312 tests",
    "Passing",
  ],
  ["Unindexed idempotency lookup", "checkout-api · 312 tests", "Passing"],
  ["Duplicate routing key binding", "payments-worker · 186 tests", "Passing"],
  ["Missing retry ceiling", "payments-worker · 186 tests", "Passing"],
  ["Session timeout below rebalance", "search-indexer · 94 tests", "Passing"],
  [
    "Preview bundle budget breach",
    "storefront-web · no patch produced",
    "Skipped",
  ],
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

function Panel({ title, trailing, className = "", children }) {
  return (
    <section
      className={`overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6] ${className}`}
    >
      <div className="flex h-[38px] items-center justify-between gap-3 border-b border-[#e3dfd5] px-4">
        <Mono className="text-[#858d86]">{title}</Mono>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function DetectionChart() {
  const path =
    "M26,12.577C43.923,19.154,61.846,25.731,79.769,25.731C97.692,25.731,115.615,21.346,133.538,21.346C151.462,21.346,169.385,38.154,187.308,43.269C205.231,48.385,223.154,52.038,241.077,52.038C259,52.038,276.923,47.654,294.846,47.654C312.769,47.654,330.692,60.808,348.615,65.192C366.538,69.577,384.462,71.769,402.385,73.962C420.308,76.154,438.231,76.154,456.154,78.346C474.077,80.538,492,84.923,509.923,87.115C527.846,89.308,545.769,89.308,563.692,91.5C581.615,93.692,599.538,98.077,617.462,100.269C635.385,102.462,653.308,103.192,671.231,104.654C689.154,106.115,707.077,107.577,725,109.038";
  return (
    <div className="px-3 pt-1">
      <svg
        viewBox="0 0 727 150"
        className="h-[158px] w-full"
        role="img"
        aria-label="Detection quality trend chart"
      >
        <defs>
          <linearGradient id="eval-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#0f5f4f" stopOpacity=".16" />
            <stop offset="100%" stopColor="#0f5f4f" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[12, 39, 66, 93, 120].map((y, i) => (
          <g key={y}>
            <line
              x1="26"
              x2="725"
              y1={y}
              y2={y}
              stroke="#e5e2da"
              strokeDasharray="3 4"
            />
            <text
              x="19"
              y={y + 3}
              textAnchor="end"
              className="fill-[#9da29b] font-mono text-[8px]"
            >
              {["3.25", "2.6", "1.95", "1.3", "0.65"][i]}
            </text>
          </g>
        ))}
        {[26, 201, 376, 551, 725].map((x, i) => (
          <text
            key={x}
            x={x}
            y="140"
            textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
            className="fill-[#9da29b] font-mono text-[8px]"
          >
            {["0m", "15m", "30m", "45m", "0m"][i]}
          </text>
        ))}
        <path d={`${path} L725,120 L26,120 Z`} fill="url(#eval-area)" />
        <path
          d={path}
          fill="none"
          stroke="#0f5f4f"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function CalibrationChart() {
  return (
    <svg
      viewBox="0 0 340 232"
      className="h-[224px] w-full"
      role="img"
      aria-label="Reliability diagram comparing predicted confidence with observed accuracy"
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line
            x1="48"
            x2="316"
            y1={186 - i * 39}
            y2={186 - i * 39}
            stroke="#e5e2da"
          />
          <line
            x1={48 + i * 67}
            x2={48 + i * 67}
            y1="30"
            y2="186"
            stroke="#eeeae2"
          />
          <text
            x="41"
            y={190 - i * 39}
            textAnchor="end"
            className="fill-[#9da29b] font-mono text-[8px]"
          >
            {i * 25}
          </text>
          <text
            x={48 + i * 67}
            y="201"
            textAnchor="middle"
            className="fill-[#9da29b] font-mono text-[8px]"
          >
            {i * 25}%
          </text>
        </g>
      ))}
      <line
        x1="48"
        y1="186"
        x2="316"
        y2="30"
        stroke="#b9bcb4"
        strokeDasharray="4 4"
      />
      <path
        d="M 65 177.6 L 94 160.6 L 123 151.2 L 152 123 L 181 113.6 L 210 83.6 L 239 74.2 L 268 53.5 L 297 36.6"
        fill="none"
        stroke="#0f5f4f"
        strokeWidth="1.5"
      />
      {[
        [65, 177.6, 4],
        [94, 160.6, 5],
        [123, 151.2, 6],
        [152, 123, 7],
        [181, 113.6, 8],
        [210, 83.6, 8],
        [239, 74.2, 7],
        [268, 53.5, 6],
        [297, 36.6, 5],
      ].map(([cx, cy, r]) => (
        <circle
          key={cx}
          cx={cx}
          cy={cy}
          r={r}
          fill="#0f5f4f"
          fillOpacity=".78"
          stroke="#fbfaf6"
          strokeWidth="1.5"
        />
      ))}
      <text
        x="181"
        y="222"
        textAnchor="middle"
        className="fill-[#8b928b] font-mono text-[7px] tracking-[1.5px]"
      >
        PREDICTED CONFIDENCE
      </text>
    </svg>
  );
}

function StatStrip({ month }) {
  const metrics = [
    ["Detection recall", month.recall, `${month.alarms} false alarms / day`],
    ["Median detection", month.median, "From first failing request"],
    [
      "Culprit top-1",
      month.top1,
      `Top-3 ${month.top3} · avg rank ${month.rank}`,
    ],
    ["Calibration error", month.ece, "0 = perfect confidence"],
  ];
  return (
    <section
      aria-label="Evaluation summary"
      className="grid grid-cols-2 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#dedbd3] lg:grid-cols-4"
    >
      {metrics.map(([label, value, note], i) => (
        <div
          key={label}
          className={`min-h-[91px] border-[#e5e2da] bg-[#fbfaf6] px-4 py-3.5 ${i < 3 ? "border-r" : ""} ${i < 2 ? "border-b lg:border-b-0" : ""}`}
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

export default function EvaluationPage() {
  const [month, setMonth] = useState(months[0]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [view, setView] = useState("Charts");
  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration · Evaluation
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                presentation-ready
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              The numbers behind every recommendation.
            </h1>
            <p className="mt-2 max-w-[78ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Replayed incidents from staging fixtures, scored against ground
              truth. These figures describe how often OpsIntel detects a real
              regression, finds the right commit, and recovers safely — not how
              confident the interface looks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:pt-1">
            <div className="relative">
              <button
                onClick={() => setMenuOpen((value) => !value)}
                aria-expanded={menuOpen}
                className="inline-flex h-[33px] items-center gap-2 rounded-[4px] border border-[#dcd9d1] bg-[#fbfaf6] px-3 text-[10px] text-[#4e5850] transition-colors hover:bg-white"
              >
                <i className="ri-calendar-line text-[13px]" />
                {month.name}
                <i
                  className={`ri-arrow-down-s-line text-[13px] transition-transform ${menuOpen ? "rotate-180" : ""}`}
                />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-[38px] z-20 w-[210px] overflow-hidden rounded-[5px] border border-[#dedbd3] bg-[#fbfaf6] p-1 shadow-[0_12px_30px_-14px_rgba(12,18,16,.35)]">
                  {months.map((item) => (
                    <button
                      key={item.name}
                      onClick={() => {
                        setMonth(item);
                        setMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-[3px] px-2.5 py-2 text-left transition-colors hover:bg-[#f0eee8] ${item.name === month.name ? "text-[#0f5f4f]" : "text-[#566058]"}`}
                    >
                      <span>
                        <span className="block text-[10px]">{item.name}</span>
                        <span className="mt-0.5 block font-mono text-[8px] text-[#9aa098]">
                          {item.range}
                        </span>
                      </span>
                      {item.name === month.name && (
                        <i className="ri-check-line text-[13px]" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div
              role="group"
              aria-label="Evaluation view"
              className="flex h-[33px] items-center rounded-[4px] border border-[#dedbd3] bg-[#f2f0ea] p-[3px]"
            >
              {["Charts", "Table"].map((label) => (
                <button
                  key={label}
                  onClick={() => setView(label)}
                  aria-pressed={view === label}
                  className={`h-[25px] rounded-[3px] px-3 text-[10px] transition-colors ${view === label ? "bg-[#111713] text-[#f8f7f2] shadow-sm" : "text-[#727a72] hover:text-[#222a24]"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <StatStrip month={month} />
        {view === "Table" && (
          <Panel
            title="Benchmark runs"
            trailing={
              <Mono className="text-[#a1a59e]">
                {month.incidents} incidents · {month.repos} repositories
              </Mono>
            }
            className="mt-5"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[930px] border-collapse text-left">
                <thead>
                  <tr className="h-[30px] border-b border-[#dcd9d1]">
                    {[
                      "Month",
                      "Repos",
                      "Incidents",
                      "Recall",
                      "False alarms / day",
                      "Median detect",
                      "Top-1",
                      "Top-3",
                      "ECE",
                      "Rollback",
                      "Recovery",
                      "Passing PRs",
                    ].map((t) => (
                      <th
                        key={t}
                        className="px-3 font-mono text-[8px] font-normal uppercase tracking-[.1em] text-[#8c928c]"
                      >
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr
                      key={m.name}
                      className="h-[39px] border-b border-[#e5e2da] last:border-0"
                    >
                      <td className="whitespace-nowrap px-3 text-[10px] text-[#303a32]">
                        {m.name}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.repos}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.incidents}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#176454]">
                        {m.recall}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.alarms}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.median}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.top1}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.top3}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.ece}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.rollback}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.recovery}
                      </td>
                      <td className="px-3 font-mono text-[9px] text-[#687169]">
                        {m.pr}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-[#e5e2da] px-4 py-2.5 font-mono text-[8px] uppercase tracking-[.07em] text-[#989e97]">
              Recall counts incidents that opened without a human report · ECE
              is expected calibration error across 9 confidence bins
            </p>
          </Panel>
        )}
        <div
          className={`${view === "Table" ? "mt-5" : "mt-5"} grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]`}
        >
          <div className="flex min-w-0 flex-col gap-5">
            <Panel
              title="Detection quality"
              trailing={
                <Mono className="text-[8px] text-[#a1a59e]">
                  Hours to detect, trend
                </Mono>
              }
            >
              <DetectionChart />
              <div className="grid grid-cols-3 border-t border-[#e5e2da]">
                {[
                  ["Recall", month.recall],
                  ["False alarms", `${month.alarms}/day`],
                  ["Median", month.median],
                ].map(([k, v], i) => (
                  <div
                    key={k}
                    className={`px-3.5 py-2.5 ${i < 2 ? "border-r border-[#e5e2da]" : ""}`}
                  >
                    <Mono className="block text-[8px] text-[#9aa098]">{k}</Mono>
                    <p className="mt-1 font-mono text-[11px] tabular-nums text-[#28332b]">
                      {v}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel
              title="Culprit commit ranking"
              trailing={
                <Mono className="text-[8px] text-[#a1a59e]">
                  Against simpler methods
                </Mono>
              }
            >
              <div className="flex h-[30px] items-center justify-between border-b border-[#e8e5dd] px-4">
                <Mono className="text-[7px] text-[#a1a59e]">
                  Top-1 / Top-3 accuracy
                </Mono>
                <Mono className="text-[7px] text-[#a1a59e]">
                  N = {month.incidents} incidents
                </Mono>
              </div>
              <div className="px-4 py-1">
                {methods.map(([name, rank, one, three], i) => (
                  <div
                    key={name}
                    className="grid min-h-[48px] grid-cols-[minmax(145px,1fr)_minmax(100px,1.25fr)_46px] items-center gap-3 border-b border-[#ebe8e1] last:border-0"
                  >
                    <div className="min-w-0">
                      <p
                        className={`truncate text-[10px] ${i === 0 ? "font-medium text-[#26352b]" : "text-[#5d665f]"}`}
                      >
                        {name}
                      </p>
                      <Mono className="text-[7px] text-[#a3a79f]">
                        avg rank {i === 0 ? month.rank : rank}
                      </Mono>
                    </div>
                    <div className="space-y-1">
                      <div className="h-[4px] overflow-hidden rounded-full bg-[#e8e6de]">
                        <div
                          className="h-full rounded-full bg-[#0f5f4f] transition-[width] duration-500"
                          style={{ width: `${one}%` }}
                        />
                      </div>
                      <div className="h-[4px] overflow-hidden rounded-full bg-[#e8e6de]">
                        <div
                          className="h-full rounded-full bg-[#a9c8ba] transition-[width] duration-500"
                          style={{ width: `${three}%` }}
                        />
                      </div>
                    </div>
                    <span className="text-right font-mono text-[8px] tabular-nums text-[#6b746c]">
                      {one}% / {three}%
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex h-[32px] items-center justify-between border-t border-[#e5e2da] px-4">
                <div className="flex gap-3">
                  <Mono className="flex items-center gap-1 text-[7px] text-[#8c928c]">
                    <i className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f]" />
                    Top-1
                  </Mono>
                  <Mono className="flex items-center gap-1 text-[7px] text-[#8c928c]">
                    <i className="h-1.5 w-1.5 rounded-full bg-[#a9c8ba]" />
                    Top-3
                  </Mono>
                </div>
                <Mono className="text-[7px] text-[#a1a59e]">
                  Baselines run on the same trace set
                </Mono>
              </div>
            </Panel>

            <Panel
              title="Rollback under stress"
              trailing={
                <Mono className="text-[8px] text-[#a1a59e]">Replay suite</Mono>
              }
            >
              <div className="grid grid-cols-3 border-b border-[#e5e2da]">
                {[
                  ["Success rate", month.rollback],
                  ["Median recovery", "48s"],
                  ["Blocked by policy", "1 / 5"],
                ].map(([k, v], i) => (
                  <div
                    key={k}
                    className={`px-3.5 py-2.5 ${i < 2 ? "border-r border-[#e5e2da]" : ""}`}
                  >
                    <Mono className="block text-[7px] text-[#9aa098]">{k}</Mono>
                    <p className="mt-1 font-mono text-[12px] text-[#26352b]">
                      {v}
                    </p>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[650px] border-collapse text-left">
                  <thead>
                    <tr className="h-[27px] border-b border-[#e5e2da]">
                      {["Scenario", "Version path", "Result", "Recovery"].map(
                        (t) => (
                          <th
                            key={t}
                            className="px-3 font-mono text-[7px] font-normal uppercase tracking-[.1em] text-[#9aa098]"
                          >
                            {t}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rollbackRows.map(([name, repo, version, status, time]) => (
                      <tr
                        key={repo}
                        className="h-[43px] border-b border-[#e9e6df] last:border-0"
                      >
                        <td className="px-3">
                          <p className="whitespace-nowrap text-[9px] text-[#424c44]">
                            {name}
                          </p>
                          <Mono className="text-[7px] tracking-[.06em] text-[#a4a9a2]">
                            {repo}
                          </Mono>
                        </td>
                        <td className="whitespace-nowrap px-3 font-mono text-[8px] text-[#7b837c]">
                          {version}
                        </td>
                        <td className="px-3">
                          <span
                            className={`inline-flex items-center gap-1 whitespace-nowrap font-mono text-[7px] uppercase tracking-[.06em] ${status === "Blocked" ? "text-[#9a7432]" : "text-[#176454]"}`}
                          >
                            <i
                              className={`${status === "Blocked" ? "ri-forbid-2-line" : "ri-checkbox-circle-line"} text-[10px]`}
                            />
                            {status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 font-mono text-[8px] text-[#6b746c]">
                          {time}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-[#e5e2da] px-4 py-2.5 font-mono text-[7px] uppercase tracking-[.08em] text-[#9ba199]">
                4 of 5 replays recovered · the blocked case carried a database
                migration
              </p>
            </Panel>

            <Panel
              title="Fix pull requests"
              trailing={
                <Mono className="text-[8px] text-[#176454]">
                  Sandbox validated
                </Mono>
              }
            >
              <div className="border-b border-[#e5e2da] px-4 py-3">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[18px] text-[#17271e]">
                    {month.pr}
                  </span>
                  <span className="text-[10px] text-[#737c74]">
                    of faults got a test-passing PR
                  </span>
                </div>
                <div className="mt-2 h-[3px] overflow-hidden rounded-full bg-[#e6e4dc]">
                  <div
                    className="h-full rounded-full bg-[#0f5f4f] transition-[width] duration-500"
                    style={{ width: month.pr }}
                  />
                </div>
              </div>
              <ul>
                {pullRequests.map(([name, detail, status], i) => (
                  <li
                    key={name}
                    className="flex min-h-[42px] items-center justify-between gap-3 border-b border-[#e9e6df] px-4 py-2 last:border-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <i
                        className={`${status === "Passing" ? "ri-checkbox-circle-line text-[#43836e]" : "ri-skip-forward-line text-[#a5a89f]"} text-[12px]`}
                      />
                      <div className="min-w-0">
                        <p
                          className={`truncate text-[9px] ${status === "Skipped" ? "text-[#858b84]" : "text-[#414b43]"}`}
                        >
                          {name}
                        </p>
                        <Mono className="block truncate text-[7px] tracking-[.06em] text-[#a2a79f]">
                          {detail}
                        </Mono>
                      </div>
                    </div>
                    <Mono
                      className={`shrink-0 text-[7px] ${status === "Passing" ? "text-[#176454]" : "text-[#9b9c91]"}`}
                    >
                      {status}
                    </Mono>
                  </li>
                ))}
              </ul>
              <p className="border-t border-[#e5e2da] px-4 py-2.5 font-mono text-[7px] uppercase tracking-[.08em] text-[#9ba199]">
                5 of 6 samples · patches are proposed, never merged
              </p>
            </Panel>
          </div>

          <aside className="flex min-w-0 flex-col gap-5">
            <Panel
              title="Confidence calibration"
              trailing={
                <Mono className="text-[8px] text-[#a1a59e]">Reliability</Mono>
              }
            >
              <div className="px-2 pt-1">
                <CalibrationChart />
              </div>
              <div className="flex items-center justify-center gap-5 border-t border-[#e8e5dd] py-2">
                <Mono className="flex items-center gap-1.5 text-[7px] text-[#8b928b]">
                  <i className="h-[2px] w-3 bg-[#0f5f4f]" />
                  Observed
                </Mono>
                <Mono className="flex items-center gap-1.5 text-[7px] text-[#8b928b]">
                  <i className="w-3 border-t border-dashed border-[#aeb2aa]" />
                  Perfect calibration
                </Mono>
              </div>
              <p className="pb-2 text-center font-mono text-[7px] uppercase tracking-[.08em] text-[#a2a79f]">
                Point size = sample count
              </p>
              <div className="border-t border-[#e5e2da] px-4 py-3">
                <Mono className="text-[7px] text-[#9aa098]">
                  Expected calibration error
                </Mono>
                <p className="mt-1 font-mono text-[17px] text-[#1e2b22]">
                  {month.ece}
                </p>
                <p className="mt-2 text-[9px] leading-[1.65] text-[#727a72]">
                  A score of 82% meant the cause was correct 79% of the time in
                  this run. OpsIntel reports the lower, observed figure
                  alongside every recommendation.
                </p>
              </div>
            </Panel>

            <Panel
              title="Pipeline setup"
              trailing={
                <Mono className="text-[8px] text-[#a1a59e]">First pass</Mono>
              }
            >
              <div className="px-4 py-3">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[19px] text-[#17271e]">
                    {month.pipeline}
                  </span>
                  <span className="text-[9px] text-[#737c74]">
                    reached a green pipeline
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  {[
                    ["Green without edits", 78],
                    ["Green after one edit", 14],
                    ["Needs maintainer input", 8],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="grid grid-cols-[1fr_30px] items-center gap-3"
                    >
                      <span className="text-[8px] text-[#707971]">{label}</span>
                      <span className="text-right font-mono text-[8px] text-[#59645b]">
                        {value}
                      </span>
                      <div className="col-span-2 -mt-2 h-[3px] overflow-hidden rounded-full bg-[#e6e4dc]">
                        <div
                          className="h-full rounded-full bg-[#8eb6a4]"
                          style={{ width: `${value}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Panel>

            <Panel title="How to read this">
              <div className="px-4 py-3">
                <p className="text-[9px] leading-[1.7] text-[#687169]">
                  Confidence is not certainty. Every incident shows the evidence
                  behind its score, and no fix is merged or rolled back without
                  a human approval.
                </p>
                <p className="mt-3 border-t border-[#e7e4dc] pt-2.5 font-mono text-[7px] uppercase leading-[1.65] tracking-[.07em] text-[#9da29b]">
                  Simulated benchmark · {month.range} · {month.incidents}{" "}
                  incidents
                </p>
              </div>
            </Panel>
          </aside>
        </div>
      </div>
    </main>
  );
}
