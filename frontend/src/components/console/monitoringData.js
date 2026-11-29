// Chart + sparkline data recovered from the reference Monitoring HTML (checkout-api · production · 24h).
// Chart series are 40 points; sparkline arrays are the y-coordinates (0–18 box, 54px wide) used by the reference.

export const SERVICES = [
  { name: "checkout-api", score: 91, tone: "bad" },
  { name: "storefront-web", score: 99, tone: "ok" },
  { name: "payments-worker", score: 72, tone: "bad" },
  { name: "search-indexer", score: 96, tone: "ok" },
  { name: "notify-gateway", score: 98, tone: "ok" },
  { name: "internal-admin", score: 95, tone: "ok" },
];

export const RANGES = ["15m", "1h", "24h"];

export const SLO = {
  value: "99.90%",
  burn: "4.1×",
  target: "target 99.90 · 30d window",
};

export const ERROR_BUDGET = {
  consumed: "12%",
  consumedPct: 12,
  burnRate: "4.1× baseline",
  fastBurn: "none",
};

export const STATS = [
  { label: "latency p95", value: "0.70s", sub: "+608%", subTone: "bad", color: "#c1441d", spark: [2.6, 2.5, 3.9, 5.6, 6.6, 6.8, 7.1, 8.4, 11.0, 14.2, 16.5, 16.5, 14.2, 10.6, 7.4, 5.6, 5.3, 5.6, 5.5, 4.5, 3.5, 3.6, 5.7, 9.4, 13.3, 15.8, 16.0, 14.3, 11.9, 10.1, 9.3, 9.1, 8.3, 6.3, 3.6, 1.6, 1.5, 3.8, 7.5, 11.2], cy: 11.229567307692307 },
  { label: "error rate", value: "0.13%", sub: "within budget", subTone: "mute", color: "#0f5f4f", spark: [6.8, 7.0, 8.3, 11.0, 14.2, 16.5, 16.5, 14.2, 10.6, 7.3, 5.6, 5.3, 5.6, 5.5, 4.6, 3.5, 3.6, 5.7, 9.4, 13.3, 15.8, 16.0, 14.3, 11.9, 10.1, 9.3, 9.0, 8.2, 6.3, 3.6, 1.6, 1.5, 3.7, 7.5, 11.2, 13.4, 13.7, 13.0, 12.3, 12.3], cy: 12.342391304347826 },
  { label: "throughput", value: "1196.5", sub: "req/s", subTone: "mute", color: "#0f5f4f", spark: [3.9, 5.6, 6.6, 6.8, 7.1, 8.4, 11.0, 14.2, 16.5, 16.5, 14.2, 10.6, 7.4, 5.6, 5.3, 5.6, 5.5, 4.6, 3.5, 3.6, 5.7, 9.4, 13.3, 15.8, 16.0, 14.3, 11.9, 10.1, 9.3, 9.1, 8.3, 6.3, 3.6, 1.6, 1.5, 3.8, 7.5, 11.2, 13.4, 13.8], cy: 13.757356170399646 },
  { label: "saturation", value: "48%", sub: "cpu limit 2 vCPU", subTone: "mute", color: "#0f5f4f", spark: [14.2, 16.5, 16.5, 14.2, 10.6, 7.4, 5.5, 5.3, 5.6, 5.5, 4.5, 3.5, 3.6, 5.7, 9.4, 13.3, 15.8, 16.0, 14.3, 11.9, 10.1, 9.3, 9.1, 8.2, 6.3, 3.6, 1.6, 1.5, 3.7, 7.5, 11.2, 13.4, 13.7, 13.0, 12.3, 12.4, 12.9, 12.8, 11.1, 7.8], cy: 7.833333333333332 },
];

// x-axis ticks used by the reference (index -> label)
export const X_TICKS = { 0: "0m", 9: "45m", 18: "30m", 27: "15m", 36: "0m" };

export const CHARTS = [
  {
    id: "latency",
    title: "latency p95",
    unit: "ms",
    color: "#0f5f4f",
    domain: [450, 1050],
    yTicks: [450, 600, 750, 900, 1050],
    gridAt: [450, 750, 1050],
    data: [987.1, 992.3, 944.8, 887.3, 854.2, 847.7, 839.7, 796.2, 707.6, 601.0, 526.5, 525.4, 602.3, 721.5, 829.6, 888.7, 897.7, 887.1, 892.0, 923.1, 957.1, 953.3, 885.1, 763.0, 632.6, 548.6, 541.1, 598.8, 679.3, 739.6, 764.3, 772.8, 799.8, 865.1, 953.5, 1021.4, 1024.6, 949.2, 823.4, 700.8],
  },
  {
    id: "throughput",
    title: "throughput",
    unit: "req/s",
    color: "#4c544f",
    domain: [1000, 1800],
    yTicks: [1000, 1200, 1400, 1600, 1800],
    gridAt: [1000, 1400, 1800],
    data: [1645.5, 1566.9, 1521.5, 1512.6, 1501.7, 1442.2, 1320.9, 1175.0, 1073.2, 1071.6, 1176.8, 1339.9, 1487.9, 1568.7, 1581.0, 1566.6, 1573.3, 1615.8, 1662.3, 1657.1, 1563.8, 1396.7, 1218.3, 1103.4, 1093.1, 1172.0, 1282.2, 1364.7, 1398.6, 1410.1, 1447.1, 1536.4, 1657.5, 1750.4, 1754.7, 1651.6, 1479.4, 1311.6, 1211.8, 1196.5],
  },
];

export const LOGS = [
  { t: "10:18:42", level: "info", svc: "checkout-api", msg: "capture.batch.start keys=250 trace=9f31a2" },
  { t: "10:18:42", level: "warn", svc: "checkout-api", msg: "db.query.slow duration=1984ms table=payment_idempotency scan=seq" },
  { t: "10:18:43", level: "info", svc: "checkout-api", msg: "capture.batch.done keys=250 hits=248 duration=2011ms" },
  { t: "10:18:43", level: "warn", svc: "checkout-api", msg: "pool.wait duration=182ms inflight=96 size=100" },
  { t: "10:18:44", level: "error", svc: "checkout-api", msg: "acquirer.timeout attempt=1 elapsed=1500ms retry=scheduled" },
  { t: "10:18:45", level: "info", svc: "checkout-api", msg: "capture.retry attempt=2 outcome=ok duration=612ms" },
  { t: "10:18:54", level: "error", svc: "checkout-api", msg: "slo.burn budget=0.412 rate=4.1x window=5m" },
];

export const LOG_TOTAL = 12;