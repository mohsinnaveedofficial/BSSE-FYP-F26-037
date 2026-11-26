#!/usr/bin/env node
/**
 * Traffic generator for nest-demo.
 * Sends mixed steady traffic to all endpoints.
 *
 * Usage:
 *   node traffic-gen.js [--url http://localhost:3001] [--rps 10] [--duration 60]
 *
 * With BUG_ENABLED=true on the server, GET /orders/o2 and /orders/o4 will 500.
 */

const DEFAULT_URL = process.env.TARGET_URL ?? 'http://localhost:3001';
const DEFAULT_RPS = parseInt(process.env.RPS ?? '10', 10);
const DEFAULT_DURATION = parseInt(process.env.DURATION ?? '0', 10); // 0 = run forever

const args = process.argv.slice(2);
function getArg(flag, defaultVal) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : defaultVal;
}

const BASE_URL = getArg('--url', DEFAULT_URL);
const RPS = parseInt(getArg('--rps', String(DEFAULT_RPS)), 10);
const DURATION_S = parseInt(getArg('--duration', String(DEFAULT_DURATION)), 10);

// Weighted request mix — mirrors realistic traffic
const REQUESTS = [
  { method: 'GET', path: '/health',          weight: 10 },
  { method: 'GET', path: '/users',           weight: 20 },
  { method: 'GET', path: '/users/u1',        weight: 15 },
  { method: 'GET', path: '/users/u2',        weight: 10 },
  { method: 'GET', path: '/users/u-missing', weight: 5  }, // → 404
  { method: 'GET', path: '/orders',          weight: 20 },
  { method: 'GET', path: '/orders/o1',       weight: 10 }, // metadata ok
  { method: 'GET', path: '/orders/o2',       weight: 5  }, // metadata null → 500 when BUG
  { method: 'GET', path: '/orders/o4',       weight: 5  }, // metadata null → 500 when BUG
  { method: 'GET', path: '/orders/o3/items', weight: 10 },
  { method: 'GET', path: '/orders/missing',  weight: 5  }, // → 404
];

const totalWeight = REQUESTS.reduce((s, r) => s + r.weight, 0);

function pick() {
  let r = Math.random() * totalWeight;
  for (const req of REQUESTS) {
    r -= req.weight;
    if (r <= 0) return req;
  }
  return REQUESTS[0];
}

let sent = 0;
let errors = 0;
let startTime = Date.now();

async function sendOne() {
  const req = pick();
  const url = `${BASE_URL}${req.path}`;
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: req.method });
    const ms = Date.now() - t0;
    if (res.status >= 500) {
      errors++;
      console.error(`[${new Date().toISOString()}] ${res.status} ${req.method} ${req.path} ${ms}ms`);
    } else {
      console.log(`[${new Date().toISOString()}] ${res.status} ${req.method} ${req.path} ${ms}ms`);
    }
  } catch (err) {
    errors++;
    console.error(`[ERR] ${req.method} ${req.path}: ${err.message}`);
  }
  sent++;
}

async function run() {
  const intervalMs = 1000 / RPS;
  console.log(`Starting traffic gen → ${BASE_URL} at ${RPS} rps${DURATION_S ? ` for ${DURATION_S}s` : ' (forever)'}`);

  const timer = setInterval(() => {
    sendOne();
    if (DURATION_S > 0 && (Date.now() - startTime) >= DURATION_S * 1000) {
      clearInterval(timer);
      console.log(`Done. sent=${sent} errors=${errors}`);
      process.exit(errors > 0 && errors / sent > 0.5 ? 1 : 0);
    }
  }, intervalMs);
}

run().catch((err) => { console.error(err); process.exit(1); });
