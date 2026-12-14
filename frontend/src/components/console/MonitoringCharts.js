"use client";

import Link from "next/link";
import { useState } from "react";
import { EMPTY_VALUE, formatRelative, humanize, shortSha } from "@/lib/format";
import { deployMarkerLinks, formatTargetState } from "@/lib/monitoring";

const W = 640;
const H = 168;
const PAD = { left: 52, right: 14, top: 12, bottom: 24 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function formatClock(ms) {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** Index under a pointer on the SVG, given the chart's point count. */
function indexFromPointer(event, count) {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width === 0 || count < 2) return 0;
  const px = ((event.clientX - rect.left) * W) / rect.width;
  const raw = Math.round(((px - PAD.left) / PLOT_W) * (count - 1));
  return Math.min(count - 1, Math.max(0, raw));
}

function latestValue(values, format) {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (isNumber(values[i])) return format(values[i]);
  }
  return EMPTY_VALUE;
}

/**
 * Line chart on a fixed time grid. A null value breaks the line, so missing
 * data never looks like a zero. Deploy times draw as dashed guides.
 */
export function TimeSeriesChart({ title, values, times, format, color, markers = [], emptyMessage }) {
  const [hover, setHover] = useState(null);
  const hasData = values.some(isNumber);

  return (
    <section className="console-panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
        <h2 className="mono-label text-[#8a918b]">{title}</h2>
        <span className="mono text-[10px] text-[#5d6660]">latest {latestValue(values, format)}</span>
      </div>
      <div className="px-4 py-3">
        {!hasData ? (
          <p className="py-10 text-center text-[12px] text-[#5d6660]">{emptyMessage}</p>
        ) : (
          <ChartBody
            title={title}
            values={values}
            times={times}
            format={format}
            color={color}
            markers={markers}
            hover={hover}
            setHover={setHover}
          />
        )}
      </div>
    </section>
  );
}

function ChartBody({ title, values, times, format, color, markers, hover, setHover }) {
  const n = values.length;
  const t0 = times[0];
  const t1 = times[n - 1];
  const span = t1 - t0 || 1;
  const xAt = (t) => PAD.left + ((t - t0) / span) * PLOT_W;

  const max = Math.max(...values.filter(isNumber));
  const yMax = max > 0 ? max * 1.15 : 1;
  const yAt = (v) => PAD.top + (1 - v / yMax) * PLOT_H;
  const baseY = PAD.top + PLOT_H;

  let line = "";
  let penDown = false;
  values.forEach((v, i) => {
    if (!isNumber(v)) {
      penDown = false;
      return;
    }
    line += `${penDown ? "L" : "M"}${xAt(times[i]).toFixed(1)},${yAt(v).toFixed(1)}`;
    penDown = true;
  });

  const yTicks = [0, yMax / 2, yMax];
  const xTickIndexes = [0, Math.floor((n - 1) / 2), n - 1];
  const inRangeMarkers = markers.filter((m) => m.t >= t0 && m.t <= t1);

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={`${title} over time`}
        onMouseMove={(event) => setHover(indexFromPointer(event, n))}
        onMouseLeave={() => setHover(null)}
      >
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={W - PAD.right} y1={yAt(tick)} y2={yAt(tick)} stroke="#e6e2d8" strokeDasharray="2 4" />
            <text x={PAD.left - 8} y={yAt(tick)} dy="0.35em" textAnchor="end" fontSize="9" fill="#8a918b" className="mono">
              {format(tick)}
            </text>
          </g>
        ))}
        {xTickIndexes.map((i) => (
          <text key={i} x={xAt(times[i])} y={baseY + 14} textAnchor="middle" fontSize="9" fill="#8a918b" className="mono">
            {formatClock(times[i])}
          </text>
        ))}
        {inRangeMarkers.map((marker) => (
          <line
            key={marker.key}
            x1={xAt(marker.t)}
            x2={xAt(marker.t)}
            y1={PAD.top}
            y2={baseY}
            stroke="#8b5333"
            strokeDasharray="3 3"
            strokeWidth="1"
          />
        ))}
        <path d={line} fill="none" stroke={color} strokeWidth="1.5" />
        {values.map((v, i) =>
          isNumber(v) ? <circle key={i} cx={xAt(times[i])} cy={yAt(v)} r="1.6" fill={color} /> : null,
        )}
        {hover !== null && (
          <>
            <line x1={xAt(times[hover])} x2={xAt(times[hover])} y1={PAD.top} y2={baseY} stroke="#c4c8c2" />
            {isNumber(values[hover]) && (
              <circle cx={xAt(times[hover])} cy={yAt(values[hover])} r="3" fill="#fff" stroke={color} strokeWidth="1.4" />
            )}
          </>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-0 whitespace-nowrap rounded-[4px] border border-[#243029] bg-[#0c1210] px-2 py-[5px] text-[11px] text-[#e7e5dd]"
          style={{
            left: `${(xAt(times[hover]) / W) * 100}%`,
            transform: xAt(times[hover]) > W * 0.65 ? "translateX(-105%)" : "translateX(8px)",
          }}
        >
          <span className="mono text-[#a8ada7]">{formatClock(times[hover])}</span>{" "}
          {isNumber(values[hover]) ? format(values[hover]) : "no data"}
        </div>
      )}
    </div>
  );
}

/** One cell per point: green when the scrape target was up, red when down, grey when there is no sample. */
export function TargetStatusStrip({ times, values }) {
  const [hover, setHover] = useState(null);
  const n = values.length;
  const hasData = values.some((v) => v === 0 || v === 1);
  const cellW = PLOT_W / n;

  return (
    <section className="console-panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
        <h2 className="mono-label text-[#8a918b]">scrape target</h2>
        <span className="mono text-[10px] text-[#5d6660]">
          {hasData ? formatTargetState(values[n - 1]) : EMPTY_VALUE}
        </span>
      </div>
      <div className="px-4 py-3">
        {!hasData ? (
          <p className="py-6 text-center text-[12px] text-[#5d6660]">No target samples in this range.</p>
        ) : (
          <div className="relative">
            <svg
              viewBox={`0 0 ${W} 28`}
              className="block w-full"
              role="img"
              aria-label="Scrape target up or down over time"
              onMouseMove={(event) => setHover(indexFromPointer(event, n))}
              onMouseLeave={() => setHover(null)}
            >
              {values.map((v, i) => (
                <rect
                  key={i}
                  x={PAD.left + i * cellW}
                  y={4}
                  width={Math.max(1, cellW - 1)}
                  height={20}
                  rx={1}
                  fill={v === 1 ? "#0f5f4f" : v === 0 ? "#c1441d" : "#d8d6cf"}
                />
              ))}
            </svg>
            <div className="mono mt-1 flex justify-between pl-[52px] text-[9px] text-[#8a918b]">
              <span>{formatClock(times[0])}</span>
              <span>{formatClock(times[n - 1])}</span>
            </div>
            {hover !== null && (
              <div
                className="pointer-events-none absolute top-0 whitespace-nowrap rounded-[4px] border border-[#243029] bg-[#0c1210] px-2 py-[5px] text-[11px] text-[#e7e5dd]"
                style={{ left: `${((PAD.left + hover * cellW) / W) * 100}%`, transform: "translateX(8px)" }}
              >
                <span className="mono text-[#a8ada7]">{formatClock(times[hover])}</span>{" "}
                {values[hover] === null ? "no data" : formatTargetState(values[hover])}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function MarkerDetail({ projectId, marker, positionPct }) {
  const links = deployMarkerLinks(projectId, marker);
  const alignRight = positionPct > 70;
  return (
    <div
      role="tooltip"
      className={`absolute top-7 z-20 w-[260px] rounded-[5px] border border-[#243029] bg-[#0c1210] p-3 text-[11px] leading-[1.5] text-[#e7e5dd] shadow-xl ${alignRight ? "right-0" : "left-0"}`}
    >
      <p className="mono text-[#a8ada7]">
        {marker.kind === "ROLLBACK" ? "Rollback" : "Deploy"} Â· {formatRelative(marker.at)}
      </p>
      <p className="mono mt-1">Release {shortSha(marker.sha)}</p>
      <p className="mt-0.5">Environment: {marker.environment || "not recorded"}</p>
      <p className="mt-0.5">Status: {humanize(marker.status)}</p>
      <p className="mt-0.5">{marker.hasMigration ? "Includes a database migration" : "No database migration"}</p>
      <div className="mt-2 flex flex-wrap gap-3 border-t border-[#243029] pt-2">
        <Link href={links.releaseHref} className="text-[#7fc2ae] hover:underline">
          Open deployments
        </Link>
        {links.incidentHref && (
          <Link href={links.incidentHref} className="text-[#7fc2ae] hover:underline">
            Open linked incident
          </Link>
        )}
      </div>
    </div>
  );
}

/** Deploy markers on the time axis. Hover or focus shows the release. Click opens the deployments tab. */
export function DeployTrack({ projectId, markers, times }) {
  const [activeKey, setActiveKey] = useState(null);
  if (times.length === 0) return null;

  const t0 = times[0];
  const t1 = times[times.length - 1];
  const span = t1 - t0 || 1;
  const placed = markers
    .map((marker) => ({ marker, t: Date.parse(marker.at) }))
    .filter(({ t }) => Number.isFinite(t) && t >= t0 && t <= t1)
    .map(({ marker, t }) => ({ marker, pct: ((t - t0) / span) * 100, key: marker.id }));

  return (
    <section className="console-panel overflow-visible">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
        <h2 className="mono-label text-[#8a918b]">deploys</h2>
        <span className="mono text-[10px] text-[#5d6660]">{placed.length} in range</span>
      </div>
      <div className="px-4 py-4">
        {placed.length === 0 ? (
          <p className="text-center text-[12px] text-[#5d6660]">No deploys in this range.</p>
        ) : (
          <div className="relative h-9 pl-[52px] pr-[14px]">
            <div className="absolute left-[52px] right-[14px] top-1/2 h-px bg-[#d8d6cf]" />
            {placed.map(({ marker, pct, key }) => (
              <div
                key={key}
                className="absolute top-0 -translate-x-1/2"
                style={{ left: `calc(52px + (100% - 66px) * ${pct / 100})` }}
                onMouseEnter={() => setActiveKey(key)}
                onMouseLeave={() => setActiveKey(null)}
                onFocus={() => setActiveKey(key)}
                onBlur={() => setActiveKey(null)}
              >
                <Link
                  href={deployMarkerLinks(projectId, marker).releaseHref}
                  aria-label={`Deploy ${shortSha(marker.sha)} at ${formatRelative(marker.at)}`}
                  className={`block h-4 w-4 rotate-45 border ${marker.kind === "ROLLBACK" ? "border-[#8b5333] bg-[#f4e2d6]" : "border-[#0f5f4f] bg-[#e6f0eb]"} hover:scale-110`}
                />
                {activeKey === key && <MarkerDetail projectId={projectId} marker={marker} positionPct={pct} />}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
