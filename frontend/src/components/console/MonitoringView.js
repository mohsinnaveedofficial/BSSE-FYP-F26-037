"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  SERVICES,
  RANGES,
  SLO,
  STATS,
  CHARTS,
  LOGS,
  LOG_TOTAL,
  RANGE_X_TICKS,
  CHART_DOMAINS,
  SERVICE_METRICS,
  SERVICE_LOGS,
} from "./monitoringData";

const CH = { h: 124, left: 26, right: 2, top: 6, bottom: 30 };

function monotonePath(pts) {
  const n = pts.length;
  if (n < 2) return "";
  const sign = (v) => (v < 0 ? -1 : 1);
  const slope3 = (a, b, c) => {
    const h0 = b[0] - a[0];
    const h1 = c[0] - b[0];
    const s0 = (b[1] - a[1]) / (h0 || (h1 < 0 ? -0 : 0));
    const s1 = (c[1] - b[1]) / (h1 || (h0 < 0 ? -0 : 0));
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  };
  const slope2 = (a, b, t) => {
    const h = b[0] - a[0];
    return h ? (3 * (b[1] - a[1]) / h - t) / 2 : t;
  };
  const t = new Array(n);
  for (let i = 1; i < n - 1; i++) t[i] = slope3(pts[i - 1], pts[i], pts[i + 1]);
  t[0] = slope2(pts[0], pts[1], t[1]);
  t[n - 1] = slope2(pts[n - 2], pts[n - 1], t[n - 2]);

  const f = (v) => +v.toFixed(3);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const dx = (x1 - x0) / 3;
    d += `C${f(x0 + dx)},${f(y0 + dx * t[i])},${f(x1 - dx)},${f(y1 - dx * t[i + 1])},${f(x1)},${f(y1)}`;
  }
  return d;
}

export function MetricChart({ chart }) {
  const wrapRef = useRef(null);
  const [w, setW] = useState(463);
  const [hover, setHover] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const read = () => setW(Math.max(160, Math.round(el.getBoundingClientRect().width)));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { data, domain, yTicks, gridAt, color, unit, id, xTicks } = chart;
  const [lo, hi] = domain;
  const plotW = w - CH.left - CH.right;
  const plotH = CH.h - CH.top - CH.bottom;
  const xAt = (i) => CH.left + (i * plotW) / (data.length - 1);
  const yAt = (v) => CH.top + ((hi - v) / (hi - lo)) * plotH;
  const baseY = CH.top + plotH;

  const pts = useMemo(
    () => data.map((v, i) => [CH.left + (i * (w - CH.left - CH.right)) / (data.length - 1), yAt(v)]),
    [data, w, lo, hi]
  );
  const line = useMemo(() => monotonePath(pts), [pts]);
  const area = `${line}L${pts[pts.length - 1][0]},${baseY}L${pts[0][0]},${baseY}Z`;

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round(((px - CH.left) / plotW) * (data.length - 1));
    setHover(i < 0 || i > data.length - 1 ? null : i);
  };

  const gid = `mon-grad-${id}`;
  const clipId = `mon-clip-${id}`;
  const tipLeft = hover !== null ? xAt(hover) : 0;
  const flip = tipLeft > w * 0.65;

  return (
    <div ref={wrapRef} className="relative w-full" style={{ height: CH.h }}>
      <svg
        width="100%"
        height={CH.h}
        viewBox={`0 0 ${w} ${CH.h}`}
        className="block"
        role="img"
        aria-label={`${chart.title} chart`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.16" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
          <clipPath id={clipId}>
            <rect
              x={CH.left}
              y={0}
              height={CH.h}
              style={{ width: ready ? plotW + CH.right + 2 : 0, transition: "width 1500ms ease" }}
            />
          </clipPath>
        </defs>

        {gridAt.map((g) => (
          <line
            key={g}
            x1={CH.left}
            x2={w - CH.right}
            y1={yAt(g)}
            y2={yAt(g)}
            stroke="#e6e2d8"
            strokeDasharray="2 4"
          />
        ))}

        {Object.entries(xTicks).map(([i, label]) => (
          <text
            key={i}
            x={xAt(+i)}
            y={baseY + 8}
            dy="0.71em"
            textAnchor="middle"
            fontSize="9"
            fill="#a0a6a0"
            style={{ fontFamily: "var(--font-geist-mono)" }}
          >
            {label}
          </text>
        ))}

        {yTicks.map((tk) => (
          <text
            key={tk}
            x={CH.left - 8}
            y={yAt(tk)}
            dy="0.355em"
            textAnchor="end"
            fontSize="9"
            fill="#a0a6a0"
            style={{ fontFamily: "var(--font-geist-mono)" }}
          >
            {tk}
          </text>
        ))}

        <g clipPath={`url(#${clipId})`}>
          <path d={area} fill={`url(#${gid})`} fillOpacity="0.6" stroke="none" />
          <path d={line} fill="none" stroke={color} strokeWidth="1.4" />
        </g>

        {hover !== null && (
          <>
            <line x1={xAt(hover)} x2={xAt(hover)} y1={CH.top} y2={baseY} stroke="#c4c8c2" />
            <circle cx={xAt(hover)} cy={pts[hover][1]} r="3" fill="#fff" stroke={color} strokeWidth="1.4" />
          </>
        )}
      </svg>

      {hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-[4px] border border-[#243029] bg-[#0c1210] px-2 py-[5px] text-[11px] text-[#e7e5dd]"
          style={{
            fontFamily: "var(--font-geist-mono)",
            left: flip ? undefined : tipLeft + 12,
            right: flip ? w - tipLeft + 12 : undefined,
          }}
        >
          {data[hover].toFixed(1)} {unit}
        </div>
      )}
    </div>
  );
}

function Sparkline({ stat }) {
  const { spark, color, cy } = stat;
  const points = spark.map((y, i) => `${((i * 54) / (spark.length - 1)).toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg width="54" height="18" viewBox="0 0 54 18" aria-hidden="true" className="overflow-visible">
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.25"
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity="0.85"
      />
      <circle cx="54" cy={cy} r="1.8" fill={color} />
    </svg>
  );
}

function getServiceCharts(service, range) {
  const domains = CHART_DOMAINS[service]?.[range] || CHART_DOMAINS["checkout-api"]["24h"];
  const xTicks = RANGE_X_TICKS[range];

  return CHARTS.map((chart, index) => {
    const [min, max, step] = domains[index];
    const yTicks = Array.from({ length: 5 }, (_, tick) => min + step * tick);
    const sourceMin = Math.min(...chart.data);
    const sourceMax = Math.max(...chart.data);
    const data =
      service === "checkout-api"
        ? chart.data
        : chart.data.map((value) => {
            const normalized = (value - sourceMin) / (sourceMax - sourceMin);
            return min + (max - min) * (0.12 + normalized * 0.76);
          });

    return {
      ...chart,
      data,
      domain: [min, max],
      yTicks,
      gridAt: [yTicks[0], yTicks[2], yTicks[4]],
      xTicks,
    };
  });
}

export default function MonitoringView() {
  const [service, setService] = useState("checkout-api");
  const [range, setRange] = useState("24h");
  const [level, setLevel] = useState("all");
  const [grep, setGrep] = useState("");
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState("");

  const current = SERVICES.find((s) => s.name === service) || SERVICES[0];
  const currentMetrics = SERVICE_METRICS[service] || SERVICE_METRICS["checkout-api"];
  const charts = useMemo(() => getServiceCharts(service, range), [service, range]);

  const logs = useMemo(() => {
    const q = grep.trim().toLowerCase();
    return (SERVICE_LOGS[service] || LOGS).filter((l) => {
      if (level === "warn" && l.level !== "warn") return false;
      if (level === "error" && l.level !== "error") return false;
      if (q && !`${l.svc} ${l.msg}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [service, level, grep]);

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">monitoring · production</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">prometheus + loki · demo data</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              The signal behind the story.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Metrics, SLO burn and raw logs resolved to services you own. Pick a service to narrow every panel below.
            </p>
          </div>

          <div className="flex flex-none flex-wrap items-center gap-2">
            <div className="tb-seg" role="group" aria-label="Time range">
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={range === r}
                  data-on={range === r}
                  onClick={() => setRange(r)}
                  className="cursor-pointer"
                >
                  {r}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setNotice(`SLO editor opened for ${service}. Threshold changes are simulated and won't be saved in this preview.`)
              }
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-equalizer-line text-[13px]" />
              Adjust SLO
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        {notice && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c]">
            <i className="ri-information-line mt-0.5 text-[14px]" />
            <p className="min-w-0 flex-1">{notice}</p>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="cursor-pointer text-[#52776a] hover:text-[#0c1210]">
              <i className="ri-close-line text-[15px]" />
            </button>
          </div>
        )}
        <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside>
            <p className="mono-label mb-2 text-[#8a918b]">services</p>
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
              {SERVICES.map((s) => {
                const on = s.name === service;
                return (
                  <button
                    key={s.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setService(s.name)}
                    className={`flex flex-none cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 text-left transition-colors lg:w-full ${
                      on ? "bg-[#0c1210] text-[#f4f2ec]" : "text-[#4c544f] hover:bg-white"
                    }`}
                  >
                    <span
                      className="dotm"
                      style={{ backgroundColor: s.tone === "bad" ? "#c1441d" : "#0f5f4f" }}
                    />
                    <span className="mono min-w-0 flex-1 truncate text-[11px]">{s.name}</span>
                    <span className={`mono text-[9px] ${on ? "text-[#9aa49e]" : "text-[#a8ada7]"}`}>{s.score}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 hidden rounded-[5px] border border-[var(--line)] bg-[#fbf9f4] p-3 lg:block">
              <p className="mono-label text-[#8a918b]">slo status</p>
              <div className="mt-2 flex items-end justify-between">
                <span className="text-[19px] font-medium leading-none text-[#0c1210]">{SLO.value}</span>
                <span className="mono text-[9.5px]" style={{ color: current.tone === "bad" ? "#c1441d" : "#0f5f4f" }}>
                  burn {currentMetrics.errorBudget.sloBurn}
                </span>
              </div>
              <div className="bar-track mt-2 block w-full">
                <div className="bar-fill" style={{ width: `${current.score}%`, backgroundColor: current.tone === "bad" ? "#c1441d" : "#0f5f4f" }} />
              </div>
              <p className="mono mt-2 text-[9px] uppercase leading-relaxed tracking-[0.08em] text-[#a8ada7]">
                {SLO.target}
              </p>
            </div>
          </aside>

          <div className="min-w-0">
            <div className="stat-strip mt-0 grid-cols-2 xl:grid-cols-4">
              {STATS.map((stat, index) => {
                const [value, sub, subTone] = currentMetrics.stats[index];
                const color = index === 0 && currentMetrics.tone === "bad" ? "#c1441d" : "#0f5f4f";
                const displayedStat = { ...stat, value, sub, subTone, color };
                return (
                  <div key={stat.label} className="stat-cell">
                    <p className="mono text-[9px] uppercase tracking-[0.14em] text-[#8a918b]">{stat.label}</p>
                    <p className="mt-1.5 text-[19px] font-medium leading-none tracking-[-0.02em] text-[#0c1210]">
                      {value}
                    </p>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <span className="mono text-[9px] tracking-[0.03em]" style={{ color: subTone === "bad" ? "#c1441d" : "#8a918b" }}>
                        {sub}
                      </span>
                      <span className="hidden sm:block">
                        <Sparkline stat={displayedStat} />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid gap-5 xl:grid-cols-2">
              {charts.map((c) => (
                <section key={c.id} className="console-panel">
                  <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                    <span className="mono-label text-[#8a918b]">{c.title}</span>
                    <span className="mono text-[9.5px] text-[#8a918b]">
                      {c.unit} · {range}
                    </span>
                  </div>
                  <div className="px-2 py-2">
                    <MetricChart chart={c} />
                  </div>
                </section>
              ))}
            </div>

            <section className="console-panel mt-5">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
                <span className="mono-label text-[#8a918b]">error budget</span>
                <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">{service}</span>
              </div>
              <div className="grid gap-4 px-4 py-3.5 sm:grid-cols-3">
                <div>
                  <p className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">budget consumed</p>
                  <p className="mt-1 text-[14px] font-medium text-[#0c1210]">{currentMetrics.errorBudget.consumed}</p>
                </div>
                <div>
                  <p className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">burn rate</p>
                  <p className="mt-1 text-[14px] font-medium text-[#0c1210]">{currentMetrics.errorBudget.burnRate}</p>
                </div>
                <div>
                  <p className="mono text-[9px] uppercase tracking-[0.12em] text-[#a8ada7]">fast burn alerts</p>
                  <p className="mt-1 text-[14px] font-medium text-[#0c1210]">{currentMetrics.errorBudget.fastBurn}</p>
                </div>
              </div>
              <div className="px-4 pb-3.5">
                <div className="bar-track block h-[5px] w-full">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${currentMetrics.errorBudget.consumedPct}%`,
                      backgroundColor: currentMetrics.tone === "bad" ? "#c1441d" : "#0f5f4f",
                    }}
                  />
                </div>
              </div>
            </section>

            <div className="mt-5">
              <section className="console-panel overflow-hidden">
                <div className="flex flex-col gap-2.5 border-b border-[var(--line)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <span className="mono-label text-[#8a918b]">log stream</span>
                    <span
                      className={`mono flex items-center gap-1.5 text-[9px] uppercase tracking-[0.1em] ${
                        paused ? "text-[#8a918b]" : "text-[#0f5f4f]"
                      }`}
                    >
                      <span className={`dotm ${paused ? "bg-[#a8ada7]" : "bg-[#0f5f4f] pulse-dot"}`} />
                      {paused ? "paused" : "streaming"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="tb-seg" role="group" aria-label="Log level">
                      {["all", "warn", "error"].map((l) => (
                        <button
                          key={l}
                          type="button"
                          aria-pressed={level === l}
                          data-on={level === l}
                          onClick={() => setLevel(l)}
                          className="cursor-pointer"
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                    <div className="relative w-[150px]">
                      <i className="ri-search-line pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[12px] text-[#a0a6a0]" />
                      <input
                        placeholder="grep"
                        aria-label="Filter log lines"
                        value={grep}
                        onChange={(e) => setGrep(e.target.value)}
                        className="field-input h-7 w-full rounded-[4px] pl-7 pr-2 text-[11px]"
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={paused ? "Resume stream" : "Pause stream"}
                      onClick={() => setPaused((p) => !p)}
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] border border-[var(--line-strong)] text-[#5d6660] transition-colors hover:bg-white hover:text-[#0c1210]"
                    >
                      <i className={`${paused ? "ri-play-line" : "ri-pause-line"} text-[12px]`} />
                    </button>
                  </div>
                </div>

                <div className="max-h-[300px] overflow-y-auto">
                  {logs.length > 0 ? (
                    logs.map((l, i) => (
                      <div key={`${l.t}-${i}`} className="log-row">
                        <span className="text-[#a8ada7]">{l.t}</span>
                        <span className={`lvl-${l.level} uppercase`}>{l.level}</span>
                        <span className="min-w-0 text-[#3c443f]">
                          <span className="mr-2 text-[#8a918b]">{l.svc}</span>
                          {l.msg}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center justify-center gap-2 px-4 py-8 text-[11px] text-[#8a918b]">
                      <span>No log lines match this filter.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setLevel("all");
                          setGrep("");
                        }}
                        className="cursor-pointer underline underline-offset-2 hover:text-[#0c1210]"
                      >
                        reset filters
                      </button>
                    </div>
                  )}
                </div>

                <div className="mono flex items-center justify-between border-t border-[var(--line)] px-3 py-1.5 text-[8.5px] uppercase tracking-[0.1em] text-[#a8ada7]">
                  <span>
                    {logs.length} of {LOG_TOTAL} lines
                  </span>
                  <span>demo log stream · not connected to Loki</span>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}