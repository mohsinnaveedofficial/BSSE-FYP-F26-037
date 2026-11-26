const tags = {
  warn: "border-[#4a2a1d] bg-[#251510] text-[#e89372]",
  good: "border-[#1d3f37] bg-[#10231e] text-[#63b39c]",
  neutral: "border-[#26332d] bg-[#141d19] text-[#a7b3ac]",
};

const timeline = [
  ["14:01:58", "actions", "neutral", "deploy checkout-api@2.14.0 promoted to prod"],
  ["14:02:11", "prometheus", "warn", "p95 latency 1.9s · SLO breach on /pay"],
  ["14:02:14", "loki", "warn", "redis: dial timeout after 3 retries (1,204)"],
  ["14:02:26", "github", "good", "a91f2c4 retry ceiling removed in cache client"],
  ["14:02:31", "flag", "neutral", "checkout.retry_backoff enabled for 12% cohort"],
  ["14:02:44", "traces", "warn", "slow span: cache.get → 1,742ms in payment path"],
];

export function TimelineCard() {
  return (
    <div className="overflow-hidden rounded-lg border border-[#22302b] bg-[#0e1613]">
      <div className="flex items-center justify-between border-b border-[#1e2a25] px-4 py-2.5">
        <span className="mono text-[10.5px] tracking-[0.1em] text-[#8b9890]">merged timeline · 26 Feb 14:01 → 14:03</span>
        <span className="mono text-[10px] text-[#6f7c74]">6 sources</span>
      </div>
      <ul className="divide-y divide-[#18231f]">
        {timeline.map(([time, tag, tone, text]) => (
          <li key={time} className="flex items-start gap-3 px-4 py-2.5">
            <span className="mono mt-0.5 w-[52px] shrink-0 text-[10px] text-[#6f7c74]">{time}</span>
            <span className={`mono mt-0.5 shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] ${tags[tone]}`}>
              {tag}
            </span>
            <span className="mono min-w-0 flex-1 truncate text-[10.5px] leading-[1.6] text-[#c6d1c9]">{text}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 border-t border-[#1e2a25] bg-[#0b1210] px-4 py-2.5">
        <i className="ri-sparkling-line text-[12px] text-[#63b39c]" />
        <p className="mono text-[10px] text-[#8b9890]">agent note: first anomaly precedes the latency alert by 13s</p>
      </div>
    </div>
  );
}

const diff = [
  ["54", "bg-[#1a1512]", "text-[#d98c72]", "- if (attempt >= MAX_RETRIES) return reject(err);"],
  ["54", "bg-[#10201b]", "text-[#7fc9b2]", "+ await backoff(attempt);"],
  ["55", "bg-[#10201b]", "text-[#7fc9b2]", "+ if (attempt >= MAX_RETRIES) return reject(err);"],
];

const reasons = [
  "Unbounded retries stack during connection loss, exhausting the pool.",
  "Payment path waits on cache.get; saturation turns into 1.7s spans.",
  "Explains 1,204 redis timeouts and the p95 breach — no other cause found.",
];

export function RootCauseCard() {
  return (
    <div className="overflow-hidden rounded-lg border border-[#22302b] bg-[#0e1613]">
      <div className="flex items-center justify-between border-b border-[#1e2a25] px-4 py-2.5">
        <span className="mono text-[10.5px] tracking-[0.1em] text-[#8b9890]">root cause · src/cache/redisClient.ts</span>
        <span className="mono rounded-[3px] border border-[#1d3f37] bg-[#10231e] px-1.5 py-0.5 text-[9px] text-[#63b39c]">92% confidence</span>
      </div>
      <div className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mono rounded-[3px] border border-[#26332d] bg-[#141d19] px-1.5 py-0.5 text-[9.5px] text-[#a7b3ac]">a91f2c4</span>
          <span className="mono text-[10px] text-[#8b9890]">chore: simplify redis retry handling · @dana-k</span>
          <span className="mono text-[10px] text-[#6f7c74]">deployed 13s before alert</span>
        </div>
        <div className="mono mt-3 overflow-hidden rounded border border-[#1e2a25] text-[10.5px] leading-[1.9]">
          {diff.map(([n, bg, color, text], i) => (
            <div key={i} className={`flex ${bg}`}>
              <span className="w-9 shrink-0 border-r border-[#1e2a25] py-1 text-center text-[#6f7c74]">{n}</span>
              <span className={`px-3 py-1 ${color}`}>{text}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 space-y-1.5">
          {reasons.map((r) => (
            <div key={r} className="flex gap-2">
              <i className="ri-corner-down-right-line mt-1 text-[11px] text-[#4f6159]" />
              <p className="text-[11px] leading-[1.65] text-[#a7b3ac]">{r}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-[#1e2a25] bg-[#0b1210] px-4 py-2.5">
        <span className="mono text-[10px] text-[#6f7c74]">evidence: 14 logs · 3 traces · 1 diff</span>
        <span className="mono text-[10px] text-[#63b39c]">open patch →</span>
      </div>
    </div>
  );
}

const checks = [
  ["unit · cache retry budget", "passed", true],
  ["integration · payment path", "passed", true],
  ["staging replay · 26 Feb trace", "passed", true],
  ["policy · prod write requires approver", "gated", false],
];

export function FixCard() {
  return (
    <div className="overflow-hidden rounded-lg border border-[#22302b] bg-[#0e1613]">
      <div className="flex items-center justify-between border-b border-[#1e2a25] px-4 py-2.5">
        <span className="mono text-[10.5px] tracking-[0.1em] text-[#8b9890]">opsintel/fix/redis-retry-ceiling → main</span>
        <span className="mono rounded-[3px] border border-[#4a3a1d] bg-[#221c10] px-1.5 py-0.5 text-[9px] text-[#d9b06b]">awaiting approval</span>
      </div>
      <div className="px-4 py-3">
        <p className="text-[12px] leading-[1.6] text-[#c6d1c9]">
          Restore the retry ceiling and add bounded exponential backoff to the Redis client. Rollback target:{" "}
          <span className="mono text-[11px]">checkout-api@2.13.4</span>
        </p>
        <ul className="mt-3 divide-y divide-[#18231f] rounded border border-[#1e2a25]">
          {checks.map(([name, status, ok]) => (
            <li key={name} className="flex items-center justify-between px-3 py-2">
              <span className="mono text-[10.5px] text-[#a7b3ac]">{name}</span>
              <span className="flex items-center gap-1.5">
                <i className={ok ? "ri-checkbox-circle-fill text-[#63b39c] text-[11px]" : "ri-lock-line text-[#d9b06b] text-[11px]"} />
                <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#6f7c74]">{status}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 rounded border border-[#1d3f37] bg-[#0f1c18] p-3">
          <p className="mono text-[9.5px] uppercase tracking-[0.12em] text-[#63b39c]">approval chain</p>
          <p className="mt-1.5 text-[11px] leading-[1.6] text-[#a7b3ac]">
            Requested by OpsIntel · requires 1 reviewer from the checkout service owners. Approval expires in 30 minutes.
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-[#1e2a25] bg-[#0b1210] px-4 py-2.5">
        <span className="mono text-[10px] text-[#6f7c74]">2 files · +18 −4</span>
        <div className="flex gap-2">
          <span className="mono rounded-[3px] border border-[#26332d] px-2 py-0.5 text-[10px] text-[#a7b3ac]">Hold</span>
          <span className="mono rounded-[3px] bg-[#0f5f4f] px-2 py-0.5 text-[10px] text-[#e9f4ef]">Approve write</span>
        </div>
      </div>
    </div>
  );
}